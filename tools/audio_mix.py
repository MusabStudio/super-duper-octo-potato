"""Mixes narration lines onto the absolute timeline + synthesizes an original
license-free music bed (numpy only), then writes a 48 kHz stereo WAV.

Usage: python tools/audio_mix.py --job episodes/<ep>/audio/mixjob.json
Job JSON: {out, duration, narration:[{wav, start}], music:{style, gain}}
"""
import argparse
import json
import os
import subprocess

import numpy as np
import soundfile as sf

SR = 48000


def note_hz(m):
    return 440.0 * 2.0 ** ((m - 69) / 12.0)


def env_adsr(n, attack, decay_tau, release):
    """Simple attack + exponential decay + release envelope (seconds)."""
    t = np.arange(n) / SR
    e = np.minimum(1.0, t / max(attack, 1e-4)) * np.exp(-t / max(decay_tau, 1e-3))
    rel_n = int(release * SR)
    if rel_n > 0 and n > rel_n:
        e[-rel_n:] *= np.linspace(1.0, 0.0, rel_n)
    return e


def add(bufL, bufR, start, sig, pan=0.0):
    s = int(start * SR)
    if s >= len(bufL):
        return
    e = min(len(bufL), s + len(sig))
    seg = sig[: e - s]
    gl = np.cos((pan + 1) * np.pi / 4)
    gr = np.sin((pan + 1) * np.pi / 4)
    bufL[s:e] += seg * gl
    bufR[s:e] += seg * gr


def kick(dur=0.2, f0=115.0, f1=44.0, vol=0.6):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = f1 + (f0 - f1) * np.exp(-t * 28)
    phase = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(phase) * np.exp(-t * 16) * vol


def hat(dur=0.045, vol=0.18, seed=1):
    rng = np.random.default_rng(seed)
    n = int(dur * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    hp = np.diff(noise, prepend=0)  # cheap high-pass
    return hp * np.exp(-t * 70) * vol


def pluck(freq, dur=0.5, vol=0.25):
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = np.sin(2 * np.pi * freq * t) + 0.35 * np.sin(2 * np.pi * 2 * freq * t) * np.exp(-t * 9)
    return s * np.exp(-t * 7.5) * np.minimum(1.0, t / 0.006) * vol


def pad_chord(notes, dur, vol=0.12):
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = np.zeros(n)
    for m in notes:
        f = note_hz(m)
        s += np.sin(2 * np.pi * f * t) + 0.28 * np.sin(2 * np.pi * 2 * f * t + 0.4) + 0.08 * np.sin(2 * np.pi * 3 * f * t)
    s *= vol / max(1, len(notes))
    a = int(0.55 * SR)
    r = int(0.7 * SR)
    e = np.ones(n)
    e[:a] = np.linspace(0, 1, a) ** 1.5
    e[-r:] = np.linspace(1, 0, r) ** 1.5
    lfo = 1.0 + 0.06 * np.sin(2 * np.pi * 0.23 * t)
    return s * e * lfo


def synth_music(style, duration, gain):
    n = int((duration + 0.05) * SR)
    L = np.zeros(n)
    R = np.zeros(n)
    if style in ("none", "", None):
        return L, R

    # ---- "drone": cinematic ambient bed (no beat) for story films ----
    if style == "drone":
        chords = [(38, 45, 50, 57), (34, 41, 46, 53), (36, 43, 48, 55), (33, 40, 45, 52)]
        seg = 5.0
        k = 0
        t0 = 0.0
        while t0 < duration:
            ch = chords[k % len(chords)]
            add(L, R, t0, pad_chord(list(ch), seg + 1.4, 0.24), 0.0)
            nn = int((seg + 0.5) * SR)
            tt = np.arange(nn) / SR
            subf = note_hz(ch[0] - 12 if ch[0] - 12 >= 24 else ch[0])
            sub = np.sin(2 * np.pi * subf * tt) * 0.11
            env = np.minimum(1.0, tt / 1.3) * np.minimum(1.0, (seg + 0.5 - tt) / 1.3)
            add(L, R, t0, sub * env, 0.0)
            for s_off, m, pan in ((1.2, ch[3] + 24, -0.45), (3.1, ch[2] + 24, 0.45)):
                add(L, R, t0 + s_off, pluck(note_hz(m), 1.7, 0.045), pan)
            t0 += seg
            k += 1
        fi = int(0.8 * SR)
        fo = int(min(2.5, max(0.8, duration * 0.12)) * SR)
        L[:fi] *= np.linspace(0, 1, fi); R[:fi] *= np.linspace(0, 1, fi)
        L[-fo:] *= np.linspace(1, 0, fo); R[-fo:] *= np.linspace(1, 0, fo)
        return L * gain, R * gain

    if style == "tense":
        bpm, chords, root_oct = 96, [(45, 48, 52), (41, 45, 48), (43, 47, 50), (40, 43, 47)], -12
    elif style == "uplift":
        bpm, chords, root_oct = 100, [(48, 52, 55), (43, 47, 50), (45, 48, 52), (41, 45, 48)], 0
    else:  # soft
        bpm, chords, root_oct = 84, [(45, 48, 52), (41, 45, 48), (48, 52, 55), (43, 47, 50)], 0

    beat = 60.0 / bpm
    bar = 4 * beat
    bars = int(np.ceil(duration / bar)) + 1

    for b in range(bars):
        t0 = b * bar
        if t0 > duration:
            break
        ch = chords[b % len(chords)]
        # warm pad an octave above the root register
        add(L, R, t0, pad_chord([m + 12 for m in ch], bar + 0.6, 0.16 if style != "tense" else 0.10), 0.0)
        # bass root
        bass = np.sin(2 * np.pi * note_hz(ch[0] + root_oct) * (np.arange(int(bar * SR)) / SR))
        bass *= np.exp(-np.arange(int(bar * SR)) / SR * 1.2) * 0.16
        add(L, R, t0, bass, 0.0)
        # arpeggio (eighth notes)
        if style != "tense" or b % 2 == 0:
            steps = 8 if style != "tense" else 4
            for s in range(steps):
                m = ch[s % 3] + 12 + (12 if (s % 4 == 2) else 0)
                pan = -0.35 if s % 2 == 0 else 0.35
                add(L, R, t0 + s * (bar / steps), pluck(note_hz(m), 0.55 if style == "soft" else 0.4, 0.13), pan)
        # drums
        if style == "soft":
            for bt in (0, 2):
                add(L, R, t0 + bt * beat, kick(0.2, 100, 45, 0.30), 0.0)
            for s in range(8):
                if s % 2 == 1:
                    add(L, R, t0 + s * (bar / 8), hat(0.04, 0.07, seed=b * 8 + s), 0.2)
        elif style == "uplift":
            for bt in range(4):
                add(L, R, t0 + bt * beat, kick(0.18, 120, 48, 0.30), 0.0)
            for bt in (1, 3):
                add(L, R, t0 + bt * beat, hat(0.09, 0.16, seed=b * 4 + bt), -0.1)
            for s in range(8):
                if s % 2 == 1:
                    add(L, R, t0 + s * (bar / 8), hat(0.035, 0.07, seed=b * 8 + s + 50), 0.25)
        else:  # tense
            for bt in (0, 2.5):
                add(L, R, t0 + bt * beat, kick(0.28, 80, 36, 0.34), 0.0)
            # pulsing low synth on 8ths
            for s in range(8):
                f = note_hz(ch[0] + root_oct)
                nn = int(0.16 * SR)
                tt = np.arange(nn) / SR
                pulse = (np.sin(2 * np.pi * f * tt) + 0.4 * np.sin(2 * np.pi * 2 * f * tt)) * np.exp(-tt * 14) * 0.11
                add(L, R, t0 + s * (bar / 8), pulse, 0.0)

    # global fades
    fi = int(0.6 * SR)
    fo = int(min(1.6, max(0.5, duration * 0.08)) * SR)
    L[:fi] *= np.linspace(0, 1, fi); R[:fi] *= np.linspace(0, 1, fi)
    L[-fo:] *= np.linspace(1, 0, fo); R[-fo:] *= np.linspace(1, 0, fo)
    return L * gain, R * gain


# ---------------------------------------------------------------------------
# Sound-effect synth (all original, numpy only). Used by cinematic films.
# ---------------------------------------------------------------------------
def fx_tick(vol=0.55, deep=False):
    dur = 0.55 if deep else 0.18
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = 62.0 if deep else 94.0
    body = np.sin(2 * np.pi * f * t + 1.6 * np.exp(-t * 42)) * np.exp(-t * (8.5 if deep else 24))
    c = int(0.012 * SR)
    click = np.zeros(n)
    click[:c] = np.random.default_rng(7).standard_normal(c) * np.linspace(1, 0, c) * 0.55
    return (body * 0.9 + click) * vol


def fx_bell(vol=0.5, f0=164.0):
    dur = 2.6
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = np.zeros(n)
    for ratio, amp, dec in [(0.5, 0.5, 0.9), (1.0, 1.0, 1.6), (2.02, 0.55, 1.9), (2.76, 0.45, 2.6), (5.4, 0.3, 3.4), (8.93, 0.18, 5.0)]:
        s += amp * np.sin(2 * np.pi * f0 * ratio * t + 0.3 * ratio) * np.exp(-t * dec)
    strike = np.random.default_rng(3).standard_normal(n) * np.exp(-t * 90) * 0.5
    out = (s * 0.3 + strike) * vol
    res = np.zeros(int((dur + 1.8) * SR))
    for delay, g in ((0.0, 1.0), (0.3, 0.42), (0.68, 0.2), (1.15, 0.09)):
        s0 = int(delay * SR)
        e = min(len(res), s0 + len(out))
        res[s0:e] += out[: e - s0] * g
    return res


def fx_crack(vol=0.5):
    res = np.zeros(int(1.9 * SR))
    rng = np.random.default_rng(11)
    for at, f, a in ((0.0, 2100.0, 1.0), (0.38, 1500.0, 0.7), (0.95, 2600.0, 0.85)):
        n = int(0.22 * SR)
        t = np.arange(n) / SR
        burst = rng.standard_normal(n) * np.exp(-t * 55) * 0.5
        burst = np.diff(burst, prepend=0)  # bright glassy crunch
        ping = np.sin(2 * np.pi * f * t) * np.exp(-t * 26) * 0.25
        s0 = int(at * SR)
        res[s0:s0 + n] += (burst + ping) * a * vol
    return res


def fx_door(dur=3.8, vol=0.5):
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(21)
    noise = rng.standard_normal(n)
    # heavy stone rumble: low-passed noise via repeated cumulative smoothing
    lp = noise.copy()
    for _ in range(3):
        lp = np.convolve(lp, np.ones(48) / 48, mode="same")
    rumble = lp * 3.2
    # grinding mid layer
    mid = np.convolve(rng.standard_normal(n), np.ones(9) / 9, mode="same") * 0.5
    mid *= 0.55 + 0.45 * np.sin(2 * np.pi * 1.7 * t)
    # low sub sweep
    f = 52 - 18 * (t / dur)
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.5
    # creak: slow FM tone
    creak = np.sin(2 * np.pi * np.cumsum(150 - 55 * (t / dur) + 12 * np.sin(2 * np.pi * 3.1 * t)) / SR) * 0.16
    env = np.minimum(1.0, t / 0.5) * np.minimum(1.0, (dur - t) / 0.45)
    return (rumble + mid + sub + creak) * env * vol


def fx_boom(vol=0.8):
    dur = 2.2
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = 58 * np.exp(-t * 1.1) + 27
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.1)
    thump = np.convolve(np.random.default_rng(5).standard_normal(n), np.ones(60) / 60, mode="same") * np.exp(-t * 9) * 2.2
    return (sub + thump) * vol


def fx_rain(dur, vol=0.14):
    n = int(dur * SR)
    rng = np.random.default_rng(31)
    out = []
    for ch in range(2):
        w = rng.standard_normal(n)
        h = np.diff(w, prepend=0) * 0.55 + w * 0.35          # bright hiss + body
        h = np.convolve(h, np.ones(3) / 3, mode="same")
        rumble = np.convolve(rng.standard_normal(n), np.ones(220) / 220, mode="same") * 2.0  # distant downpour body
        out.append((h * 0.5 + rumble * 0.5) * vol)
    fi = int(0.45 * SR)
    fo = int(0.045 * SR)
    for a in out:
        a[:fi] *= np.linspace(0, 1, fi)
        a[-fo:] *= np.linspace(1, 0, fo)
    return out[0], out[1]


# --- Project Zero 4.0 story sfx (deterministic numpy synthesis, original) ---------------------------
def fx_horn(dur=3.0, vol=0.5):
    """Distant two-tone train horn with platform echo."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(41)
    s = np.zeros(n)
    for f0, a0 in ((233.1, 0.55), (293.7, 0.42), (349.2, 0.3)):
        vibr = 1.0 + 0.004 * np.sin(2 * np.pi * 4.3 * t)
        ph = 2 * np.pi * np.cumsum(f0 * vibr) / SR
        s += a0 * (np.sin(ph) + 0.35 * np.sin(2 * ph) + 0.18 * np.sin(3 * ph))
    breath = np.convolve(rng.standard_normal(n), np.ones(140) / 140, mode="same") * 1.4
    env = np.minimum(1.0, t / 0.35) * np.minimum(1.0, np.maximum(0.0, (dur - t) / 0.9))
    core = (s * 0.32 + breath * 0.5) * env
    # distance: low-pass and blend with a delayed, quieter echo
    lp = np.convolve(core, np.ones(24) / 24, mode="same")
    out = np.zeros(int((dur + 1.4) * SR))
    out[:n] += lp
    for delay, g in ((0.42, 0.34), (0.86, 0.18), (1.3, 0.09)):
        s0 = int(delay * SR)
        e = min(len(out), s0 + n)
        out[s0:e] += lp[: e - s0] * g
    return out * vol


def fx_steps(dur=1.8, vol=0.3, period=0.46):
    """Footsteps on stone: soft thumps + short scuffs, accelerating slightly."""
    n = int(dur * SR)
    out = np.zeros(n)
    rng = np.random.default_rng(43)
    tcur = 0.05
    k = 0
    while tcur < dur - 0.15:
        m = int(0.16 * SR)
        tt = np.arange(m) / SR
        thump = np.sin(2 * np.pi * (92 - 30 * tt) * tt) * np.exp(-tt * 34)
        scuff = np.convolve(rng.standard_normal(m), np.ones(6) / 6, mode="same") * np.exp(-tt * 48) * 0.6
        sig = (thump * 0.9 + scuff) * (0.8 + 0.2 * (k % 2))
        s0 = int(tcur * SR)
        e = min(n, s0 + m)
        out[s0:e] += sig[: e - s0]
        tcur += period * (1.0 - 0.03 * k)
        k += 1
    return out * vol * 1.6


def fx_roar(dur=2.2, vol=0.55):
    """Deep creature growl: noisy low saw with formant wobble."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(47)
    f = 68 + 26 * np.sin(2 * np.pi * 0.9 * t) - 20 * (t / dur) + 10 * np.sin(2 * np.pi * 7.0 * t)
    ph = 2 * np.pi * np.cumsum(f) / SR
    saw = 2 * ((ph / (2 * np.pi)) % 1.0) - 1
    form = np.zeros(n)
    for fc, bw, g in ((280.0, 90.0, 1.0), (520.0, 140.0, 0.6), (910.0, 220.0, 0.35)):
        form += g * np.exp(-((f * 2 - fc) / bw) ** 2)
    growl = saw * (0.55 + 0.45 * np.sin(2 * np.pi * 23.0 * t)) * (0.5 + form)
    grit = np.convolve(rng.standard_normal(n), np.ones(36) / 36, mode="same") * 1.8
    env = np.minimum(1.0, t / 0.28) * np.minimum(1.0, np.maximum(0.0, (dur - t) / 0.6))
    return np.convolve((growl * 0.4 + grit * 0.5) * env, np.ones(10) / 10, mode="same") * vol


def fx_whisper(dur=1.8, vol=0.3):
    """Airy unvoiced whisper swell with syllable-like modulation."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(53)
    w = rng.standard_normal(n)
    hi = np.diff(w, prepend=0)
    band = np.convolve(hi, np.ones(5) / 5, mode="same") - np.convolve(hi, np.ones(60) / 60, mode="same")
    syl = 0.35 + 0.65 * np.maximum(0.0, np.sin(2 * np.pi * 3.4 * t + 0.6 * np.sin(2 * np.pi * 0.7 * t))) ** 1.6
    env = np.minimum(1.0, t / 0.3) * np.minimum(1.0, np.maximum(0.0, (dur - t) / 0.5))
    return band * syl * env * vol * 2.2


def fx_whoosh(dur=1.9, vol=0.36):
    """Mysterious reversed-swell whoosh: filtered noise with a rising band + soft tone cluster."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(59)
    w = rng.standard_normal(n)
    band = np.convolve(w, np.ones(24) / 24, mode="same") - np.convolve(w, np.ones(220) / 220, mode="same")
    shape = (t / dur) ** 2.2 * np.minimum(1.0, np.maximum(0.0, (dur - t) / 0.5))
    pad = np.zeros(n)
    for f0, a0 in ((110.0, 0.5), (164.8, 0.36), (220.0, 0.22), (329.6, 0.12)):
        pad += a0 * np.sin(2 * np.pi * f0 * t + 0.4 * np.sin(2 * np.pi * 0.6 * t))
    pad *= shape * 0.5
    return (band * shape * 1.3 + pad) * vol


def fx_rumble(dur=2.8, vol=0.5):
    """Low distant rumble (approaching train / collapsing stone)."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(61)
    lp = np.convolve(rng.standard_normal(n), np.ones(180) / 180, mode="same") * 5.0
    lp2 = np.convolve(rng.standard_normal(n), np.ones(420) / 420, mode="same") * 9.0
    env = np.minimum(1.0, t / (dur * 0.45)) ** 1.8 * np.minimum(1.0, np.maximum(0.0, (dur - t) / (dur * 0.3)))
    sub = np.sin(2 * np.pi * 38.0 * t) * 0.4
    return (lp * 0.6 + lp2 * 0.6 + sub) * env * vol


def add_clip(bufL, bufR, start, sigL, sigR=None, pan=0.0):
    sigR = sigL if sigR is None else sigR
    s = int(round(start * SR))
    if s >= len(bufL):
        return
    e = min(len(bufL), s + max(len(sigL), len(sigR)))
    gl = np.cos((pan + 1) * np.pi / 4)
    gr = np.sin((pan + 1) * np.pi / 4)
    n1 = min(e - s, len(sigL))
    n2 = min(e - s, len(sigR))
    bufL[s:s + n1] += sigL[:n1] * gl
    bufR[s:s + n2] += sigR[:n2] * gr


def apply_fx(L, R, fx_list):
    for f in fx_list or []:
        typ = f.get("type", "")
        at = float(f.get("at", 0.0))
        vol = float(f.get("gain", 0.5))
        if typ == "tick":
            add_clip(L, R, at, fx_tick(vol, deep=bool(f.get("deep", False))), pan=0.0)
        elif typ == "bell":
            add_clip(L, R, at, fx_bell(vol, f0=float(f.get("f0", 164.0))), pan=float(f.get("pan", 0.1)))
        elif typ == "crack":
            add_clip(L, R, at, fx_crack(vol), pan=float(f.get("pan", -0.15)))
        elif typ == "door":
            add_clip(L, R, at, fx_door(float(f.get("dur", 3.8)), vol), pan=0.0)
        elif typ == "boom":
            add_clip(L, R, at, fx_boom(vol), pan=0.0)
        elif typ == "rain":
            dur = float(f.get("end", at + 5.0)) - at
            rl, rr = fx_rain(max(0.1, dur), vol)
            add_clip(L, R, at, rl, rr, pan=0.0)
        elif typ in ("horn", "train_horn"):
            add_clip(L, R, at, fx_horn(float(f.get("dur", 3.0)), vol), pan=float(f.get("pan", -0.2)))
        elif typ in ("steps", "footsteps"):
            add_clip(L, R, at, fx_steps(float(f.get("dur", 1.8)), vol), pan=float(f.get("pan", 0.05)))
        elif typ == "roar":
            add_clip(L, R, at, fx_roar(float(f.get("dur", 2.2)), vol), pan=float(f.get("pan", 0.0)))
        elif typ == "whisper":
            add_clip(L, R, at, fx_whisper(float(f.get("dur", 1.8)), vol), pan=float(f.get("pan", 0.25)))
        elif typ == "whoosh":
            add_clip(L, R, at, fx_whoosh(float(f.get("dur", 1.9)), vol), pan=0.0)
        elif typ == "rumble":
            add_clip(L, R, at, fx_rumble(float(f.get("dur", 2.8)), vol), pan=0.0)
        else:
            print(f"[mix] unknown fx type: {typ}", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--job", required=True)
    a = ap.parse_args()
    with open(a.job, encoding="utf-8") as f:
        job = json.load(f)
    dur = float(job["duration"])
    n = int(round((dur + 0.02) * SR))
    L = np.zeros(n)
    R = np.zeros(n)

    for item in job.get("narration", []):
        p = item["wav"]
        raw = subprocess.run(
            ["ffmpeg", "-v", "error", "-i", p, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
            check=True, capture_output=True,
        ).stdout
        sig = np.frombuffer(raw, dtype=np.float32).astype(np.float64) * float(item.get("gain", 1.0))
        s = int(round(item["start"] * SR))
        e = min(n, s + len(sig))
        if e > s:
            L[s:e] += sig[: e - s]
            R[s:e] += sig[: e - s]

    m = job.get("music", {})
    mL, mR = synth_music(m.get("style", "soft"), dur, float(m.get("gain", 0.16)))
    e = min(n, len(mL))
    L[:e] += mL[:e]
    R[:e] += mR[:e]

    apply_fx(L, R, job.get("fx", []))

    # gentle soft-clip + peak normalization
    mix = np.stack([L, R], axis=1)
    mix = np.tanh(mix * 1.02) / 1.02
    peak = float(np.max(np.abs(mix))) or 1.0
    if peak > 0.94:
        mix *= 0.94 / peak
    out = job["out"]
    os.makedirs(os.path.dirname(out), exist_ok=True)
    sf.write(out, mix, SR, subtype="PCM_16")
    print(f"[mix] {out}  {len(mix)/SR:.2f}s  peak {float(np.max(np.abs(mix))):.2f}  music={m.get('style','soft')} gain={m.get('gain',0.16)}", flush=True)


if __name__ == "__main__":
    main()
