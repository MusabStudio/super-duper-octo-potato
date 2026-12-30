"""Microsoft Edge neural TTS batch runner (online, free, with exact word boundaries).
Fallback/alternative to the local Kokoro engine. Requires `pip install edge-tts`.
Usage: python tools/tts/edge_tts.py --job episodes/<ep>/audio/job.json [--force]
Job JSON: {outDir, lines:[{id, text, voice, rate}]}
Writes <outDir>/<id>.wav (24 kHz mono) + <outDir>/tts.json with durations and word timings.
"""
import argparse
import asyncio
import json
import os
import subprocess

import soundfile as sf
import edge_tts


async def synth_line(l, out_dir, manifest):
    wav = os.path.join(out_dir, l["id"] + ".wav")
    mp3 = os.path.join(out_dir, l["id"] + ".mp3")
    comm = edge_tts.Communicate(
        l["text"], l.get("voice", "en-US-GuyNeural"), rate=l.get("rate", "+0%"), boundary="WordBoundary"
    )
    words = []
    with open(mp3, "wb") as f:
        async for ch in comm.stream():
            if ch["type"] == "audio":
                f.write(ch["data"])
            elif ch["type"] == "WordBoundary":
                words.append(
                    {
                        "w": ch["text"],
                        "start": round(ch["offset"] / 1e7, 3),
                        "end": round((ch["offset"] + ch["duration"]) / 1e7, 3),
                    }
                )
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", mp3, "-ac", "1", "-ar", "24000", wav],
        check=True,
    )
    os.remove(mp3)
    data, sr = sf.read(wav)
    dur = round(len(data) / sr, 3)
    manifest[l["id"]] = {
        "file": os.path.basename(wav),
        "duration": dur,
        "words": words,
        "voice": l.get("voice"),
        "engine": "edge",
    }
    return dur, len(words)


async def main_async(args):
    with open(args.job, encoding="utf-8") as f:
        job = json.load(f)
    out_dir = job["outDir"]
    os.makedirs(out_dir, exist_ok=True)
    manifest_path = os.path.join(out_dir, "tts.json")
    manifest = {}
    if os.path.exists(manifest_path):
        try:
            with open(manifest_path, encoding="utf-8") as f:
                manifest = json.load(f)
        except Exception:
            manifest = {}

    todo = [
        l
        for l in job["lines"]
        if args.force or l["id"] not in manifest or not os.path.exists(os.path.join(out_dir, l["id"] + ".wav"))
    ]
    if not todo:
        print(f"[edge] all {len(job['lines'])} lines already generated", flush=True)
    for l in todo:
        last_err = None
        for attempt in range(3):
            try:
                dur, nw = await synth_line(l, out_dir, manifest)
                with open(manifest_path, "w", encoding="utf-8") as f:
                    json.dump(manifest, f, indent=1)
                print(f"[edge] {l['id']}  {dur:5.2f}s audio  {nw} words", flush=True)
                last_err = None
                break
            except Exception as e:  # network hiccups: retry
                last_err = e
                await asyncio.sleep(1.5 * (attempt + 1))
        if last_err is not None:
            print(f"[edge] FAILED {l['id']}: {last_err}", flush=True)
            raise SystemExit(1)
    print(f"[edge] manifest: {len(manifest)} line(s)", flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--job", required=True)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    asyncio.run(main_async(args))
