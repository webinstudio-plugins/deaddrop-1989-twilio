import { copyFile, mkdir, readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const check = process.argv.includes('--check');
async function files(dir) {
  const entries = await readdir(join(root, dir), { recursive: true, withFileTypes: true });
  return entries.filter(e => !e.isDirectory()).map(e => {
    if (!e.isFile()) throw Error(`Unexpected link in ${dir}/${e.name}`);
    return join(e.parentPath, e.name).slice(join(root, dir).length + 1);
  }).sort();
}

const sources = await files('shared');
for (const dir of ['public', 'docs']) {
  const extras = (await files(dir)).filter(file => !sources.includes(file));
  if (extras.length) throw Error(`Unexpected files in ${dir}: ${extras.join(', ')}`);
  for (const file of sources) {
    const src = join(root, 'shared', file);
    const dest = join(root, dir, file);
    if (!check) {
      await mkdir(dirname(dest), { recursive: true });
      await copyFile(src, dest);
    }
    if (!(await readFile(src)).equals(await readFile(dest))) throw Error(`Out of sync: ${dir}/${file}`);
  }
}
console.log(`${sources.length} shared files verified byte-for-byte in public/ and docs/.`);
