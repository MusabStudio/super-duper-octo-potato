#!/usr/bin/env node
// Scaffolds a new episode folder with a template episode.json.
// Usage: node tools/new-episode.mjs episodes/ep02-my-story
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './server.mjs';

const target = process.argv[2];
if (!target) { console.log('Usage: node tools/new-episode.mjs episodes/<slug>'); process.exit(0); }
const dir = path.resolve(ROOT, target);
if (fs.existsSync(path.join(dir, 'episode.json'))) { console.error(`Already exists: ${path.join(dir, 'episode.json')}`); process.exit(1); }
fs.mkdirSync(dir, { recursive: true });

const template = {
  id: path.basename(dir),
  title: 'Untitled episode',
  tag: 'PART 1',
  fps: 24,
  size: [1080, 1920],
  tts: 'kokoro',
  voice: 'am_michael',
  voiceSpeed: 1.08,
  music: { style: 'soft', gain: 0.17 },
  cast: {
    bolt: { shirt: '#2d6cdf', pants: '#232733', skin: '#f4c94a', hair: '#1b1b22', voice: 'am_puck', speed: 1.1 },
    mayor: { shirt: '#7a2e2e', pants: '#2a2a2a', skin: '#e8b98a', hair: '#d8d8d8', hat: true, hatColor: '#1b1b22', scale: 1.18, voice: 'am_adam', speed: 1.0 },
  },
  scenes: [
    {
      set: 'town',
      time: 'day',
      lines: [
        { say: 'In this town, replace this line with your hook.', who: 'narrator', shot: 'wide' },
        { say: 'Wait. What does that mean?', who: 'bolt', emotion: 'shocked', shot: 'closeup', pose: 'shocked' },
        { say: 'It means exactly what it sounds like, kid.', who: 'mayor', emotion: 'determined', shot: 'mid', pose: 'point' },
        { say: 'Then why is everyone still smiling?', who: 'bolt', emotion: 'neutral', shot: 'closeup', pose: 'think' },
        { say: 'Every night, the whole town waits for the signal.', who: 'narrator', shot: 'two' },
        { say: 'Ready. Set. Snore!', who: 'mayor', emotion: 'happy', shot: 'low', pose: 'wave' },
      ],
    },
  ],
};
fs.writeFileSync(path.join(dir, 'episode.json'), JSON.stringify(template, null, 2));
console.log(`[new] ${path.join(dir, 'episode.json')}`);
console.log(`Next: npm run voice -- ${target} && npm run stills -- ${target} && npm run render -- ${target}`);
