#!/usr/bin/env node
// Opens a realtime preview (with audio) in your default browser.
// Usage: node tools/preview.mjs episodes/demo01
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, startServer } from './server.mjs';

const ep = (process.argv[2] || 'episodes/demo01').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
let page = 'engine/index.html';
try {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, ep, 'episode.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (m.mode === 'cinematic') page = 'engine/cinematic.html';
  else if (m.mode === 'story') page = 'engine/story.html';
} catch { /* ignore */ }
const server = await startServer();
const url = `${server.url}/${page}?ep=${encodeURIComponent(ep)}&play=1`;
console.log(`[preview] ${url}`);
console.log('[preview] click TAP TO PLAY in the browser. Press Ctrl+C here to stop the server.');
try {
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref();
  else if (process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
  else spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
} catch { /* ignore */ }
process.on('SIGINT', async () => { await server.close(); process.exit(0); });
setInterval(() => {}, 1 << 30);
