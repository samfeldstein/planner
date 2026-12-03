# Planner fixes: roadmap Next 4 and the Options band (2026-12-02)

Side session started by the orchestrator. Branch `claude/planner-fixes-2b607d`, commits a84c910 to bd52a1e, plus this report. Not pushed, not released. The `wrap-up` skill ran.

The report is in `plans/session-reports/`, not `docs/`, because the build empties `docs/`.

## Done

1. **Groups get an order on load.** Groups from old imports with no order, or with a shared order, are numbered 1..n in the order shown. This happens at launch and on import, and the numbers are saved. A rename in Options can no longer move a group and close the keyboard.
   - If the launch write fails, memory keeps what's saved. That session keeps the old behaviour, and the next launch tries again.
   - A new group always goes last.
   - Group actions now run one at a time. This also fixes an older race: a rename made just before an Up or Down tap could be saved over with the old name. (`model.js` `numberGroups`, `store.js`)
2. **Day change: focus goes to the neighbour.** When a row is gone after a day change and focus was on one of its actions, focus now goes to that row's neighbour, not the top of the list. This also works on a return, because the row's place is saved with the focus key. (`today-view.js`)
3. **Return across midnight: no scroll.** The clock's day-change render now restores focus without scrolling. On a return it runs before the return's own render. (`today-view.js`)
4. **Options background.** Options' `::backdrop` is now the page colour instead of the 40% black dim.
   - Cause, from WebKit's source (bug 300965, PR 52753), unchecked on the phone: iOS 26 colours the band under the status bar from a modal's backdrop.
   - Side effect: opening Options now hides the list at once.
   - **Top strip To do: not the same cause, so left open.** Research points to WebKit bug 301994 (a system frosted bar, and `env(safe-area-inset-top)` reading 0 in home-screen apps). That's an inference, unchecked. The lead is in the roadmap.

## Tests

- **`npm test`:** 212/212 in five timezones.
- **New checks:**
  - `tests/browser/day-change.html`, a new page that `test:browser` now runs (8 pages)
  - `new-group.html` step 5
  - `store.test.js`
  - `model.test.js`
- **Each fix's tests fail on the code before it.** I checked this by swapping the old file back in.
- **Browser pages:** all 8 pass in the Claude browser pane. swipe.html skips its keyboard checks there.
- **Headless run:** Chrome exits 21 in the sandbox, so I sent `npm --prefix /Users/Samfeld/claude/dev/apps/planner/.claude/worktrees/sleepy-kapitsa-bb04ee run test:browser` to the orchestrator. I haven't seen the result yet.

## Build-loop review rounds

- **Research** (Opus, high, about 3 min): the iOS 26 top edge. It gave the backdrop lead for Options and a different likely cause for the top strip.
- **Plan review** (Opus, high, 4 min): nothing Important. I took its simpler shape for the fallback index (kept in the focus key).
- **Cold review 1** (Opus, high, 3 min): 1 Important, fixed. After a failed launch write, a later partial group write scrambled the order on the next launch. 1 minor noted for Sam: Edit may show the same band.
- **Docs check** (Sonnet, medium): the comments match the code. The stale roadmap lines are now updated.
- **Cold review 2** (Opus, high, delta, 3 min): 1 Important. The round-1 fix raced a rename.
- **Design review** (Opus, high, 2 min), because two rounds in a row found bugs in the same part: drop the extra state, keep the saved records when the launch write fails, and queue group actions. Built.
- **Cold review 3** (Opus, high, delta, 3 min): 1 Important, fixed. After a failed launch write, a new group went to the top.
- **Cold review 4** (Opus, high, delta, 3 min): clean. Its minor finding, a missing test, was added.
- **Backstop code review** (medium): nothing Important. Two pre-existing concurrency gaps went to the roadmap, and 3 nits were accepted.
- **Note sent to the orchestrator:** Important findings stayed at one per round for 3 rounds.

## Needs Sam

- Merge the branch, then release.
- **Phone check after release:** in Options, the band behind the status-bar icons should be the page colour. Also look at Edit for a grey band.

## Tracker

Tracker: no commands run (the tracker can't be read from a worktree). For the orchestrator to run:

```
node /Users/Samfeld/claude/tracker/tasks.mjs next planner "Merge claude/planner-fixes-2b607d, run npm run test:browser headless, release, then phone-check the Options band (and Edit)" --done "branch merged and released; Sam saw the Options band match the list on the phone"
```
