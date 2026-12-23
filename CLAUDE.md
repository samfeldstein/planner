# Planner

- **Open items are GitHub issues:** https://github.com/samfeldstein/planner/issues. Don't start a roadmap or TODO file. Settled choices and accepted limits are in closed issues (#9 and #10 hold the ones from the old `plans/roadmap.md`), so search those before asking about or "fixing" one.
- **Layout and commands** are in `README.md`, releases in `RELEASE.md`, the push Worker in `push/README.md`, the look in `design.md`. `docs/` is the frozen old app, which GitHub Pages still serves: never edit or rebuild it, and keep reports out of it (they go in `plans/session-reports/`).
- **What got done, and why,** is in git history.

## Running things

- **Dev server:** `npm install` once, then `npm run dev` (port 8766, live reload). On the Mac it's also the `planner-dev` entry in the orchestrator's `.claude/launch.json`, which is gitignored.
- **Browser tests:** `npm run test:browser` builds the app, then needs Chrome. One page: `npm run build`, then `node tools/browser-test.mjs <page>.html`. Where it isn't at the macOS default path, set `CHROME` to the browser binary; as root in a container, also set `CI=1`.
- **Mac sandbox:** headless Chrome can't start in it (exit 21), so the orchestrator runs the browser tests with the sandbox off. The pages only work behind the runner's own server (`tools/browser-test.mjs`), which serves `dist/` the way Cloudflare does, so a plain python `http.server` in the Claude browser pane no longer runs them. `swipe.html` skips its keyboard checks outside headless Chrome, so trust headless for those.
- **Releases:** a merge to `main` deploys (Cloudflare Workers Builds). There is no release command. Afterwards run `node tools/check-live.mjs`.
- **The tracker** can't be read from a worktree session on the Mac.
