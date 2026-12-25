// Writes the file list with hashes, and a version, into docs/sw.js. Run after every change in docs/.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('../docs/', import.meta.url);
const walk = (dir) => readdirSync(new URL(dir, root), { withFileTypes: true })
  .flatMap((f) => (f.isDirectory() ? walk(`${dir}${f.name}/`) : [`${dir}${f.name}`]));

export function stamp() {
  const files = {};
  for (const f of walk('./').map((x) => x.slice(2)).sort()) {
    if (f === 'sw.js' || f.startsWith('.') || /LICENSE|stockfish/.test(f)) continue;
    files[f] = `sha256-${createHash('sha256').update(readFileSync(new URL(f, root))).digest('base64')}`;
  }
  const version = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 10);
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  return sw.replace(/const FILES = \{[\s\S]*?\};/, `const FILES = ${JSON.stringify(files, null, 2)};`).replace(/const VERSION = '.*?';/, `const VERSION = '${version}';`);
}

if (process.argv[1] === new URL(import.meta.url).pathname) writeFileSync(new URL('sw.js', root), stamp());
