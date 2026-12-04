# Roadmap

What got done, and why, is in git history (`git log`; the 2026-12-02 batch is the merge "Merge planner fix batch"). Released 3db6a25701, 2026-12-03 (top-inset readout, This weekend chip). The app is pushed; the last roadmap commits wait on Sam's push at wrap-up.

## Next (2026-12-02, orchestrator, session 40)

**Claude's next steps, in order:**
1. Top strip (To do, 2026-11-30; tracker next step). Cause found: on Sam's iOS 27.0.1 home-screen app the line reads "Top inset 0px, strip 12px, home screen yes", so the strip covers only 12px of the status-bar area. That matches WebKit bug 301994 (https://bugs.webkit.org/show_bug.cgi?id=301994): from iOS 26.1 the inset reads 0 in home-screen apps, and a frosted system bar shows; reported fixed in 26.2, back on 26.5.2 and 27.x, reopened by WebKit with no fix date (research 2026-12-03, checked on the bug page). Comment 20 there says the frost shows even with black-translucent, so the page may not remove it fully.
   Fix (Sam, 2026-12-03): Options and Edit don't show the problem and needed no measuring. They scroll inside their own full-screen box (a `<dialog>`), with their own padding at the top; the main list scrolls the whole page under a 12px `body::after` strip. Claude's pick: make the main list scroll inside its own full-screen box the same way, and drop the strip. Why that works is a guess (iOS's frosted top edge may follow only the page's own scrolling; unchecked), but Options on Sam's phone shows it does. Watch for: tap-the-status-bar-to-scroll-to-top may stop working on the main list; the Upcoming-at-the-bottom layout; the keyboard handling. Measuring and black-translucent are dropped. Then remove the temporary line.
2. Release, then Sam tries the "This weekend" chip (released 3db6a25701): it sets the coming Saturday; on Saturday or Sunday it means today. The chips now wrap to two rows on a phone.

**Waiting on Sam:** nothing. He read the Options line 2026-12-03 on iOS 27.0.1: "Top inset 0px, strip 12px, home screen yes".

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

- [ ] The top strip's upper edge is still see-through: content scrolled up shows through it blurred, with a bar across it. Make the whole strip solid, and the same on every screen (Sam, Apple Note, 2026-11-30). See Next 1.
