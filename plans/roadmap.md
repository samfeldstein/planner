# Roadmap

What got done, and why, is in git history (`git log`; the 2026-12-02 batch is the merge "Merge planner fix batch"). Released fa9472f76f, 2026-12-03 (scroll-box top strip fix; 3db6a25701 before it had the This weekend chip). The app is pushed; roadmap commits after it wait on Sam's push.

## Next (2026-12-03, orchestrator)

Nothing queued; the planner is paused in the tracker. If Sam picks it up again, the next batch (one session) is the small follow-ups below (`deleteGroup` copying its todos early, `replaceAll` outside the group queue), each with a test. Pushed 2026-12-03, session 46. The 2026-12-03 work is done: the top strip (WebKit bug 301994 makes the top inset read 0 on Sam's iOS 27.0.1, so the main list now scrolls inside its own opaque box like the dialogs; Sam checked it on the phone 2026-12-03, all good) and the "This weekend" chip (coming Saturday; today on a weekend). Known loss: tapping the status bar may no longer scroll the list to the top.

**Waiting on Sam:** nothing. He reports problems as he uses the app.

**Follow-ups, small (pre-existing, from the 2026-12-02 reviews; not reachable in the UI as far as checked):** `deleteGroup` copies its todos before its commit, so a todo action on one of them landing just before is saved over; `replaceAll` (import) isn't in the group queue, so a group action still saving when an import lands puts its old group back. Old plan `plans/mobile-ux.md` says the sheet lists groups A to Z; it's the saved order. An older release would reject a backup holding a group named "Other" (matters only on a rollback). With Upcoming off, a todo saved for later gives no sign it was saved (by design; Sam may want one). With Weekly or Weekdays repeat ticked, a due chip (This weekend included) snaps to the ticked weekday, not the chip's date.

**New-group flow:** option A is enough for now (Sam, 2026-12-02). Left open, if it comes back: getting to "New group…" means scrolling the wheel past every group; groups can only be made while saving a todo, not from Options; the new group shows nowhere until Save. Options B (type-to-search) and C (chips plus an Options add) remain.

**Left on purpose:**
- After a failed launch write, a rename in Options still jumps for that session (memory must match the database).
- Ctrl+click on an open row's action on Windows or Linux closes the row (not worth a platform check).
- The Options keyboard reveal has no test (phone only).
- A cancelled long-press on the strip may send a click on Android Chrome (unchecked; iOS is the target).
- On an open row, a tap on its action strip (about two thirds of the row) runs that action.
- Swipe distance (Sam's call): a row stays open only when dragged past half its strip (about 120px with three actions, 80px with two). Lower it if it feels stiff.
- iOS adds "from Planner" to every web app notification; the count is the title, with no body (Sam's pick, 2026-11-28).

**VoiceOver checks can't come from Sam** (he doesn't use VoiceOver): actions off-screen until swiped, focus sliding the row open, where focus lands after Edit and Save, whether the header's "Options" is mixed up with the row actions.

## Running sessions

None.

**Dev server:** the `planner-dev` entry in the orchestrator's `.claude/launch.json` (port 8766, live reload).

**Running the push Worker:** logs in the Cloudflare dashboard (Workers Logs, 3 days). The test token is in the gitignored `push/.test-token`; a test push is the curl in `push/README.md`. If Options shows "No morning notification came today", read the logs first.

**Limits hit:**
- Headless Chrome can't start in the sandbox (exit 21). The orchestrator runs `npm run test:browser` with the sandbox off (8/8 pass, 2026-12-02). Side sessions run the pages in the Claude browser pane, served by a python `http.server` entry in the worktree's gitignored `.claude/launch.json`; swipe.html skips its keyboard checks there, so trust headless for those.
- `npm run release` pushes, so it runs with the sandbox off.
- The tracker isn't readable from a worktree session. `.claude/launch.json` is gitignored; its `planner-built` entry points at an old scratchpad.

## To do

