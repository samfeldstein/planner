# Planner bugs: side-session report (2026-12-13)

Wrap-up ran (side-session steps). Branch `claude/amazing-margulis-5e6724`; not merged, not released.
Commits: 63c77c7 (fix and tests), ce7e60f (per-action race tests), 4cfa29c (roadmap), 25e01a2 (comment), plus this report.

## What was done

Both bugs from `plans/roadmap.md` are fixed with one change: every write action in `src/js/data/store.js` now runs through one queue (before, only group actions did), and each reads memory only when its turn comes.
1. `deleteGroup` copied its todos early, so a todo action still saving got saved over. It also failed the other way: a todo action that read the todo before the delete wrote back the deleted group's id. Each todo action (tomorrow, skip, complete, deleteTodo, updateTodo, restoreTodo, addTodo) now has a race test against `deleteGroup` in both orders.
2. `replaceAll` (import) ran outside the queue, so a group or todo action called mid-import put its old record back. There's a test for each.

Each new test failed on the old code for the reason it names. For the per-action tests, I removed the queue from each action in turn and confirmed its subtests fail. Both bugs are marked done in the roadmap, and four new follow-ups from the reviews are listed there.

## Review rounds

- Plan review 1 (Opus, high, 2 min): clean. Took 2 test-setup fixes and logged 2 pre-existing issues as follow-ups.
- Build (me): commit 63c77c7.
- Cold review 1 (Opus, high, 3 min, full diff d93e6fe..63c77c7): no Important findings. Minor: only `tomorrow` was proven to wait its turn. Fixed in ce7e60f with per-action tests (tests only, so no delta round). Two pre-existing issues went to the roadmap.
- Docs check (Sonnet, medium, <1 min): only roadmap line 7 was stale. Fixed in 4cfa29c.
- Wrap-up code review (medium, everything since d93e6fe): 1 comment nit, fixed in 25e01a2. One accepted trade-off: a write that never settles now holds up every later write, not just group writes. Whether WebKit can actually leave an IndexedDB transaction hanging is unchecked; it's noted in the roadmap. Two pre-existing issues were already logged.

Rulings: the restoreTodo-after-import case and replaceAll's half-done reload stay as roadmap follow-ups, because they're outside these two bugs.

## Tests run

- `npm test` unit suite, all 5 time zones: 232 pass, 0 fail (baseline at d93e6fe: 213 pass).
- `npm run test:browser`: **not run.** Chrome exits with code 21 inside the sandbox. The approvals guard refused it twice: first because "sandbox off" wasn't stated, then by mistaking the worktree path `.claude/worktrees` for `~/.claude`. The orchestrator knows. Run it before releasing:

```bash
cd /Users/Samfeld/claude/dev/apps/planner/.claude/worktrees/amazing-margulis-5e6724 && npm run test:browser
```

## Not run here (sandbox)

- Tracker `list` and `check`, and the roadmap lint (3r): the sandbox blocks `/Users/Samfeld/claude/tracker`. Whether the planner roadmap has opted into history is unchecked. Lint command for the orchestrator: `node /Users/Samfeld/claude/tracker/roadmaps.mjs lint planner --root /Users/Samfeld/claude/dev/apps/planner/.claude/worktrees/amazing-margulis-5e6724`
- Instructions lint: ran inside the sandbox with `--root` on this worktree. No findings in my files. It skipped `~/.claude/CLAUDE.md`, `~/claude`, and `~/.claude/projects` (not readable inside the sandbox).

## Tracker

No tracker commands run (per the brief). Next step line:

`node /Users/Samfeld/claude/tracker/tasks.mjs next planner "Merge claude/amazing-margulis-5e6724, run npm run test:browser, then npm run release" --done "Branch merged to main, browser tests all PASS, release pushed"`

(Or `next planner --pause` if Sam wants the release to wait; nothing else is left for Claude on these two bugs.)

## Proposed skill changes

- `build-loop` step 3: when one fix covers many call paths (for example, wrapping several functions), remove it from each path in turn and confirm a test fails for each. Why: cold review 1 found that 6 of 7 wrapped actions could lose the fix with no test failing.

## Usage

The transcript is sandbox-blocked, so these are the subagent totals the app reported: plan review about 85k tokens, cold review 1 about 89k, docs check about 68k. The main thread did the build and the code review inline. The biggest cost was the two Opus reviews, which is expected for the build loop. The one avoidable cost was two round trips with the approvals guard over the browser tests; a fix for its path false-match would save those.
