// Run after the Pages build has deployed. Only GET public project resources.
// No cache-busting query strings, mock endpoints, account login or phone calls.
import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import assert from 'node:assert/strict';
import { launch, watch, settled, sizes } from '../tests/browser/support.mjs';

const url = 'https://webinstudio-plugins.github.io/deaddrop-1989-twilio/';
const dir = 'shared';
const paths = (await readdir(dir, { recursive:true, withFileTypes:true }))
  .filter(f => f.isFile() && f.name !== '.nojekyll')
  .map(f => relative(dir, join(f.parentPath, f.name)).split(sep).join('/')).sort();
let bytes = 0;
async function compare(file, target = file) {
  const result = await fetch(url + target, { redirect:'error', signal:AbortSignal.timeout(30000) });
  assert.equal(result.status, 200, 'HTTP ' + result.status + ' for ' + result.url);
  const actual = Buffer.from(await result.arrayBuffer());
  assert.ok(actual.equals(await readFile(join(dir,file))), 'Unexpected bytes at ' + result.url);
  if (file.endsWith('.mjs')) assert.match(result.headers.get('content-type'), /javascript/);
  if (!target) console.log('HTTP 200 ' + result.url + ' matches shared/index.html');
  else bytes += actual.length;
}
await compare('index.html','');
for (let i = 0; i < paths.length; i += 4) await Promise.all(paths.slice(i,i+4).map(path => compare(path)));
console.log(`${paths.length} public assets match ${bytes} local bytes.`);

const browser = await launch();
try {
  const page = await browser.newPage({ viewport:sizes[0] });
  const errors = watch(page);
  const connections = [];
  page.on('websocket', ws => connections.push(ws.url()));
  page.on('request', r => {
    if (['xhr','fetch'].includes(r.resourceType()) || !r.url().startsWith(url)) connections.push(r.url());
  });
  await page.goto(url);
  await page.locator('#barge').waitFor();
  assert.equal(await page.locator('#modeName').textContent(), 'Browser Payphone Simulator');
  await page.locator('#barge').click();
  await page.locator('#retained').waitFor();
  assert.equal(await page.locator('#retained').textContent(), 'I can see the clock above ');
  await page.keyboard.press('Escape');
  await settled(page);
  await page.getByRole('button',{ name:'Verify cover' }).click();
  await settled(page);
  await page.setViewportSize(sizes[2]);
  for (const char of '123472') await page.locator(`[data-digit="${char}"]`).click();
  assert.equal(await page.locator('#clues .found').count(), 6);
  assert.equal(await page.locator('#gateState').textContent(), 'OPEN');
  await page.getByRole('button',{ name:'Extract now' }).click();
  await page.locator('#restart').waitFor();
  assert.equal(await page.locator('#outcome').textContent(), 'Extracted');
  await page.locator('[data-view="inspector"]').click();
  await page.locator('[data-type="interrupt"]').click();
  assert.equal(JSON.parse(await page.locator('#frameJSON').textContent()).type,'interrupt');
  await page.locator('[data-view="dossier"]').click();
  await page.locator('#verify').click();
  await page.locator('#verdict.green').waitFor();
  await page.locator('#tamper').click();
  await page.locator('#verdict.red').waitFor();
  assert.match(await page.locator('#verdict').textContent(), /Tamper detected/);
  assert.deepEqual(connections, []);
  assert.deepEqual(errors, []);
  console.log('Public Chromium playthrough passed. 6 clues, EXTRACTED, 1 cut, checksum verified, tampering detected, 0 browser errors, 0 backend connections.');
} finally {
  await browser.close();
}
