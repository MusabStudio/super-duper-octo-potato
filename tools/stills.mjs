#!/usr/bin/env node
// Renders preview stills at chosen times + a contact sheet, for fast visual QA.
// Usage: node tools/stills.mjs episodes/demo01 [--times 0.5,2,4] [--count 8] [--scale 0.5] [--out dir]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, launchEngine } from './server.mjs';

const argv = process.argv.slice(2);
const flags = {}; const pos = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith('--')) flags[argv[i].slice(2)] = argv[++i];
  else pos.push(argv[i]);
}
if (!pos[0]) { console.log('Usage: node tools/stills.mjs <episodeDir> [--times 0.5,2,4] [--count 8] [--scale 0.5] [--out dir]'); process.exit(0); }

const epRel = pos[0].replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
const epAbs = path.join(ROOT, epRel);
const epJson = JSON.parse(fs.readFileSync(path.join(epAbs, 'episode.json'), 'utf8').replace(/^\uFEFF/, ''));
const pageName = epJson.mode === 'cinematic' ? 'engine/cinematic.html' : epJson.mode === 'story' ? 'engine/story.html' : 'engine/index.html';
const tl = JSON.parse(fs.readFileSync(path.join(epAbs, 'timeline.json'), 'utf8').replace(/^\uFEFF/, ''));
const W = tl.width || 1080, H = tl.height || 1920;
const scale = Number(flags.scale || 0.5);
const vw = Math.round(W * scale), vh = Math.round(H * scale);

let times;
if (flags.times) times = flags.times.split(',').map(Number).filter((n) => !Number.isNaN(n));
else {
  const count = Number(flags.count || 8);
  times = Array.from({ length: count }, (_, i) => (tl.duration * (i + 0.5)) / count);
}
const outDir = path.resolve(flags.out || path.join(epAbs, 'out', 'stills'));
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const eng = await launchEngine({ ep: epRel, width: vw, height: vh, swiftshader: !!flags.swiftshader, page: pageName });
const files = [];
for (let i = 0; i < times.length; i++) {
  await eng.page.evaluate((t) => window.__seek(t), times[i]);
  const f = path.join(outDir, `still_${String(i + 1).padStart(2, '0')}.png`);
  await eng.page.screenshot({ path: f, type: 'png' });
  files.push(f);
}
if (eng.logs.length) console.log('[console]', eng.logs.slice(0, 12).join('\n'));
await eng.close();

console.log(`[stills] ${files.length} frames → ${outDir} | times: ${times.map((t) => t.toFixed(2)).join(', ')}`);

if (files.length > 1) {
  const cols = Math.min(4, files.length);
  const rows = Math.ceil(files.length / cols);
  const sheet = path.join(outDir, 'sheet.png');
  try {
    execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', '1', '-i', path.join(outDir, 'still_%02d.png'), '-vf', `scale=270:-1,tile=${cols}x${rows}`, '-frames:v', '1', sheet]);
    console.log(`[sheet] ${sheet}`);
  } catch (e) { console.log('[sheet] ffmpeg failed:', String(e).slice(0, 200)); }
}
