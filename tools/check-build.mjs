// Checks a built dist/ before it can be deployed (`npm run test:build` builds it first). Prints each problem and exits 1
// if there are any. No dependencies.
// Run: node tools/check-build.mjs [folder]

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { PUSH_URL } from '../src/js/features/badge.js';
import { ALLOWED, walk } from './stamp.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = resolve(process.argv[2] ?? join(root, 'dist'));

// Cloudflare reads these and doesn't serve them, so they'd break the worker's install. The allowlist already rejects
// each of them; this names the reason.
const CLOUDFLARE_FILES = /^(?:_headers|_redirects|_routes\.json|_worker\.js|\.assetsignore|wrangler\.(?:jsonc?|toml))$/;

// The only addresses built code may mention. The last three are never fetched: the SVG and MathML namespaces, links in
// Svelte's error messages, and a base for relative addresses outside a browser (badge.js).
const HOSTS = [new URL(PUSH_URL).origin, 'http://www.w3.org', 'https://svelte.dev', 'https://planner.invalid'];

const problems = [];
const check = (ok, problem) => { if (!ok) problems.push(problem); };
const read = (path) => readFileSync(join(dist, path), 'utf8');
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const files = walk(dist);
for (const f of files) check(ALLOWED.test(f), `not allowed in a release: ${f}`);
for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) check(files.includes(f), `missing: ${f}`);
for (const f of readdirSync(dist)) check(!CLOUDFLARE_FILES.test(f), `Cloudflare config in dist/: ${f}`);

// The stamp: one release hash in the page and sw.js, and sw.js's list and the folder agree both ways.
const html = read('index.html');
const sw = read('sw.js');
const version = html.match(/<meta name="planner-version" content="([^"]*)"/)?.[1];
check(/^[0-9a-f]{10}$/.test(version ?? ''), `the page has no release hash: ${version}`);
check(sw.includes(`const VERSION = '${version}';`), "sw.js's VERSION is not the page's release hash");
for (const f of files.filter((p) => /\.(?:html|js|css|webmanifest)$/.test(p))) check(!/__(?:VERSION|ASSETS)__/.test(read(f)), `placeholder left in ${f}`);
let assets = [];
try { assets = JSON.parse(sw.match(/^const ASSETS = (\[[\s\S]*?\]);/m)[1]); } catch { problems.push("can't read ASSETS in sw.js"); }
const listed = new Map(assets.map(([path, hash]) => [path === './' ? 'index.html' : path, hash]));
for (const [f, hash] of listed) {
  if (!files.includes(f)) problems.push(`sw.js lists a file that isn't there: ${f}`);
  else check(sha256(readFileSync(join(dist, f))) === hash, `sw.js has the wrong SHA-256 for ${f}`);
}
check(!listed.has('sw.js'), 'sw.js lists itself');
for (const f of files) check(f === 'sw.js' || listed.has(f), `not in sw.js's list: ${f}`);

// The Content Security Policy.
const csp = html.match(/<meta http-equiv="content-security-policy" content="([^"]*)"/i)?.[1] ?? '';
const directives = new Map(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...sources]) => [name, sources]));
check(csp, 'the page has no Content Security Policy');
// A workers.dev address is public: keep the app out of search results.
check(/<meta name="robots" content="noindex">/.test(html), 'the page has no <meta name="robots" content="noindex">');
check(!csp.includes("'unsafe-inline'"), "the Content Security Policy has 'unsafe-inline'");
for (const name of ['default-src', 'script-src', 'style-src']) check(directives.get(name)?.includes("'self'"), `the Content Security Policy has no ${name} 'self'`);
check(directives.get('connect-src')?.includes(new URL(PUSH_URL).origin), `the Content Security Policy's connect-src does not name ${new URL(PUSH_URL).origin}`);

// Nothing from a third party.
for (const f of files.filter((p) => /\.(?:html|js)$/.test(p))) {
  for (const [host] of read(f).matchAll(/https?:\/\/[\w.:[\]-]+/g)) check(HOSTS.includes(host), `${f} mentions ${host}`);
}

// What gets deployed. Comments in wrangler.jsonc stay on their own lines, so this can read it.
try {
  const config = JSON.parse(readFileSync(join(root, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  check(resolve(root, config.assets?.directory ?? '') === join(root, 'dist'), `wrangler.jsonc serves ${config.assets?.directory}, not ./dist`);
  check(!config.main, 'wrangler.jsonc has a script');
  check(config.assets?.not_found_handling === undefined, 'wrangler.jsonc sets not_found_handling: a missing file must be a 404');
  // One address only: a second one (a route, a version preview) would be a second origin with its own empty storage.
  check(config.workers_dev === true, 'wrangler.jsonc must set workers_dev: true (the app lives on its workers.dev address)');
  check(config.preview_urls === false, 'wrangler.jsonc must set preview_urls: false (it defaults to on with workers_dev)');
  check(config.routes === undefined && config.route === undefined, 'wrangler.jsonc has a route: a second address is a second, empty app');
} catch (err) {
  problems.push(`can't read wrangler.jsonc: ${err.message}`);
}

// Page weight: the page plus the CSS and JS it loads, gzipped (not fonts, icons or the service worker). The budget is
// about a third above the size measured when it was set (48.5 KB, 2026-12-23), so a heavy new dependency fails here.
const BUDGET_KB = 65;
const weight = files.filter((f) => f !== 'sw.js' && /\.(?:html|js|css)$/.test(f)).reduce((sum, f) => sum + gzipSync(readFileSync(join(dist, f))).length, 0);
check(weight <= BUDGET_KB * 1024, `the page weighs ${(weight / 1024).toFixed(1)} KB gzipped, over the ${BUDGET_KB} KB budget`);

if (problems.length) {
  console.error(`build check: ${problems.length} problem${problems.length === 1 ? '' : 's'}\n${problems.map((p) => `- ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`build check passed: release ${version}, ${files.length} files, ${(weight / 1024).toFixed(1)} KB gzipped`);
