// Turns a built folder into a release: writes the release hash into the page, and sw.js from its template with the hash
// and the SHA-256 of every file a phone caches. Astro runs it at the end of `astro build`; the browser test runner runs
// it on changed copies of dist/ to make more releases. No dependencies.

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SW_TEMPLATE = fileURLToPath(new URL('../public/sw.js', import.meta.url));

// Everything a release may hold, and no dotfile. Cloudflare serves the folder as it is, except its own config files
// (_headers and the like), which it doesn't serve at all: one of those in sw.js's list would fail every phone's install.
export const ALLOWED = /^(?:index\.html|manifest\.webmanifest|sw\.js|(?:css\/[^/]+\.css|fonts\/[^/]+\.woff2|icons\/[^/]+\.png|assets\/[^/]+\.(?:js|css))(?<!\/\.[^/]*))$/;

// What the Finder leaves in any folder it has shown, public/ included. Deleted from the release, not published.
const JUNK = /(?:^|\/)\.DS_Store$/;

const META = /(<meta name="planner-version" content=")[^"]*(")/;

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// Every file under dir as a /-separated path, dotfiles too: Cloudflare would publish those like any other file.
export function walk(dir, prefix = '') {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = `${prefix}${entry.name}`;
    return entry.isDirectory() ? walk(dir, `${path}/`) : [path];
  }).sort();
}

// swTemplate is the text of public/sw.js. Everything is checked before anything is written.
export function stamp(dir, { swTemplate }) {
  const found = walk(dir);
  const junk = found.filter((f) => JUNK.test(f));
  const files = found.filter((f) => !JUNK.test(f));
  const bad = files.filter((f) => !ALLOWED.test(f));
  if (bad.length) throw new Error(`Not allowed in a release: ${bad.join(', ')}`);
  if (!swTemplate.includes("'__VERSION__'") || !swTemplate.includes('[/*__ASSETS__*/]')) throw new Error('sw.js is missing its placeholders');
  const page = readFileSync(join(dir, 'index.html'), 'utf8');
  if (!META.test(page)) throw new Error('index.html has no planner-version meta tag');
  const withVersion = (v) => page.replace(META, (_, before, after) => `${before}${v}${after}`);

  // The page and sw.js count as if unstamped, so stamping a folder again gives the same hash. sw.js counts so that a
  // release that changes only the worker still shows a new version in Options and fills a cache of its own.
  const cached = files.filter((f) => f !== 'sw.js');
  const hash = createHash('sha256').update('sw.js\0').update(swTemplate).update('\0');
  for (const f of cached) {
    hash.update(`${f}\0`).update(f === 'index.html' ? withVersion('') : readFileSync(join(dir, f))).update('\0');
  }
  const version = hash.digest('hex').slice(0, 10);

  const stamped = withVersion(version);
  const assets = cached.map((f) => (f === 'index.html' ? ['./', sha256(stamped)] : [f, sha256(readFileSync(join(dir, f)))]));
  const list = `[\n${assets.map((a) => `  ${JSON.stringify(a)}`).join(',\n')}\n]`;
  for (const f of junk) rmSync(join(dir, f));
  writeFileSync(join(dir, 'index.html'), stamped);
  writeFileSync(join(dir, 'sw.js'), swTemplate.replace("'__VERSION__'", `'${version}'`).replace('[/*__ASSETS__*/]', () => list));
  return { version, assets };
}

export default function stampRelease() {
  return {
    name: 'stamp-release',
    hooks: {
      'astro:build:done': ({ dir, logger }) => {
        const { version, assets } = stamp(fileURLToPath(dir), { swTemplate: readFileSync(SW_TEMPLATE, 'utf8') });
        logger.info(`release ${version}: sw.js caches ${assets.length} files`);
      },
    },
  };
}
