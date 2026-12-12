// Headless Chromium renderer (Chrome DevTools Protocol over Node's built-in
// WebSocket). Uses the locally installed Playwright Chromium; no new
// dependency. Renders an SVG/HTML string to JPEG, PNG or PDF bytes.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function chromePath() {
  const candidates = [
    process.env.YUVA_CHROME,
    `${process.env.LOCALAPPDATA}/ms-playwright/chromium-1234/chrome-win64/chrome.exe`,
  ].filter(Boolean);
  const hit = candidates.find((p) => existsSync(p));
  if (!hit) throw new Error('Chromium bulunamadı (YUVA_CHROME ile yol verin)');
  return hit;
}

export async function openRenderer({ port = 9347 } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'yuva-render-'));
  const proc = spawn(
    chromePath(),
    ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', 'about:blank'],
    { stdio: 'ignore' },
  );
  let ws;
  for (let i = 0; i < 60 && !ws; i++) {
    try {
      const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      ws = new WebSocket(v.webSocketDebuggerUrl);
    } catch {
      await sleep(250);
    }
  }
  if (!ws) throw new Error('Chromium başlatılamadı');
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(JSON.stringify(msg.error)));
      else res(msg.result);
    }
  });
  let session = null;
  const send = (method, params = {}, sid = session) =>
    new Promise((res, rej) => {
      const msg = { id: ++id, method, params };
      if (sid) msg.sessionId = sid;
      pending.set(msg.id, { res, rej });
      ws.send(JSON.stringify(msg));
    });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, null);
  ({ sessionId: session } = await send('Target.attachToTarget', { targetId, flatten: true }, null));
  await send('Page.enable');

  async function load(html, width, height) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const frame = await send('Page.getFrameTree');
    await send('Page.setDocumentContent', { frameId: frame.frameTree.frame.id, html });
    await sleep(120);
  }

  const page = (body) =>
    `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff}svg{display:block}</style></head><body>${body}</body></html>`;

  return {
    async image(svg, width, height, format = 'jpeg', quality = 86) {
      await load(page(svg), width, height);
      const shot = await send('Page.captureScreenshot', {
        format,
        ...(format === 'jpeg' ? { quality } : {}),
        clip: { x: 0, y: 0, width, height, scale: 1 },
      });
      return Buffer.from(shot.data, 'base64');
    },
    async pdf(html) {
      await load(html, 794, 1123);
      const out = await send('Page.printToPDF', { printBackground: true, paperWidth: 8.27, paperHeight: 11.69, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0 });
      return Buffer.from(out.data, 'base64');
    },
    async close() {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      proc.kill();
      await sleep(300);
      try {
        rmSync(profile, { recursive: true, force: true });
      } catch {
        /* profile may still be locked briefly */
      }
    },
  };
}
