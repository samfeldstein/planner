import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { stamp } from '../tools/stamp.mjs';

const swTemplate = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const PAGE = '<!doctype html><html><head><meta name="planner-version" content=""><title>Planner</title></head><body></body></html>';

// A folder as astro build leaves it: the page not stamped, sw.js still the template.
function built(t, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'planner-stamp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = {
    'index.html': PAGE,
    'manifest.webmanifest': '{}',
    'sw.js': swTemplate,
    'css/app.css': 'body{}',
    'fonts/Kalam-Regular.woff2': 'font',
    'icons/180.png': 'icon',
    'assets/App.abc123.js': 'export {}',
    ...extra,
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

const read = (dir, path) => readFileSync(join(dir, path), 'utf8');
const listed = (dir) => JSON.parse(read(dir, 'sw.js').match(/^const ASSETS = (\[[\s\S]*?\]);/m)[1]);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const all = (dir) => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort().map((f) => [f, readFileSync(f, 'utf8')]));

test('stamps one release hash into the page and sw.js', (t) => {
  const dir = built(t);
  const { version } = stamp(dir, { swTemplate });
  assert.match(version, /^[0-9a-f]{10}$/);
  assert.ok(read(dir, 'index.html').includes(`<meta name="planner-version" content="${version}">`));
  assert.ok(read(dir, 'sw.js').includes(`const VERSION = '${version}';`));
  assert.doesNotMatch(read(dir, 'sw.js'), /__VERSION__|__ASSETS__/);
});

test('sw.js lists every file but itself, the page as ./', (t) => {
  const dir = built(t);
  stamp(dir, { swTemplate });
  assert.deepEqual(listed(dir).map(([path]) => path).sort(), [
    './', 'assets/App.abc123.js', 'css/app.css', 'fonts/Kalam-Regular.woff2', 'icons/180.png', 'manifest.webmanifest',
  ]);
});

test("each listed SHA-256 is that of the file's bytes after stamping", (t) => {
  const dir = built(t);
  stamp(dir, { swTemplate });
  assert.ok(listed(dir).length > 0, 'nothing is listed');
  for (const [path, hash] of listed(dir)) {
    assert.equal(hash, sha256(readFileSync(join(dir, path === './' ? 'index.html' : path))), path);
  }
});

test('the hash is the same for the same files and new when a file or its name changes', (t) => {
  const { version } = stamp(built(t), { swTemplate });
  assert.match(String(version), /^[0-9a-f]{10}$/);
  assert.equal(stamp(built(t), { swTemplate }).version, version);
  assert.notEqual(stamp(built(t, { 'css/app.css': 'body{ }' }), { swTemplate }).version, version);
  assert.notEqual(stamp(built(t, { 'index.html': PAGE.replace('Planner<', 'Planner!<') }), { swTemplate }).version, version);
  assert.notEqual(stamp(built(t, { 'css/more.css': '' }), { swTemplate }).version, version);
});

test('a file outside the allowlist fails and nothing is written', (t) => {
  for (const path of ['_headers', 'notes/todo.md', 'other.html', 'js/app.js']) {
    const dir = built(t, { [path]: 'x' });
    const before = all(dir);
    assert.throws(() => stamp(dir, { swTemplate }), new RegExp(`Not allowed in a release: ${path}`));
    assert.deepEqual(all(dir), before);
  }
});

test('a missing placeholder or version meta throws and nothing is written', (t) => {
  const cases = [
    [built(t, { 'index.html': PAGE.replace(/<meta[^>]*>/, '') }), swTemplate, /planner-version/],
    [built(t), swTemplate.replace("'__VERSION__'", "'x'"), /placeholders/],
    [built(t), swTemplate.replace('[/*__ASSETS__*/]', '[]'), /placeholders/],
  ];
  for (const [dir, template, message] of cases) {
    const before = all(dir);
    assert.throws(() => stamp(dir, { swTemplate: template }), message);
    assert.deepEqual(all(dir), before);
  }
});

test("Finder's .DS_Store files are deleted, and the release is the same without them", (t) => {
  const plain = stamp(built(t), { swTemplate }).version;
  const dir = built(t, { '.DS_Store': 'x', 'css/.DS_Store': 'x' });
  assert.equal(stamp(dir, { swTemplate }).version, plain);
  assert.ok(listed(dir).length > 0, 'nothing is listed');
  assert.deepEqual(Object.keys(all(dir)).filter((f) => f.includes('.DS_Store')), []);
});

test('any other dotfile fails, like any file outside the allowlist, and nothing is written or deleted', (t) => {
  for (const path of ['.env', 'css/.secret.css', '.well-known/thing.json', '.assetsignore']) {
    const dir = built(t, { [path]: 'x', 'icons/.DS_Store': 'x' });
    const before = all(dir);
    assert.throws(() => stamp(dir, { swTemplate }), (err) => err.message.startsWith('Not allowed in a release: ') && err.message.includes(path));
    assert.deepEqual(all(dir), before);
  }
});

test('a release that changes only sw.js gets its own hash', (t) => {
  // Otherwise Options would show the same version before and after it, and the new worker would share the old one's cache.
  const dir = built(t);
  const first = stamp(dir, { swTemplate }).version;
  const changed = `${swTemplate}\n// a fix to the worker alone\n`;
  const second = stamp(dir, { swTemplate: changed }).version;
  assert.notEqual(second, first);
  assert.ok(read(dir, 'index.html').includes(`content="${second}"`));
  assert.ok(read(dir, 'sw.js').includes(`'${second}'`));
  assert.equal(stamp(dir, { swTemplate: changed }).version, second);
  assert.equal(stamp(dir, { swTemplate }).version, first);
});

test('a second run changes nothing, and on a changed copy it makes a new release', (t) => {
  const dir = built(t);
  const first = stamp(dir, { swTemplate }).version;
  const before = all(dir);
  assert.equal(stamp(dir, { swTemplate }).version, first);
  assert.deepEqual(all(dir), before);

  writeFileSync(join(dir, 'css/app.css'), 'body{color:red}');
  const second = stamp(dir, { swTemplate }).version;
  assert.notEqual(second, first);
  assert.ok(read(dir, 'index.html').includes(`content="${second}"`));
  assert.ok(read(dir, 'sw.js').includes(`'${second}'`));
  assert.equal(listed(dir).find(([path]) => path === 'css/app.css')?.[1], sha256('body{color:red}'));
});
