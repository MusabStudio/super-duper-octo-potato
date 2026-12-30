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
        sig = np.frombuffer(raw, dtype=np.float32).astype(np.float64)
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
