#!/usr/bin/env node
// Voiceover + timeline + audio mix for an episode.
// Usage: node tools/voice.mjs episodes/demo01 [--force] [--no-tts] [--no-mix]
// Reads episodes/<ep>/episode.json, writes audio/lines/*.wav, audio/tts.json,
// timeline.json and audio/mix.wav.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './server.mjs';

const argv = process.argv.slice(2);
const flags = {}; const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--force' || a === '--no-tts' || a === '--no-mix') flags[a.slice(2)] = true;
  else if (a.startsWith('--')) flags[a.slice(2)] = argv[++i];
  else pos.push(a);
}
if (!pos[0]) { console.log('Usage: node tools/voice.mjs <episodeDir> [--force] [--no-tts] [--no-mix]'); process.exit(0); }

const epRel = pos[0].replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
const epAbs = path.join(ROOT, epRel);
const episode = JSON.parse(fs.readFileSync(path.join(epAbs, 'episode.json'), 'utf8').replace(/^\uFEFF/, ''));
const engine = flags.tts || episode.tts || 'kokoro';
const outDir = path.join(epAbs, 'audio');
const linesDir = path.join(outDir, 'lines');
fs.mkdirSync(linesDir, { recursive: true });

const cast = episode.cast || {};
const flat = [];
(episode.scenes || []).forEach((sc, si) => {
  (sc.lines || []).forEach((raw, li) => {
    const ln = typeof raw === 'string' ? { say: raw } : raw;
    const who = ln.who && ln.who in cast ? ln.who : 'narrator';
    const cd = who !== 'narrator' ? cast[who] : {};
    let voice;
    let speed;
    if (engine === 'edge') {
      voice = ln.voice || cd.voice || episode.voice || 'en-US-GuyNeural';
      speed = Number(ln.speed ?? cd.speed ?? episode.voiceSpeed ?? 1.08);
    } else {
      voice = ln.voice || cd.voice || episode.voice || 'am_michael';
      speed = Number(ln.speed ?? cd.speed ?? episode.voiceSpeed ?? 1.06);
    }
    flat.push({ id: `s${si}_l${li}`, scene: si, line: li, who, text: String(ln.say ?? ln.text ?? '').replace(/\s+/g, ' ').trim(), voice, speed, raw: ln });
  });
});
if (!flat.length) { console.error('Episode has no lines.'); process.exit(1); }
for (const f of flat) if (!f.text) { console.error(`Empty line text: ${f.id}`); process.exit(1); }

// ---------- 1) TTS ----------
const jobPath = path.join(outDir, 'job.json');
if (engine === 'edge') {
  const rate = (sp) => `${sp >= 1 ? '+' : '-'}${Math.abs(Math.round((sp - 1) * 100))}%`;
  fs.writeFileSync(jobPath, JSON.stringify({ outDir: linesDir, lines: flat.map((f) => ({ id: f.id, text: f.text, voice: f.voice, rate: rate(f.speed) })) }, null, 1));
} else {
  fs.writeFileSync(jobPath, JSON.stringify({
    model: path.join(ROOT, 'assets', 'models', 'kokoro', 'kokoro-v1.0.onnx'),
    voices: path.join(ROOT, 'assets', 'models', 'kokoro', 'voices-v1.0.bin'),
    outDir: linesDir,
    lines: flat.map((f) => ({ id: f.id, text: f.text, voice: f.voice, speed: f.speed, lang: f.raw.lang || episode.lang || 'en-us' })),
  }, null, 1));
}
const py = process.env.PYTHON || 'python';
if (!flags['no-tts']) {
  const script = path.join(ROOT, 'tools', 'tts', engine === 'edge' ? 'edge_tts_runner.py' : 'kokoro_tts.py');
  const args = [script, '--job', jobPath];
  if (flags.force) args.push('--force');
  const r = spawnSync(py, args, { stdio: 'inherit' });
  if (r.status !== 0) { console.error(`TTS failed (${engine})`); process.exit(1); }
}

const manifestPath = path.join(linesDir, 'tts.json');
if (!fs.existsSync(manifestPath)) { console.error(`Missing ${manifestPath}`); process.exit(1); }
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

// ---------- 2) Timeline ----------
const cleanWord = (w) => String(w).replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9'!?]+$/g, '') || String(w);

function estimateWords(text, dur) {
  const toks = text.split(/\s+/).filter(Boolean);
  const weights = toks.map((t) => {
    const c = t.replace(/[^A-Za-z0-9']/g, '').length;
    const pause = /[.!?]$/.test(t) ? 2.6 : /[,;:]$/.test(t) ? 1.2 : 0;
    return Math.max(1.2, c * 0.62 + 1.0 + pause);
  });
  const total = weights.reduce((a, b) => a + b, 0);
  const lead = Math.min(0.04, dur * 0.02);
  const span = dur - lead * 2;
  let acc = 0;
  return toks.map((w, i) => {
    const s = lead + (acc / total) * span; acc += weights[i];
    const e = lead + (acc / total) * span;
    return { w: cleanWord(w), start: +s.toFixed(3), end: +e.toFixed(3) };
  });
}

const LEAD = 0.45, GAP = 0.18, SCENE_GAP = 0.55, TAIL = 0.9;
let prevEnd = 0, prevScene = -1;
const tlines = [];
flat.forEach((f, idx) => {
  const m = manifest[f.id];
  if (!m) { console.error(`No TTS entry for ${f.id} — rerun without --no-tts`); process.exit(1); }
  const start = idx === 0 ? LEAD : prevEnd + (f.scene !== prevScene ? SCENE_GAP : GAP);
  const end = start + m.duration;
  let words;
  if (Array.isArray(m.words) && m.words.length) {
    words = m.words
      .filter((w) => String(w.w || '').trim().length)
      .map((w) => {
        const s = Math.min(m.duration, Math.max(0, w.start));
        const e = Math.min(m.duration, Math.max(s + 0.06, w.end));
        return { w: cleanWord(w.w), start: +(start + s).toFixed(3), end: +(start + e).toFixed(3) };
      });
  } else {
    words = estimateWords(f.text, m.duration).map((w) => ({ w: w.w, start: +(start + w.start).toFixed(3), end: +(start + w.end).toFixed(3) }));
  }
  const ln = f.raw;
  tlines.push({
    scene: f.scene, line: f.line, who: f.who, text: f.text,
    start: +start.toFixed(3), end: +end.toFixed(3), words,
    shot: ln.shot || 'auto', pose: ln.pose || '', emotion: ln.emotion || 'neutral', action: ln.action || '',
  });
  prevEnd = end; prevScene = f.scene;
});
const duration = +(prevEnd + TAIL).toFixed(3);

const sceneDefs = (episode.scenes || []).map((sc) => ({ set: sc.set || 'town', time: sc.time || 'day' }));
const sceneBounds = sceneDefs.map((sc, si) => {
  const ls = tlines.filter((l) => l.scene === si);
  const first = ls.length ? ls[0].start : 0;
  const last = ls.length ? ls[ls.length - 1].end : 0;
  return { start: si === 0 ? 0 : +(first - 0.27).toFixed(3), lastEnd: last };
});
for (let si = 0; si < sceneBounds.length; si++) {
  sceneBounds[si].end = si === sceneBounds.length - 1 ? duration : sceneBounds[si + 1].start;
}
const timeline = {
  episode: episode.id || path.basename(epAbs),
  fps: episode.fps || 24,
  width: episode.size?.[0] || 1080,
  height: episode.size?.[1] || 1920,
  duration,
  scenes: sceneDefs.map((sc, si) => ({ ...sc, start: sceneBounds[si].start, end: sceneBounds[si].end })),
  lines: tlines,
};
fs.writeFileSync(path.join(epAbs, 'timeline.json'), JSON.stringify(timeline, null, 1));

// ---------- 3) Audio mix ----------
const mixJob = path.join(outDir, 'mixjob.json');
fs.writeFileSync(mixJob, JSON.stringify({
  out: path.join(outDir, 'mix.wav'),
  duration,
  narration: tlines.map((l, i) => ({ wav: path.join(linesDir, manifest[flat[i].id].file), start: l.start })),
  music: { style: episode.music?.style ?? 'soft', gain: episode.music?.gain ?? 0.16 },
}, null, 1));
if (!flags['no-mix']) {
  const r = spawnSync(py, [path.join(ROOT, 'tools', 'audio_mix.py'), '--job', mixJob], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('Audio mix failed'); process.exit(1); }
}

const speech = tlines.reduce((a, l) => a + (l.end - l.start), 0);
console.log(`[timeline] ${epRel} | engine=${engine} | ${tlines.length} lines | speech ${speech.toFixed(1)}s | total ${duration.toFixed(2)}s @ ${timeline.fps}fps`);
for (const l of tlines) console.log(`  ${String(l.start.toFixed(2)).padStart(6)}s → ${String(l.end.toFixed(2)).padStart(6)}s  ${l.who.padEnd(9)} ${l.shot.padEnd(7)} ${l.text.slice(0, 64)}`);
