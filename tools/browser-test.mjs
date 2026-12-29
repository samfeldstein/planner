// Runs a page in tests/browser/ in headless Chrome and exits 0 on PASS. No dependencies.
// The page POSTs its result to /__result. Run `npm run build` first, then: node tools/browser-test.mjs [page.html]
// Set CHROME to a browser binary if Chrome isn't at the macOS default.
//
// What it serves, all from one origin:
//   /             a release, the way Cloudflare's docs say it serves dist/: no caching without a check, /index.html
//                 redirected to /, and a 404 for anything that isn't in the release
//   /tests/ /src/ the repo's own folders
// A page can switch what / answers:
//   POST /__serve?build=<name>  which release (below); answers { build, version }
//   POST /__serve?down=1        503 for everything but these controls, until down=0
//   POST /__serve?slow=<ms>     a worker's install gets each file that much later, so it takes that long, until slow=0
//   POST /__serve?font=<ms>     a page's own request for a font gets it that much later, until font=0; font=missing
//                               answers 404
// The releases: `real` is dist/. The others are changed copies of it, stamped again:
//   B    one byte added to css/app.css
//   X    the island's script throws at once
//   bad  one byte added to css/app.css, and sw.js lists a wrong SHA-256 for that file, so its worker can't install
//   S    the real files with a worker that skips its wait (RELEASE.md's way out for a phone that never updates), so
//        it starts under an open app
// Each page gets a fresh Chrome profile. A page also fails if Chrome's console reports a Content Security Policy block.

import { createServer } from 'node:http';
import { appendFile, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cspLines } from './csp-log.mjs';
import { SW_TEMPLATE, stamp } from './stamp.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const page = process.argv[2] ?? 'checkoff.html';
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const FOLDERS = [['/tests/', join(root, 'tests')], ['/src/', join(root, 'src')]];

const temp = await mkdtemp(join(tmpdir(), 'planner-browser-'));
const profile = join(temp, 'profile');

// The releases, by name: { dir, version }.
async function prepareBuilds() {
  const swTemplate = await readFile(SW_TEMPLATE, 'utf8');
  const html = await readFile(join(dist, 'index.html'), 'utf8').catch(() => { throw new Error('no dist/: run npm run build first'); });
  const version = html.match(/<meta name="planner-version" content="([^"]+)"/)?.[1];
  const island = html.match(/component-url="\/([^"]+)"/)?.[1];
  if (!version || !island) throw new Error('dist/index.html has no release hash or no island: run npm run build again');
  const copy = async (name, change, template = swTemplate) => {
    const dir = join(temp, name);
    await cp(dist, dir, { recursive: true });
    await change(dir);
    return { dir, version: stamp(dir, { swTemplate: template }).version };
  };
  const INSTALL = "self.addEventListener('install', (event) => { ";
  if (!swTemplate.includes(INSTALL)) throw new Error('test build S: sw.js has no install handler to change');
  const newCss = (dir) => appendFile(join(dir, 'css/app.css'), '\n');
  const builds = {
    real: { dir: dist, version },
    B: await copy('B', newCss),
    X: await copy('X', async (dir) => {
      const script = join(dir, island);
      await writeFile(script, `throw new Error('test build X');\n${await readFile(script, 'utf8')}`);
    }),
    bad: await copy('bad', newCss),
    S: await copy('S', async () => {}, swTemplate.replace(INSTALL, `${INSTALL}self.skipWaiting(); `)),
  };
  const sw = join(builds.bad.dir, 'sw.js');
  const listed = await readFile(sw, 'utf8');
  const wrong = listed.replace(/(\["css\/app\.css",")[0-9a-f]{64}/, `$1${'0'.repeat(64)}`);
  if (wrong === listed) throw new Error('test build bad: css/app.css is not listed in sw.js');
  await writeFile(sw, wrong);
  return builds;
}

let finish;
const result = new Promise((r) => { finish = r; });
let builds;
let serving = 'real';
let down = false;
let slow = 0;
let lateFont = 0;
let missingFont = false;

// Answers a control request, or returns false.
async function control(req, res, url) {
  if (req.method !== 'POST') return false;
  if (url.pathname === '/__result') {
    let body = '';
    for await (const chunk of req) body += chunk;
    res.end('ok');
    finish(body);
    return true;
  }
  if (url.pathname !== '/__serve') return false;
  const build = url.searchParams.get('build');
  const wantDown = url.searchParams.get('down');
  if (build !== null && !Object.hasOwn(builds, build)) { res.writeHead(400).end(`no build ${build}`); return true; }
  if (build !== null) serving = build;
  if (wantDown !== null) down = wantDown === '1';
  if (url.searchParams.has('slow')) slow = Number(url.searchParams.get('slow')) || 0;
  if (url.searchParams.has('font')) {
    missingFont = url.searchParams.get('font') === 'missing';
    lateFont = Number(url.searchParams.get('font')) || 0;
  }
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ build: serving, version: builds[serving].version, down }));
  return true;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (await control(req, res, url)) return;
  if (down) { res.writeHead(503).end(); return; }
  if (slow && url.searchParams.has('v')) await new Promise((r) => { setTimeout(r, slow); }); // sw.js asks as ?v=<release>
  if (url.pathname.endsWith('.woff2') && !url.searchParams.has('v')) {
    if (missingFont) { res.writeHead(404).end(); return; }
    if (lateFont) await new Promise((r) => { setTimeout(r, lateFont); });
  }

  const [prefix, folder] = FOLDERS.find(([p]) => url.pathname.startsWith(p)) ?? ['/', builds[serving].dir];
  if (prefix === '/' && url.pathname === '/index.html') { res.writeHead(307, { location: `/${url.search}` }).end(); return; }
  const path = decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html';
  const file = normalize(join(folder, path));
  if (!file.startsWith(folder + sep)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'public, max-age=0, must-revalidate' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});

// HOME points at the temp profile so Chrome's crash reporter and caches stay out of the real one.
// CI runners are often root in a container, where Chrome needs --no-sandbox.
// Pages' console messages go to stderr, which is where a Content Security Policy block shows.
const flags = ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-crash-reporter', '--use-mock-keychain', '--password-store=basic', '--enable-logging=stderr'];
if (process.env.CI) flags.push('--no-sandbox', '--disable-dev-shm-usage');
let proc = null;
let log = '';

const timeout = setTimeout(() => finish('FAIL\ntimed out after 30 s with no result'), 30000);
let cleaned = false;
async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  clearTimeout(timeout);
  proc?.kill('SIGKILL');
  server.close();
  server.closeAllConnections();
  await rm(temp, { recursive: true, force: true }).catch(() => {});
}
process.on('SIGINT', () => cleanup().then(() => process.exit(130)));

let out;
try {
  builds = await prepareBuilds();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  proc = spawn(chrome, [
    ...flags, `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/tests/browser/${page}`,
  ], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, HOME: profile } });
  proc.stderr.setEncoding('utf8').on('data', (text) => { log += text; });
  proc.on('error', (err) => finish(`FAIL\ncould not start Chrome (${chrome}): ${err.message}`));
  proc.on('exit', (code, signal) => finish(`FAIL\nChrome exited before the page reported (code ${code}, signal ${signal})`));
  out = await result;
  await new Promise((r) => setTimeout(r, 200)); // the log can trail the result
} catch (err) {
  out = `FAIL\n${err.message}`;
} finally {
  await cleanup();
}

const blocked = cspLines(log);
if (blocked.length) out = `${out.startsWith('PASS') ? 'FAIL' : out}\nthe Content Security Policy blocked something:\n${blocked.join('\n')}`;
console.log(`${page}: ${out}`);
process.exit(out.startsWith('PASS') ? 0 : 1);
