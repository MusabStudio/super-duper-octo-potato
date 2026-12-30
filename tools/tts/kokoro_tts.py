"""Local Kokoro-82M TTS batch runner (Apache-2.0 model, runs on CPU).
Usage: python tools/tts/kokoro_tts.py --job episodes/<ep>/audio/job.json [--force]
Reads job JSON: {model, voices, outDir, lines:[{id, text, voice, speed, lang}]}
Writes <outDir>/<id>.wav and <outDir>/tts.json manifest with durations.
"""
import argparse
import json
import os
import sys
import time

import numpy as np
import soundfile as sf


def trim(samples, sr, thresh=0.006, pad=0.03):
    a = np.abs(samples)
    idx = np.where(a > thresh)[0]
    if len(idx) == 0:
        return samples
    s = max(0, idx[0] - int(pad * sr))
    e = min(len(samples), idx[-1] + int(pad * sr))
    return samples[s:e]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--job", required=True)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()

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

    def ready(l):
        m = manifest.get(l["id"])
        return (not args.force) and m and os.path.exists(os.path.join(out_dir, m["file"]))

    todo = [l for l in job["lines"] if not ready(l)]
    if not todo:
        print(f"[kokoro] all {len(job['lines'])} lines already generated", flush=True)
    else:
        from kokoro_onnx import Kokoro

        t0 = time.time()
        k = Kokoro(job["model"], job["voices"])
        print(f"[kokoro] model loaded in {time.time() - t0:.1f}s; generating {len(todo)} line(s)", flush=True)
        for l in todo:
            t1 = time.time()
            samples, sr = k.create(
                l["text"],
                voice=l.get("voice", "am_michael"),
                speed=float(l.get("speed", 1.0)),
                lang=l.get("lang", "en-us"),
            )
            samples = trim(np.asarray(samples, dtype=np.float32), sr)
            fn = f"{l['id']}.wav"
            sf.write(os.path.join(out_dir, fn), samples, sr)
            dur = round(len(samples) / sr, 3)
            manifest[l["id"]] = {"file": fn, "duration": dur, "engine": "kokoro"}
            with open(manifest_path, "w", encoding="utf-8") as f:
                json.dump(manifest, f, indent=1)
            print(f"[kokoro] {l['id']}  {dur:5.2f}s audio  in {time.time() - t1:5.2f}s", flush=True)

    print(f"[kokoro] manifest: {len(manifest)} line(s)", flush=True)


if __name__ == "__main__":
    main()
