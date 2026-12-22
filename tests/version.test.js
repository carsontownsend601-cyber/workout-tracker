// Browsers cache each file for 10 minutes. A shared version in every address stops old and new files mixing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url), read = f => readFileSync(new URL(f, root));
const files = readdirSync(root).filter(f => /\.(js|css)$/.test(f)).sort();
const html = read('index.html').toString();

test('index.html versions every script and stylesheet with the current contents', () => {
  const hash = createHash('sha256');
  files.forEach(f => hash.update(f).update(read(f)));
  const version = hash.digest('hex').slice(0, 8);
  for (const f of files) assert.ok(html.includes(`${f}?v=${version}`), `index.html needs ${f}?v=${version}`);
  assert.deepEqual([...new Set(html.match(/\?v=\w+/g))], [`?v=${version}`]);
});
