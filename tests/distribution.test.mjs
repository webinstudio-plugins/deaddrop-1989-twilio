import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fixture } from './helpers.mjs';
import { benchmark } from '../scripts/benchmark.mjs';

const list = async dir => (await readdir(dir, { recursive: true, withFileTypes: true }))
  .filter(f => f.isFile()).map(f => join(f.parentPath, f.name).slice(dir.length + 1)).sort();

for (const target of ['public', 'docs']) {
  test(`${target} mirrors every shared file byte-for-byte with no extras`, async () => {
    const files = await list('shared');
    assert.ok(files.includes('relay.mjs') && files.includes('persona-engine.mjs') && files.includes('app.js'));
    assert.deepEqual(await list(target), files);
    for (const file of files) {
      const from = await readFile(join('shared', file));
      const to = await readFile(join(target, file));
      assert.ok(from.equals(to), `${target}/${file} drifted`);
    }
  });
}

test('all client scripts, fonts and images served by Node match static bytes and MIME types', async t => {
  const srv = await fixture(t);
  for (const name of await list('docs')) {
    if (name === '.nojekyll') continue;
    const response = await fetch(srv.url + '/' + name.replaceAll('\\', '/'));
    assert.equal(response.status, 200, name);
    if (name.endsWith('.mjs')) assert.match(response.headers.get('content-type'), /javascript/);
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(await readFile(join('docs', name))), name);
  }
  for (const path of ['/', '/live']) {
    assert.equal(await (await fetch(srv.url + path)).text(), await readFile('docs/index.html', 'utf8'));
  }
});

test('no private environment files, caches, audio or video are tracked', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding:'utf8' }).split('\0');
  assert.ok(tracked.includes('package.json'));
  const forbidden = /(^|\/)(?:\.env($|\.(?!example$))|\.local\/|\.qa\/)|\.(mp4|mp3|pem|key|p12)$/i;
  assert.deepEqual(tracked.filter(file => forbidden.test(file)), []);
});
test('demo video, nested audio, local credentials and scratch folders are ignored', () => {
  const probes = ['deaddrop_live_demo_2026.mp4', 'media/test.mp4', 'assets/test.mp3', '.env', '.env.production', 'server/.env', '.local/file', '.qa/capture.png'];
  const ignored = execFileSync('git', ['check-ignore', '--no-index', ...probes], { encoding: 'utf8' });
  assert.deepEqual(ignored.trim().split(/\r?\n/), probes);
});

test('200 real in-flight cancellations repair exactly with sub-ms local abort p95', { timeout: 60000 }, async () => {
  const stats = await benchmark();
  assert.equal(stats.exact, 200);
});

test('four different console captures are 1440×900 PNGs', async () => {
  const captures = [];
  for (const name of ['01_wiretap_platform_console', '02_barge_in_maren_repair',
    '03_conversation_relay_wire', '04_redacted_dossier_checksum']) {
    const png = await readFile(join('assets', name + '.png'));
    assert.equal(png.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), 1440, name);
    assert.equal(png.readUInt32BE(20), 900, name);
    assert.ok(!captures.some(other => other.equals(png)));
    captures.push(png);
  }
});
