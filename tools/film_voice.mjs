#!/usr/bin/env node
// Voice + audio bed builder for CINEMATIC films (mode: "cinematic").
// Usage: node tools/film_voice.mjs episodes/<series>/<ep> [--force] [--no-tts] [--no-mix]
// Reads episode.json { film, lines:[{id,who,text,at,voice,speed,echo}], fx:[...], music, cues, duration, fps, size }
// Writes audio/lines/*.wav, audio/tts.json, timeline.json (duration, cues, 3 dialogue lines) and audio/mix.wav.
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
if (!pos[0]) { console.log('Usage: node tools/film_voice.mjs <episodeDir> [--force] [--no-tts] [--no-mix]'); process.exit(0); }

const epRel = pos[0].replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
const epAbs = path.join(ROOT, epRel);
const episode = JSON.parse(fs.readFileSync(path.join(epAbs, 'episode.json'), 'utf8').replace(/^\uFEFF/, ''));
const film = episode;
const engine = film.tts || episode.tts || 'kokoro';
const outDir = path.join(epAbs, 'audio');
const linesDir = path.join(outDir, 'lines');
fs.mkdirSync(linesDir, { recursive: true });

const filmLines = (episode.lines || []).map((l) => ({
  id: l.id,
  who: l.who || 'narrator',
  text: String(l.text).trim(),
  at: Number(l.at),
  voice: l.voice || episode.voice || 'am_onyx',
  speed: Number(l.speed ?? film.voiceSpeed ?? 0.95),
  echo: !!l.echo,
}));
for (const l of filmLines) {
  if (!Number.isFinite(l.at)) { console.error(`Line ${l.id} has no numeric "at" time`); process.exit(1); }
}

// ---------- 1) TTS ----------
const jobPath = path.join(outDir, 'job.json');
fs.writeFileSync(jobPath, JSON.stringify({
  model: path.join(ROOT, 'assets', 'models', 'kokoro', 'kokoro-v1.0.onnx'),
  voices: path.join(ROOT, 'assets', 'models', 'kokoro', 'voices-v1.0.bin'),
  outDir: linesDir,
  lines: filmLines.map((l) => ({ id: l.id, text: l.text, voice: l.voice, speed: l.speed, lang: episode.lang || 'en-us' })),
}, null, 1));
const py = process.env.PYTHON || 'python';
if (!flags['no-tts'] && filmLines.length) {
  const args = [path.join(ROOT, 'tools', 'tts', engine === 'edge' ? 'edge_tts_runner.py' : 'kokoro_tts.py'), '--job', jobPath];
  if (flags.force) args.push('--force');
  const r = spawnSync(py, args, { stdio: 'inherit' });
  if (r.status !== 0) { console.error(`TTS failed (${engine})`); process.exit(1); }
}
const manifestPath = path.join(linesDir, 'tts.json');
const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};

// ---------- 2) Timeline ----------
const cleanWord = (w) => String(w).replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9'!?]+$/g, '') || String(w);
function estimateWords(text, dur) {
  const toks = text.split(/\s+/).filter(Boolean);
  const weights = toks.map((t) => {
    const c = t.replace(/[^A-Za-z0-9']/g, '').length;
    const pause = /[.!?]$/.test(t) ? 2.8 : /[,;:]$/.test(t) ? 1.3 : 0;
    return Math.max(1.2, c * 0.62 + 1.0 + pause);
  });
  const total = weights.reduce((a, b) => a + b, 0);
  const lead = Math.min(0.05, dur * 0.02);
  const span = dur - lead * 2;
  let acc = 0;
  return toks.map((w, i) => {
    const s = lead + (acc / total) * span; acc += weights[i];
    const e = lead + (acc / total) * span;
    return { w: cleanWord(w), start: +s.toFixed(3), end: +e.toFixed(3) };
  });
}

const duration = Number(film.duration || episode.duration || 50);
const tlines = [];
const narration = [];
filmLines.forEach((l) => {
  const m = manifest[l.id] || { duration: 1.0 };
  let words = Array.isArray(m.words) && m.words.length
    ? m.words.map((w) => ({ w: cleanWord(w.w), start: w.start, end: Math.min(m.duration, Math.max(w.start + 0.06, w.end)) }))
    : estimateWords(l.text, m.duration);
  words = words.map((w) => ({ w: w.w, start: +(l.at + w.start).toFixed(3), end: +(l.at + w.end).toFixed(3) }));
  tlines.push({
    id: l.id, who: l.who, text: l.text, start: +l.at.toFixed(3), end: +(l.at + m.duration).toFixed(3),
    words, echo: l.echo, emotion: 'neutral', pose: '', shot: 'auto', action: '',
  });
  const wav = path.join(linesDir, m.file || `${l.id}.wav`);
  narration.push({ wav, start: l.at, gain: 1.0 });
  if (l.echo) {
    narration.push({ wav, start: l.at + 0.17, gain: 0.34 });
    narration.push({ wav, start: l.at + 0.36, gain: 0.17 });
    narration.push({ wav, start: l.at + 0.58, gain: 0.08 });
  }
});
tlines.sort((a, b) => a.start - b.start);

const timeline = {
  episode: episode.id || path.basename(epAbs),
  cinematic: true,
  fps: episode.fps || 24,
  width: episode.size?.[0] || 1080,
  height: episode.size?.[1] || 1920,
  duration,
  tag: episode.tag || '',
  cues: film.cues || {},
  lines: tlines,
  fx: film.fx || [],
};
fs.writeFileSync(path.join(epAbs, 'timeline.json'), JSON.stringify(timeline, null, 1));

// ---------- 3) Mix ----------
const mixJob = path.join(outDir, 'mixjob.json');
fs.writeFileSync(mixJob, JSON.stringify({
  out: path.join(outDir, 'mix.wav'),
  duration,
  narration,
  music: film.music || episode.music || { style: 'drone', gain: 0.3 },
  fx: film.fx || [],
}, null, 1));
if (!flags['no-mix']) {
  const r = spawnSync(py, [path.join(ROOT, 'tools', 'audio_mix.py'), '--job', mixJob], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('Audio mix failed'); process.exit(1); }
}

console.log(`[film] ${epRel} | ${tlines.length} line(s) | duration ${duration}s @ ${timeline.fps}fps | fx ${(film.fx || []).length}`);
for (const l of tlines) console.log(`  ${l.start.toFixed(2)}s → ${l.end.toFixed(2)}s  ${l.who.padEnd(14)} ${l.text}`);
