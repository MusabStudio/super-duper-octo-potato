#!/usr/bin/env node
// Environment check: does this PC have everything the pipeline needs?
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { ROOT, findChromium, GPU_ARGS, GPU_LOW_ARGS, SW_ARGS } from './server.mjs';

const line = (k, v) => console.log(`${String(k).padEnd(22)} ${v}`);
const tryExec = (cmd, args) => { try { return execFileSync(cmd, args, { encoding: 'utf8' }).trim(); } catch { return ''; } };

line('OS', `${os.type()} ${os.release()} (${os.arch()})`);
line('CPU', `${os.cpus()[0]?.model?.trim()} | ${os.cpus().length} threads`);
line('RAM', `${(os.totalmem() / 1073741824).toFixed(1)} GB total, ${(os.freemem() / 1073741824).toFixed(1)} GB free`);
const gpu = tryExec('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader']);
if (gpu) line('NVIDIA GPU', gpu);
line('Node', process.version);
line('Python', tryExec('python', ['--version']));
line('ffmpeg', (tryExec('ffmpeg', ['-version']).split('\n')[0] || 'MISSING').slice(0, 60));

// Check Chromium WebGL (hardware vs software)
const exe = findChromium();
line('Chromium', exe);
for (const [name, args] of [['WebGL NVIDIA (high)', GPU_ARGS], ['WebGL Intel (--igpu)', GPU_LOW_ARGS], ['WebGL software', SW_ARGS]]) {
  let browser;
  try {
    browser = await chromium.launch({ executablePath: exe, headless: true, args });
    const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
    const r = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
      if (!gl) return 'NO WEBGL';
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    });
    line(name, String(r).slice(0, 90));
  } catch (e) { line(name, 'FAILED: ' + String(e).slice(0, 80)); }
  finally { if (browser) await browser.close(); }
}

// Assets
const models = [
  ['Kokoro model (fp32)', 'assets/models/kokoro/kokoro-v1.0.onnx'],
  ['Kokoro voices', 'assets/models/kokoro/voices-v1.0.bin'],
  ['Three.js', 'node_modules/three/build/three.module.js'],
];
for (const [k, rel] of models) {
  const p = path.join(ROOT, rel);
  line(k, fs.existsSync(p) ? `OK (${(fs.statSync(p).size / 1048576).toFixed(1)} MB)` : 'MISSING');
}
const py = tryExec('python', ['-c', 'import kokoro_onnx, soundfile, numpy; print("kokoro-onnx", "soundfile", "numpy OK")']);
line('Python audio libs', py || 'MISSING (pip install kokoro-onnx soundfile numpy)');
const edge = tryExec('python', ['-c', 'import edge_tts; print("edge-tts OK")']);
line('edge-tts (optional)', edge || 'not installed');
