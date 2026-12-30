// Tiny static file server + headless Chromium launcher shared by the CLI tools.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

export function startServer(root = ROOT) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://x');
        let p = decodeURIComponent(u.pathname);
        if (p === '/') p = '/engine/index.html';
        const file = path.normalize(path.join(root, p));
        if (!file.startsWith(path.normalize(root))) { res.writeHead(403); res.end(); return; }
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found: ' + p); return; }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
        });
        fs.createReadStream(file).pipe(res);
      } catch (e) {
        res.writeHead(500); res.end(String(e));
      }
    });
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      resolve({ url: `http://127.0.0.1:${port}`, port, close: () => new Promise((r) => srv.close(r)) });
    });
  });
}

export function findChromium() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const pw = path.join(local, 'ms-playwright');
  if (fs.existsSync(pw)) {
    const dirs = fs.readdirSync(pw).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const d of dirs) {
      for (const rel of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe']) {
        const exe = path.join(pw, d, rel);
        if (fs.existsSync(exe)) return exe;
      }
    }
  }
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error('No Chromium/Chrome/Edge found. Run `npx playwright install chromium` or set CHROME_PATH.');
}

export const GPU_ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--force_high_performance_gpu']; // NVIDIA Quadro P520
export const GPU_LOW_ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl']; // Intel UHD (default adapter)
export const SW_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

/**
 * Opens the engine page for an episode in headless Chromium and waits until it is ready.
 * @param {{ep:string, width:number, height:number, swiftshader?:boolean, play?:boolean}} o
 */
export async function launchEngine(o) {
  const server = await startServer();
  const exe = findChromium();
  const args = [
    ...(o.swiftshader ? SW_ARGS : o.gpu === 'low' ? GPU_LOW_ARGS : GPU_ARGS),
    '--hide-scrollbars', '--mute-audio', '--force-device-scale-factor=1',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
  ];
  const browser = await chromium.launch({ executablePath: exe, headless: true, args });
  const context = await browser.newContext({
    viewport: { width: o.width, height: o.height },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  const extra = o.extra ? `&${o.extra.replace(/^&/, '')}` : '';
  const qs = `ep=${encodeURIComponent(o.ep)}&h=${o.height}${o.play ? '&play=1' : ''}${extra}`;
  const pageName = o.page || 'engine/index.html';
  await page.goto(`${server.url}/${pageName}?${qs}`, { waitUntil: 'load', timeout: 60000 });
  try {
    await page.waitForFunction('window.__ready === true', null, { timeout: 60000 });
  } catch (e) {
    const err = await page.evaluate(() => document.getElementById('err')?.textContent || '').catch(() => '');
    await browser.close(); await server.close();
    throw new Error(`Engine failed to start.\n${err}\n${logs.join('\n')}`);
  }
  return {
    server, browser, page, logs,
    close: async () => { await browser.close().catch(() => {}); await server.close(); },
  };
}
