import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measureInterrupts } from './measure.mjs';

export async function benchmark() {
  const report = { node: process.version, ...await measureInterrupts() };
  console.log(JSON.stringify(report));
  assert.equal(report.exact, 200);
  assert.ok(report.localAbortMs.p95 < 1, 'Local abort p95 must be under 1 ms');
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await benchmark();
