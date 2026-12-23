// GitHub Pages still serves the old app from docs/ on every push to main, and people's todos live in it.
// This pins docs/ to the frozen copy of that release, so no later work changes the old app by accident.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = fileURLToPath(new URL('../docs', import.meta.url));
const RELEASE = fileURLToPath(new URL('./fixtures/release-70697eb65c', import.meta.url));

// Every file's path, sorted. .DS_Store is gitignored, so the Mac's never reach Pages.
const files = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((e) => !e.isDirectory() && e.name !== '.DS_Store')
  .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join('/'))
  .sort();

// What differs between a served folder and the release. .nojekyll is Pages' own switch, not part of the app.
function differences(served, release) {
  const has = files(served);
  const wants = [...files(release), '.nojekyll'].sort();
  return [
    ...wants.filter((f) => !has.includes(f)).map((f) => `missing: ${f}`),
    ...has.filter((f) => !wants.includes(f)).map((f) => `extra: ${f}`),
    ...has.filter((f) => f !== '.nojekyll' && wants.includes(f) && !readFileSync(join(served, f)).equals(readFileSync(join(release, f)))).map((f) => `changed: ${f}`),
  ];
}

test('docs/ is file for file the last release of the old app, plus .nojekyll', () => {
  assert.ok(files(RELEASE).length > 30, 'the fixture is there');
  assert.deepEqual(differences(DOCS, RELEASE), []);
});

test('a changed byte, a missing file and an extra file are each reported', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'planner-old-app-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const copy = join(root, 'docs');
  cpSync(DOCS, copy, { recursive: true });
  appendFileSync(join(copy, 'css/app.css'), ' ');
  renameSync(join(copy, 'js/app.js'), join(copy, 'js/app2.js'));
  writeFileSync(join(copy, 'notes.md'), 'x');
  assert.deepEqual(differences(copy, RELEASE), ['missing: js/app.js', 'extra: js/app2.js', 'extra: notes.md', 'changed: css/app.css']);
});
