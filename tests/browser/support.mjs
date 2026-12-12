import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { mkdir } from 'node:fs/promises';

export const sizes = [{ width:1440, height:900 }, { width:1280, height:800 }, { width:390, height:844 }];
export const args = ['--disable-lcd-text', '--font-render-hinting=none',
  '--disable-gpu', '--disable-gpu-compositing', '--disable-webgl', '--disable-webgpu',
  '--disable-accelerated-2d-canvas', '--disable-accelerated-video-decode', '--disable-accelerated-video-encode',
  '--disable-vulkan', '--disable-features=Vulkan,UseSkiaRenderer,WebGPU', '--mute-audio'];
export async function launch() {
  process.env.CUDA_VISIBLE_DEVICES = '';
  await mkdir('.qa', { recursive: true });
  return chromium.launch({ headless: true, args });
}
export function watch(page) {
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push(e.stack));
  page.on('crash', () => errors.push('page crashed'));
  page.on('requestfailed', request => errors.push(`${request.url()} ${request.failure()?.errorText}`));
  page.on('response', res => { if (res.status() >= 400) errors.push(`${res.url()} ${res.status()}`); });
  return errors;
}
export async function mirror() {
  const prefix = '/deaddrop-1989-twilio/';
  const requests = [];
  const server = createServer(async (req, res) => {
    requests.push(req.url);
    const file = req.url.slice(prefix.length).split('?')[0] || 'index.html';
    const mime = { '.js':'text/javascript', '.mjs':'text/javascript', '.svg':'image/svg+xml',
      '.html':'text/html', '.css':'text/css', '.woff2':'font/woff2' }[extname(file)];
    try {
      if (!req.url.startsWith(prefix) || !mime || file.includes('..')) throw Error();
      const content = await readFile(new URL('../../docs/' + file, import.meta.url));
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' });
      res.end(content);
    } catch { res.writeHead(404); res.end(); }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return { url: `http://127.0.0.1:${server.address().port}${prefix}`, requests,
    close: () => new Promise(resolve => server.close(resolve)) };
}
export async function ready(page, url) {
  page.setDefaultTimeout(6000);
  await page.goto(url);
  await page.locator('#keypad button').first().waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
}
export const settled = page => page.waitForFunction(() => !document.querySelector('.cursor'));
export const resize = (page, viewport) => page.setViewportSize(viewport);
