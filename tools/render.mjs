#!/usr/bin/env node
// Renders an episode to MP4: headless Chromium frame capture → ffmpeg (H.264/AAC).
// Usage: node tools/render.mjs episodes/demo01 [--out path.mp4] [--scale 0.5] [--fps 24]
//        [--from 0] [--to 10] [--crf 18] [--preset medium] [--jpeg] [--swiftshader] [--bench 60]
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { ROOT, launchEngine } from './server.mjs';

function parseArgs(argv) {
  const out = { _: [], flags: {} };
  const bools = new Set(['swiftshader', 'igpu', 'jpeg', 'png', 'no-cdp', 'no-audio', 'no-bloom', 'no-shadows', 'pcf', 'cdp', 'help']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (bools.has(k)) out.flags[k] = true;
      else { out.flags[k] = argv[++i]; }
    } else out._.push(a);
  }
  return out;
}

const { _, flags } = parseArgs(process.argv.slice(2));
if (flags.help || !_[0]) {
  console.log('Usage: node tools/render.mjs <episodeDir> [--out file.mp4] [--scale 1] [--fps 24] [--from 0] [--to N] [--crf 18] [--preset fast] [--png] [--msaa 4] [--no-bloom] [--no-shadows] [--pcf] [--swiftshader] [--bench N]');
  console.log('  Frames are captured as JPEG (quality 95) by default for speed; pass --png for lossless (slow).');
  console.log('  GPU: NVIDIA Quadro P520 by default (--force_high_performance_gpu); --igpu uses Intel UHD; --swiftshader = software.');
  console.log('  Quality profiles: --profile preview (0.5x, msaa 0, crf 22) | production (default) | high (crf 15, jpeg q96, preset medium).');
  process.exit(0);
}

const epRel = _[0].replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
const epAbs = path.join(ROOT, epRel);
const epJson = JSON.parse(fs.readFileSync(path.join(epAbs, 'episode.json'), 'utf8').replace(/^\uFEFF/, ''));
const pageName = epJson.mode === 'cinematic' ? 'engine/cinematic.html' : epJson.mode === 'story' ? 'engine/story.html' : 'engine/index.html';
const tlPath = path.join(epAbs, 'timeline.json');
if (!fs.existsSync(tlPath)) { console.error(`Missing ${tlPath}. Run: npm run voice -- ${epRel}`); process.exit(1); }
const tl = JSON.parse(fs.readFileSync(tlPath, 'utf8').replace(/^\uFEFF/, ''));

const W = tl.width || 1080;
const H = tl.height || 1920;
// Quality profiles (Phase 1): preview | production | high. Explicit flags always win.
const profile = String(flags.profile || 'production');
const PROF = profile === 'preview' ? { scale: 0.5, msaa: '0', crf: '22', preset: 'veryfast', jq: 88 }
  : profile === 'high' ? { scale: 1, msaa: '4', crf: '15', preset: 'medium', jq: 96 }
  : { scale: 1, msaa: '4', crf: '18', preset: 'fast', jq: 92 };
const scale = Number(flags.scale || PROF.scale);
const vw = Math.round(W * scale), vh = Math.round(H * scale);
const fps = Number(flags.fps || tl.fps || 24);
const crf = String(flags.crf || PROF.crf);
const preset = String(flags.preset || PROF.preset);
const jpeg = !flags.png;
const frameOpts = jpeg ? { type: 'jpeg', quality: flags.quality ? Number(flags.quality) : 95 } : { type: 'png' };
const duration = tl.duration;

let from = Number(flags.from || 0), to = Number(flags.to || duration);
from = Math.max(0, Math.min(duration, from)); to = Math.max(from, Math.min(duration, to));
const full = from <= 0.0001 && to >= duration - 0.0001;
const totalFrames = Math.max(1, Math.ceil((to - from) * fps));
const bench = flags.bench ? Number(flags.bench) : 0;

const outDir = path.join(epAbs, 'out');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.resolve(flags.out || path.join(outDir, `${path.basename(epAbs)}${full ? '' : `_${from.toFixed(1)}-${to.toFixed(1)}`}.mp4`));

const mixPath = path.join(epAbs, 'audio', 'mix.wav');
const useAudio = full && !flags['no-audio'] && fs.existsSync(mixPath);

const t0 = Date.now();
const extra = [
  `msaa=${encodeURIComponent(flags.msaa !== undefined ? flags.msaa : PROF.msaa)}`,
  flags.pcf ? 'shadowtype=pcfs' : '',
  flags['no-bloom'] ? 'bloom=0' : '',
  flags['no-shadows'] ? 'shadows=0' : '',
].filter(Boolean).join('&');
const eng = await launchEngine({ ep: epRel, width: vw, height: vh, swiftshader: !!flags.swiftshader, extra, page: pageName, gpu: flags.igpu ? 'low' : 'high' });
const dur = await eng.page.evaluate(() => window.__duration);
console.log(`[engine] ${epRel} | ${vw}x${vh}@${fps} | profile ${profile} | timeline ${dur.toFixed(2)}s | rendering ${bench ? `${bench} bench frames` : `${totalFrames} frames (${from.toFixed(2)}s → ${to.toFixed(2)}s)`}`);

// Fast capture path (default): raw CDP JPEG screenshot (skips Playwright's screenshot wrapper).
// Disable with --no-cdp; lossless PNG capture with --png (slow).
const qJpeg = flags.quality ? Number(flags.quality) : PROF.jq;
let cdp = null;
if (!flags['no-cdp'] && jpeg) {
  cdp = await eng.page.context().newCDPSession(eng.page);
}
const capture = async () => {
  if (cdp) {
    const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: qJpeg, optimizeForSpeed: true, captureBeyondViewport: false });
    return Buffer.from(r.data, 'base64');
  }
  return eng.page.screenshot(frameOpts);
};

if (bench) {
  // Warm-up (shaders, shadow maps, compositor), then measure pure seek+screenshot throughput.
  for (const tt of [0, from + (to - from) * 0.35, from + (to - from) * 0.7]) {
    await eng.page.evaluate((t) => window.__seek(t), tt);
    await capture();
  }
  const t1 = Date.now();
  const n = bench;
  for (let i = 0; i < n; i++) {
    const tt = from + ((to - from) * i) / n;
    await eng.page.evaluate((t) => window.__seek(t), tt);
    await capture();
  }
  const dt = (Date.now() - t1) / 1000;
  const msPerFrame = Math.round((dt / n) * 1000);
  console.log(`[bench] ${n} frames in ${dt.toFixed(2)}s → ${msPerFrame} ms/frame → est. full render ≈ ${(dt / n * totalFrames / 60).toFixed(1)} min (${cdp ? `cdp-jpeg q${qJpeg}` : jpeg ? 'jpeg' : 'png'})`);
  // Persist the measurement so `story:report` (and docs) can quote real numbers instead of guesses.
  try {
    fs.writeFileSync(path.join(outDir, 'bench.json'), JSON.stringify({
      at: new Date().toISOString(), story: epRel, benchFrames: n, seconds: Number(dt.toFixed(2)), msPerFrame,
      totalFrames, estFullRenderMin: Number((dt / n * totalFrames / 60).toFixed(2)),
      width: vw, height: vh, fps, profile, capture: cdp ? `cdp-jpeg q${qJpeg}` : jpeg ? 'jpeg' : 'png',
    }, null, 2));
  } catch (e) { console.log(`[bench] could not write bench.json: ${e.message}`); }
  await eng.close();
  process.exit(0);
}

let ff = null, ffErr = '';
{
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', jpeg ? 'mjpeg' : 'png', '-i', '-'];
  if (useAudio) args.push('-i', mixPath);
  args.push('-c:v', 'libx264', '-preset', preset, '-crf', crf, '-pix_fmt', 'yuv420p', '-r', String(fps));
  if (useAudio) args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest');
  args.push('-movflags', '+faststart', outFile);
  ff = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
  ff.stderr.on('data', (d) => { ffErr += d.toString(); });
  ff.stdin.on('error', (e) => { ffErr += `\nstdin: ${e.message}`; });
}

const t1 = Date.now();
let lastLog = 0;
for (let i = 0; i < totalFrames; i++) {
  const t = from + i / fps;
  await eng.page.evaluate((tt) => window.__seek(tt), t);
  const buf = await capture();
  if (!ff.stdin.write(buf)) await once(ff.stdin, 'drain');
  if (i === lastLog || i === totalFrames - 1) {
    const el = (Date.now() - t1) / 1000;
    const eta = (el / (i + 1)) * (totalFrames - i - 1);
    process.stdout.write(`\r[render] ${i + 1}/${totalFrames} (${(((i + 1) / totalFrames) * 100).toFixed(1)}%) | ${(el / (i + 1) * 1000).toFixed(0)} ms/frame | elapsed ${el.toFixed(0)}s | eta ${eta.toFixed(0)}s   `);
    lastLog = Math.min(totalFrames - 1, i + Math.max(1, Math.floor(totalFrames / 25)));
  }
}
ff.stdin.end();
const [code] = await once(ff, 'close');
process.stdout.write('\n');
await eng.close();

const dt = (Date.now() - t1) / 1000;
if (code !== 0) {
  console.error(`ffmpeg failed (${code}):\n${ffErr}`);
  process.exit(1);
}
if (eng.logs.length) console.log('[console]', eng.logs.slice(0, 10).join('\n'));
let probe = '';
try {
  probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size', '-show_entries', 'stream=codec_name,width,height,r_frame_rate', '-of', 'json', outFile], { encoding: 'utf8' });
} catch { /* ignore */ }
const sizeMB = (fs.statSync(outFile).size / 1048576).toFixed(2);
console.log(`[done] ${outFile}`);
console.log(`[done] ${dt.toFixed(1)}s render | ${(dt / totalFrames * 1000).toFixed(0)} ms/frame | ${sizeMB} MB | total ${((Date.now() - t0) / 1000).toFixed(1)}s`);
if (probe) console.log(probe.replace(/\s+/g, ' '));
// Record the real render timing next to the bench capture (for story:report / benchmarks).
try {
  const benchPath = path.join(outDir, 'bench.json');
  const prev = fs.existsSync(benchPath) ? JSON.parse(fs.readFileSync(benchPath, 'utf8')) : {};
  const outBytes = fs.statSync(outFile).size;
  fs.writeFileSync(benchPath, JSON.stringify({
    ...prev,
    render: { at: new Date().toISOString(), file: path.relative(ROOT, outFile).replace(/\\/g, '/'), full, frames: totalFrames, seconds: Number(dt.toFixed(1)), msPerFrameAvg: Math.round((dt / totalFrames) * 1000), bytes: outBytes, width: vw, height: vh, fps, profile },
  }, null, 2));
} catch (e) { console.log(`[bench] could not update bench.json: ${e.message}`); }
