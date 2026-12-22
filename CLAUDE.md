# Planner

- **Open items are GitHub issues:** https://github.com/samfeldstein/planner/issues. Don't start a roadmap or TODO file. Settled choices and accepted limits are in closed issues (#9 and #10 hold the ones from the old `plans/roadmap.md`), so search those before asking about or "fixing" one.
- **Layout and commands** are in `README.md`, releases in `RELEASE.md`, the push Worker in `push/README.md`, the look in `design.md`. `docs/` is built: never edit it by hand, and keep reports out of it (they go in `plans/session-reports/`).
- **What got done, and why,** is in git history.

## Running things

- **Dev server:** `npm run dev` (port 8766, live reload). On the Mac it's also the `planner-dev` entry in the orchestrator's `.claude/launch.json`, which is gitignored.
- **Browser tests:** `npm run test:browser` needs Chrome. Where it isn't at the macOS default path, set `CHROME` to the browser binary; as root in a container, also set `CI=1`.
- **Mac sandbox:** headless Chrome can't start in it (exit 21), so the orchestrator runs the browser tests with the sandbox off. Side sessions run the pages in the Claude browser pane, served by a python `http.server` entry in the worktree's `.claude/launch.json`. `swipe.html` skips its keyboard checks there, so trust headless for those.
- **Releases push,** so on the Mac `npm run release` runs with the sandbox off.
- **The tracker** can't be read from a worktree session on the Mac.
