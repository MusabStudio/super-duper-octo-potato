#!/usr/bin/env node
// Project Zero 4.0 — browser determinism check for the story runtime.
//
// Loads a compiled story (episodes/<dir> with timeline.kind === "story-timeline") in headless Chromium,
// calls window.__probe(t) at a set of times in one order, then again in shuffled/reversed orders, and
// requires the serialized state fingerprints (camera, bloom, DOM overlays, captions, VFX, every character
// bone) to be byte-identical for the same t regardless of sampling order.
//
// Usage: node tools/determinism.mjs <episodeDir> [--times 0,5,10,3,8,1] [--width 540] [--height 960]
//        [--swiftshader] [--json] [--no-write]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launchEngine } from './server.mjs';

function parseArgs(argv) {
  const out = { _: [], flags: {} };
  const bools = new Set(['swiftshader', 'json', 'no-write', 'help']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (bools.has(k)) out.flags[k] = true; else out.flags[k] = argv[++i];
    } else out._.push(a);
  }
  return out;
}

const { _, flags } = parseArgs(process.argv.slice(2));
if (flags.help || !_[0]) {
  console.log('Usage: node tools/determinism.mjs <episodeDir> [--times 0,5,10,3,8,1] [--width 540] [--height 960] [--json] [--no-write]');
  process.exit(flags.help ? 0 : 1);
}
const epRel = _[0].replace(/\\/g, '/').replace(/\/+$/, '');
const epDir = path.join(ROOT, epRel);
const tlPath = path.join(epDir, 'timeline.json');
if (!fs.existsSync(tlPath)) { console.error(`Missing ${epRel}/timeline.json — run: npm run story:compile -- ${epRel}`); process.exit(1); }
const tl = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
if (tl.kind !== 'story-timeline') { console.error(`${epRel}/timeline.json is not a compiled story timeline (kind=${tl.kind})`); process.exit(1); }
const duration = Number(tl.duration) || 10;
const requested = String(flags.times || '0,5,10,3,8,1').split(',').map((s) => Number(s.trim())).filter(Number.isFinite);
if (!requested.length) { console.error('No valid --times given'); process.exit(1); }
// clamp times into [0, duration - 1 frame] so short stories still probe valid timestamps
const fps = Number(tl.fps) || 24;
const times = [...new Set(requested.map((t) => Math.max(0, Math.min(duration - 1 / fps, t))))];
const width = Number(flags.width || 540), height = Number(flags.height || 960);

// deterministic re-orderings (no Math.random): reverse, rotation by 2, evens-then-odds, sorted
const orders = [
  times,
  [...times].reverse(),
  times.map((_, i) => times[(i + 2) % times.length]),
  [...times.filter((_, i) => i % 2 === 0), ...times.filter((_, i) => i % 2 === 1)],
  [...times].sort((a, b) => a - b),
];

const t0 = Date.now();
const eng = await launchEngine({ ep: epRel, width, height, page: 'engine/story.html', extra: 'msaa=0', swiftshader: !!flags.swiftshader });
try {
  const info = await eng.page.evaluate(() => window.__info || null);
  if (!info || info.film !== 'story') throw new Error(`engine/story.html did not load a story timeline (info=${JSON.stringify(info)})`);
  const snap = {};
  let firstOrderSnaps = null;
  const results = [];
  for (let oi = 0; oi < orders.length; oi++) {
    const order = orders[oi];
    const got = {};
    for (const t of order) got[t] = await eng.page.evaluate((tt) => JSON.stringify(window.__probe(tt)), t);
    if (oi === 0) firstOrderSnaps = got;
    const res = { order, pass: true, diffs: [] };
    for (const t of order) {
      if (oi > 0 && got[t] !== firstOrderSnaps[t]) {
        res.pass = false;
        let why = 'fingerprint differs';
        try {
          const a = JSON.parse(firstOrderSnaps[t]), b = JSON.parse(got[t]);
          const keys = Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
          why = 'differs in: ' + keys.join(', ');
        } catch { /* ignore */ }
        res.diffs.push({ t, why });
      }
    }
    results.push(res);
    if (oi === 0) firstOrderSnaps = got; // keep original reference
  }
  // stability: calling the very first time twice in a row inside the SAME last order yields the same bytes
  let repeatOk = true;
  for (const t of orders[orders.length - 1]) {
    const again = await eng.page.evaluate((tt) => JSON.stringify(window.__probe(tt)), t);
    if (again !== firstOrderSnaps[t]) { repeatOk = false; results[results.length - 1].diffs.push({ t, why: 'second call at same t differs' }); }
  }
  if (!repeatOk) results[results.length - 1].pass = false;

  const pass = results.every((r) => r.pass) && repeatOk;
  const out = {
    episode: epRel, title: info.title, duration, fps, probeSize: [width, height],
    times, ordersChecked: orders.length, repeatOk, pass,
    samples: Object.fromEntries(times.map((t) => [t, firstOrderSnaps[t]])),
    results, elapsedMs: Date.now() - t0,
  };
  if (!flags['no-write']) {
    const outDir = path.join(epDir, 'out'); fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'determinism.json'), JSON.stringify(out, null, 2));
  }
  if (flags.json) {
    console.log(JSON.stringify({ episode: epRel, pass, times, ordersChecked: orders.length, results, elapsedMs: out.elapsedMs }, null, 2));
  } else {
    console.log(`[determinism] ${epRel} — ${info.title} (${duration.toFixed(2)}s, ${info.stats?.characters ?? '?'} chars, ${info.stats?.shots ?? '?'} shots) @ ${width}×${height}`);
    console.log(`  times: [${times.join(', ')}]  orders: ${orders.length}  repeat-call check: ${repeatOk ? 'ok' : 'FAILED'}`);
    for (const r of results) console.log(`  ${r.pass ? 'PASS' : 'FAIL'}  [${r.order.join(', ')}]${r.diffs.length ? '  → ' + r.diffs.map((d) => `t=${d.t}: ${d.why}`).join('; ') : ''}`);
    console.log(`  fingerprint bytes/time ≈ ${Math.round(JSON.stringify(firstOrderSnaps).length / times.length)} | ${out.elapsedMs} ms`);
    console.log(pass ? `[determinism] PASS — identical state at identical timestamps in every sampling order` : `[determinism] FAIL`);
  }
  await eng.close();
  process.exit(pass ? 0 : 1);
} catch (e) {
  await eng.close().catch(() => {});
  console.error('[determinism] ERROR', e.message);
  if (eng.logs?.length) console.error(eng.logs.slice(0, 10).join('\n'));
  process.exit(1);
}
