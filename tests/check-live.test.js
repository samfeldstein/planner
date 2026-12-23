import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { checkSite, compareFile, hasVersion, parseSw } from '../tools/check-live.mjs';

const sha = (text) => createHash('sha256').update(text).digest('hex');
const VERSION = '0123456789';
const PAGE = `<!doctype html><meta name="planner-version" content="${VERSION}"><title>Planner</title>`;
const CSS = 'body { margin: 0 }';
const MANIFEST = '{ "id": "/", "name": "Planner" }';
const ASSETS = [['./', sha(PAGE)], ['css/app.css', sha(CSS)], ['manifest.webmanifest', sha(MANIFEST)]];
const sw = (assets = JSON.stringify(ASSETS, null, 2)) => `// A comment.\nconst VERSION = '${VERSION}';\nconst ASSETS = ${assets};\nconst CACHE = \`planner2-\${VERSION}\`;\nconst other = ['x'];\n`;

test('parseSw reads the release hash and the file list from a stamped sw.js', () => {
  assert.deepEqual(parseSw(sw()), { version: VERSION, assets: ASSETS });
  const byHand = `[\n${ASSETS.map(([p, h]) => `  ['${p}', '${h}'],`).join('\n')}\n]`;
  assert.deepEqual(parseSw(sw(byHand)).assets, ASSETS);
});

test('parseSw refuses anything it cannot check in full', () => {
  assert.throws(() => parseSw('<!doctype html>'), /no VERSION/);
  assert.throws(() => parseSw("const VERSION = '__VERSION__';\nconst ASSETS = [/*__ASSETS__*/];"), /not stamped/);
  assert.throws(() => parseSw(`const VERSION = '${VERSION}';`), /no ASSETS/);
  assert.throws(() => parseSw(sw('[]')), /does not list the page/);
  assert.throws(() => parseSw(sw('["index.html", "css/app.css"]')), /not a \[path, sha256\] pair/);
  assert.throws(() => parseSw(sw(JSON.stringify([...ASSETS, ['js/a.js', 'abc']]))), /not a \[path, sha256\] pair/);
});

test('compareFile reports a hash mismatch, a redirect and a bad status', () => {
  const bytes = Buffer.from(CSS);
  assert.equal(compareFile({ status: 200, bytes }, sha(CSS)), null);
  assert.match(compareFile({ status: 200, bytes }, sha('other')), /^SHA-256 differs/);
  assert.match(compareFile({ status: 307, location: '/', bytes }, sha(CSS)), /^307 to \//);
  assert.match(compareFile({ status: 404, bytes }, sha(CSS)), /^404/);
});

test('hasVersion wants this release in the page meta', () => {
  assert.equal(hasVersion(PAGE, VERSION), true);
  assert.equal(hasVersion(PAGE, 'ffffffffff'), false);
  assert.equal(hasVersion(PAGE.replace(VERSION, ''), VERSION), false);
});

// A fake site that answers the way Cloudflare's docs say it does. `over` replaces single answers.
const SITE = 'https://p.test/';
function site(over = {}) {
  const html = { 'cache-control': 'public, max-age=0, must-revalidate' };
  const answers = {
    'http://p.test/': [301, '', { location: 'https://p.test/' }],
    [`${SITE}index.html`]: [307, '', { location: '/' }],
    [SITE]: [200, PAGE, html],
    [`${SITE}sw.js`]: [200, sw()],
    [`${SITE}css/app.css`]: [200, CSS],
    [`${SITE}manifest.webmanifest`]: [200, MANIFEST],
    ...over,
  };
  return async (url, init) => {
    assert.equal(init.redirect, 'manual');
    const [status, text, headers] = answers[String(url)] ?? [404, ''];
    return new Response(text, { status, headers });
  };
}
const bad = (results) => results.filter((r) => r.level !== 'PASS').map((r) => `${r.level} ${r.name}`);

test('a good site passes every check', async () => {
  const results = await checkSite(SITE, site());
  assert.deepEqual(bad(results), []);
  assert.equal(results.length, 10);
});

test('the app served over http is a warning, not a failure', async () => {
  assert.deepEqual(bad(await checkSite(SITE, site({ 'http://p.test/': [200, PAGE] }))), ['WARN http://p.test/']);
});

test('each thing that can be wrong fails its own check', async () => {
  const cases = [
    [{ 'http://p.test/': [302, '', { location: 'http://other.test/' }] }, ['FAIL http://p.test/']],
    [{ [`${SITE}index.html`]: [200, PAGE] }, ['FAIL /index.html']],
    [{ [SITE]: [200, PAGE, { 'cache-control': 'max-age=600' }] }, ['FAIL /']],
    [{ [SITE]: [200, `${PAGE}<script src="x"></script>`, { 'cache-control': 'must-revalidate' }] }, ['FAIL file ./']],
    [{ [`${SITE}css/app.css`]: [200, 'changed'] }, ['FAIL file css/app.css']],
    [{ [`${SITE}css/app.css`]: [404, ''] }, ['FAIL file css/app.css']],
    [{ [`${SITE}sw.js`]: [302, '', { location: '/x' }] }, ['FAIL sw.js']],
    [{ [`${SITE}sw.js`]: [200, sw().replace(VERSION, 'ffffffffff')] }, ['FAIL page version']],
    [{ [`${SITE}no-such-file-check-live.js`]: [200, PAGE] }, ['FAIL missing file']],
    [{ [`${SITE}manifest.webmanifest`]: [200, '<html>'] }, ['FAIL file manifest.webmanifest', 'FAIL manifest.webmanifest']],
  ];
  for (const [over, expected] of cases) assert.deepEqual(bad(await checkSite(SITE, site(over))), expected);
});

test('a request that fails is reported and the other checks still run', async () => {
  const fake = site();
  const results = await checkSite(SITE, async (url, init) => {
    if (String(url).startsWith('http:')) throw new TypeError('fetch failed', { cause: new Error('refused') });
    return fake(url, init);
  });
  assert.deepEqual(bad(results), ['FAIL http://p.test/']);
  assert.match(results[0].detail, /fetch failed.*refused/);
});
