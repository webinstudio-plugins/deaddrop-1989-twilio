// Reproduce all four plates from one call, using the shipped UI and no state fixtures.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launch, mirror, watch, ready, settled, sizes } from '../tests/browser/support.mjs';

await mkdir('assets', { recursive: true });
const browser = await launch();
const app = await mirror();
try {
  const page = await browser.newPage({ viewport: sizes[0], deviceScaleFactor: 1 });
  const errors = watch(page);
  await ready(page, app.url);
  await page.evaluate(() => Promise.all(Array.from(document.images, image => image.decode())));
  async function capture(name) {
    await page.mouse.move(0, 0);
    const png = await page.screenshot({ path: `assets/${name}.png`, fullPage: false });
    assert.equal(png.readUInt32BE(16), 1440);
    assert.equal(png.readUInt32BE(20), 900);
    assert.deepEqual(errors, []);
    console.log(`${name}.png   1440×900   ${png.length} bytes`);
  }
  const click = selector => page.locator(selector).click();
  async function keys(digits) {
    for (const char of digits) await click(`button[data-digit="${char}"]`);
  }
  async function say(line) {
    await page.locator('#promptInput').fill(line);
    await page.locator('#promptInput').press('Enter');
    await settled(page);
  }

  await click('#quick button:first-child');
  await settled(page);
  await keys('13');
  await page.waitForTimeout(480); // Let the key spring back and the tone decay.
  assert.equal(await page.locator('#clues .found').count(), 3);
  await capture('01_wiretap_platform_console');

  await say('Run, Maren! The boat is waiting.');
  await say('Hurry! Cross the platform now!');
  await say('Shout to the boatman!');
  await click('#barge');
  await page.locator('#retained').waitFor();
  await settled(page);
  assert.match(await page.locator('.reaction').textContent(), /Footsteps/);
  assert.equal(await page.locator('#retained').textContent(), 'I can see the clock above ');
  await capture('02_barge_in_maren_repair');

  await click('#closeDialog');
  await click('[data-view="inspector"]');
  const cut = page.locator('#frameRows').getByRole('button', { name: 'interrupt', exact: true });
  await cut.evaluate(el => el.scrollIntoView({ block: 'center' }));
  await cut.click();
  const frame = JSON.parse(await page.locator('#frameJSON').textContent());
  assert.equal(frame.utteranceUntilInterrupt, 'I can see the clock above ');
  await capture('03_conversation_relay_wire');

  await click('[data-view="console"]');
  await keys('072472');
  assert.equal(await page.locator('#clues .found').count(), 6);
  await click('#quick button:last-child');
  await page.locator('#restart').waitFor();
  assert.equal(await page.locator('#outcome').textContent(), 'Extracted');
  await click('[data-view="dossier"]');
  await click('#verify');
  await page.locator('#verdict.green').waitFor();
  await page.locator('#timeline').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await capture('04_redacted_dossier_checksum');
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await app.close();
}
