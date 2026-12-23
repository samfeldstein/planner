// Checks the live site after a deploy: node tools/check-live.mjs [address]
// It fetches what the phone's service worker would fetch and compares every byte with the list in sw.js,
// so a redirect, a file from another release or anything Cloudflare adds to the page shows up here first.
// One line per check; exits 1 if any fails. No dependencies.

import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const LIVE = 'https://planner.samfeldstein.workers.dev/';
// Cloudflare's Browser Integrity Check runs on workers.dev and can refuse a client with no clear User-Agent.
const USER_AGENT = 'planner-check-live/1.0';
const TIMEOUT = 15000;
const MISSING = 'no-such-file-check-live.js';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const isRedirect = (status) => status >= 300 && status < 400;
const isPair = (a) => Array.isArray(a) && a.length === 2 && typeof a[0] === 'string' && /^[0-9a-f]{64}$/.test(a[1]);
const answer = ({ status, location }) => (location ? `${status} to ${location}` : `${status}`);

// The release hash and the [path, sha256] pairs in a stamped sw.js. Throws on anything it can't read in full.
export function parseSw(text) {
  const version = text.match(/^const VERSION = ['"]([^'"]*)['"];/m)?.[1];
  if (version === undefined) throw new Error('no VERSION in sw.js');
  if (!/^[0-9a-f]{10}$/.test(version)) throw new Error(`sw.js is not stamped (VERSION is "${version}")`);
  const list = text.match(/^const ASSETS = (\[[\s\S]*?\]);/m)?.[1];
  if (!list) throw new Error('no ASSETS in sw.js');
  let assets;
  try { assets = JSON.parse(list.replace(/'/g, '"').replace(/,(\s*\])/g, '$1')); } catch { throw new Error("can't read ASSETS in sw.js"); }
  const wrong = assets.find((a) => !isPair(a));
  if (wrong !== undefined) throw new Error(`not a [path, sha256] pair in ASSETS: ${JSON.stringify(wrong)}`);
  if (!assets.some(([path]) => path === './')) throw new Error('ASSETS does not list the page (./)');
  return { version, assets };
}

// What is wrong with a fetched file, or null.
export function compareFile(res, expected) {
  if (res.status !== 200) return `${answer(res)}, expected 200`;
  const got = sha256(res.bytes);
  return got === expected ? null : `SHA-256 differs: served ${got}, sw.js lists ${expected}`;
}

export const hasVersion = (html, version) => html.includes(`<meta name="planner-version" content="${version}"`);

// Runs every check and returns [{ level: 'PASS' | 'WARN' | 'FAIL', name, detail }].
export async function checkSite(address, fetcher = fetch) {
  const base = new URL('/', address);
  const results = [];
  const get = async (url) => {
    const res = await fetcher(url, { redirect: 'manual', headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT) });
    return { status: res.status, location: res.headers.get('location'), cache: res.headers.get('cache-control'), bytes: Buffer.from(await res.arrayBuffer()) };
  };
  // `run` returns [level, detail]; a throw is a failure, and the checks after it still run.
  const check = async (name, run) => {
    try {
      const [level, detail] = await run();
      results.push({ level, name, detail });
    } catch (e) {
      results.push({ level: 'FAIL', name, detail: [e.message, e.cause?.message].filter(Boolean).join(': ') });
    }
  };
  const verdict = (ok, detail) => [ok ? 'PASS' : 'FAIL', detail];

  const http = `http://${base.host}/`;
  await check(http, async () => {
    const res = await get(http);
    if (res.status === 200) return ['WARN', '200: the page is served over http. The app goes to https itself, so nothing breaks'];
    return verdict(isRedirect(res.status) && new URL(res.location ?? '', http).protocol === 'https:', answer(res));
  });

  await check('/index.html', async () => {
    const res = await get(new URL('index.html', base));
    return verdict(isRedirect(res.status) && res.location !== null && new URL(res.location, base).href === base.href, `${answer(res)}, expected a redirect to /`);
  });

  let html = '';
  await check('/', async () => {
    const res = await get(base);
    html = res.bytes.toString('utf8');
    return verdict(res.status === 200 && /must-revalidate/i.test(res.cache ?? ''), `${answer(res)}, Cache-Control: ${res.cache ?? 'none'}`);
  });

  let release = null;
  await check('sw.js', async () => {
    const res = await get(new URL('sw.js', base));
    if (res.status !== 200) return ['FAIL', `${answer(res)}, expected 200. The files it lists were not checked`];
    release = parseSw(res.bytes.toString('utf8'));
    return ['PASS', `200, release ${release.version}, ${release.assets.length} files`];
  });

  if (release) {
    await check('page version', async () => verdict(hasVersion(html, release.version), `the page's planner-version meta should be ${release.version}`));
    for (const [path, expected] of release.assets) {
      await check(`file ${path}`, async () => {
        const problem = compareFile(await get(new URL(path, base)), expected);
        return verdict(!problem, problem ?? '200, same SHA-256');
      });
    }
  }

  await check('missing file', async () => {
    const res = await get(new URL(MISSING, base));
    return verdict(res.status === 404, `/${MISSING} answers ${answer(res)}, expected 404`);
  });

  await check('manifest.webmanifest', async () => {
    const res = await get(new URL('manifest.webmanifest', base));
    if (res.status !== 200) return ['FAIL', `${answer(res)}, expected 200`];
    const { id } = JSON.parse(res.bytes.toString('utf8'));
    return verdict(id === '/', `id is ${JSON.stringify(id)}, expected "/"`);
  });

  return results;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const address = process.argv[2] ?? LIVE;
  if (!/^https?:\/\//.test(address) || !URL.canParse(address)) {
    console.error('Usage: node tools/check-live.mjs [https://address/]');
    process.exit(1);
  }
  const results = await checkSite(address);
  for (const { level, name, detail } of results) console.log(`${level}  ${name}  ${detail}`);
  const failed = results.filter((r) => r.level === 'FAIL').length;
  const warned = results.filter((r) => r.level === 'WARN').length;
  console.log(`${results.length} checks, ${failed} failed, ${warned} warned`);
  process.exitCode = failed ? 1 : 0;
}
