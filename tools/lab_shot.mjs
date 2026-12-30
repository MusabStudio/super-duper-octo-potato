#!/usr/bin/env node
// Headless screenshot tool for Project Zero 3.0 lab pages (Character / Environment / Animation labs).
// Usage: node tools/lab_shot.mjs char --out episodes/_lab/char --scale 0.6 --shots "front|view=front" "bust|view=bust&expr=smirk"
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { ROOT, startServer, findChromium, GPU_ARGS, GPU_LOW_ARGS } from './server.mjs';

const PAGES = {
  char: 'engine/anime/labs/lab_character.html',
  env: 'engine/anime/labs/lab_environment.html',
  anim: 'engine/anime/labs/lab_animation.html',
};

const argv = process.argv.slice(2);
const flags = {}; const pos = [];
const valueFlags = new Set(['out', 'scale', 'cols', 'size']);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--igpu') flags.igpu = true;
  else if (a === '--shots') { /* value is the next positional */ }
  else if (a.startsWith('--')) {
    const k = a.slice(2);
    if (valueFlags.has(k)) flags[k] = argv[++i]; else flags[k] = true;
  } else pos.push(a);
}
const pageKey = pos[0] || 'char';
const pagePath = PAGES[pageKey] || pageKey;
const outDir = path.resolve(flags.out || path.join(ROOT, 'episodes', '_lab', pageKey));
const scale = Number(flags.scale || 0.6);
const [W, H] = String(flags.size || '1080x1920').split('x').map(Number);
const vw = Math.round(W * scale), vh = Math.round(H * scale);
const cols = Number(flags.cols || 4);
const cleanShots = pos.slice(1).filter((s) => s.includes('|')).map((s) => { const k = s.indexOf('|'); return [s.slice(0, k), s.slice(k + 1)]; });
if (!cleanShots.length) { console.log('Usage: node tools/lab_shot.mjs <char|env|anim> --out <dir> [--scale 0.6] [--cols 4] --shots "name|query" ...'); process.exit(0); }

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const server = await startServer();
const browser = await chromium.launch({
  executablePath: findChromium(), headless: true,
  args: [...(flags.igpu ? GPU_LOW_ARGS : GPU_ARGS), '--hide-scrollbars', '--mute-audio', '--force-device-scale-factor=1', '--disable-background-timer-throttling'],
});
const files = [];
const t0 = Date.now();
for (let i = 0; i < cleanShots.length; i++) {
  const [name, query] = cleanShots[i];
  const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 });
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  const url = `${server.url}/${pagePath}?shot=1&h=${vh}&${query || ''}`;
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 45000 });
    await page.waitForFunction('window.__ready === true', null, { timeout: 45000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const f = path.join(outDir, `shot_${String(i + 1).padStart(2, '0')}_${name}.png`);
    await page.screenshot({ path: f, type: 'png' });
    files.push(f);
    console.log(`[shot ${i + 1}/${cleanShots.length}] ${name}`);
  } catch (e) {
    const errText = await page.evaluate(() => document.getElementById('err')?.textContent || '').catch(() => '');
    console.log(`[shot ${i + 1}] ${name} FAILED: ${errText || String(e).slice(0, 160)}`);
    if (logs.length) console.log('   logs:', logs.slice(0, 4).join(' | ').slice(0, 400));
    const f = path.join(outDir, `shot_${String(i + 1).padStart(2, '0')}_${name}_FAILED.png`);
    await page.screenshot({ path: f, type: 'png' }).catch(() => {});
  }
  await page.close();
}
await browser.close();
await server.close();
const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`[lab_shot] ${files.length}/${cleanShots.length} shots → ${outDir} in ${secs}s`);

// contact sheet
if (files.length > 1) {
  const sheet = path.join(outDir, 'sheet.png');
  // ffmpeg reads shot_%02d_* via glob (image2 glob) — build a concat list to keep the names simple
  const list = path.join(outDir, '_list.txt');
  fs.writeFileSync(list, files.map((f) => `file '${f.replace(/\\/g, '/')}'\nduration 1`).join('\n'));
  const rows = Math.ceil(files.length / cols);
  const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', `scale=270:-1,tile=${cols}x${rows}`, '-frames:v', '1', sheet], { encoding: 'utf8' });
  fs.rmSync(list, { force: true });
  if (r.status === 0) console.log(`[sheet] ${sheet}`); else console.log('[sheet] ffmpeg:', (r.stderr || '').slice(0, 200));
  // also make a big sheet at 405 wide for closer inspection if few shots
  const sheet2 = path.join(outDir, 'sheet_big.png');
  fs.writeFileSync(list, files.map((f) => `file '${f.replace(/\\/g, '/')}'\nduration 1`).join('\n'));
  const r2 = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', `scale=${cols <= 2 ? 540 : 360}:-1,tile=${Math.min(cols, 3)}x${Math.ceil(files.length / Math.min(cols, 3))}`, '-frames:v', '1', sheet2], { encoding: 'utf8' });
  fs.rmSync(list, { force: true });
  if (r2.status === 0) console.log(`[sheet] ${sheet2}`);
}
