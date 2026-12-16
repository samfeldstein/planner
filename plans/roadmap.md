# Roadmap

What got done, and why, is in git history (`git log`; the 2026-12-02 batch is the merge "Merge planner fix batch"). Released fa9472f76f, 2026-12-03 (scroll-box top strip fix; 3db6a25701 before it had the This weekend chip). The app is pushed; roadmap commits after it wait on Sam's push.

## Next (2026-12-03, orchestrator)

Nothing queued; the planner is paused in the tracker. 2026-12-13 (side session, branch `claude/amazing-margulis-5e6724`, not merged or released): the two store races are fixed. Every store write now runs through one queue (`src/js/data/store.js`), so `deleteGroup` no longer copies its todos early and an import no longer races other writes; each todo action has race tests in both orders. Unit tests (232, 5 time zones) and all 8 browser pages pass. Next: merge the branch, then `npm run release`. Earlier: pushed 2026-12-03, session 46. The 2026-12-03 work is done: the top strip (WebKit bug 301994 makes the top inset read 0 on Sam's iOS 27.0.1, so the main list now scrolls inside its own opaque box like the dialogs; Sam checked it on the phone 2026-12-03, all good) and the "This weekend" chip (coming Saturday; today on a weekend). Known loss: tapping the status bar may no longer scroll the list to the top.

**Waiting on Sam:** nothing. He reports problems as he uses the app.

**Follow-ups, small (pre-existing, from the 2026-12-02 reviews; not reachable in the UI as far as checked):** ~~`deleteGroup` copying its todos early; `replaceAll` outside the group queue~~ (done 2026-12-13: one write queue for every store action). New from the 2026-12-13 reviews: `restoreTodo` writes the record it's given, so after an import a struck row still in the finished list can bring back a todo the backup didn't have (clear `finished` on import, or check the todo still exists); `replaceAll` writes, then reloads, so a failed reload leaves memory on the old data (build memory from what it wrote); the new-todo sheet adds a group, then the todo, so a group deleted between them leaves the todo ungrouped with no message. Checked in `src/js/data/db.js`: one write can't hold up the queue (each transaction settles on complete, error, or abort; a blocked open happens only on a version upgrade at launch, before any write is queued, and the retry reopen asks for the same version); not tried on the iPhone (unchecked). Old plan `plans/mobile-ux.md` says the sheet lists groups A to Z; it's the saved order. An older release would reject a backup holding a group named "Other" (matters only on a rollback). With Upcoming off, a todo saved for later gives no sign it was saved (by design; Sam may want one). With Weekly or Weekdays repeat ticked, a due chip (This weekend included) snaps to the ticked weekday, not the chip's date.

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


- **New-todo sheet, keyboard check mark** (Sam, 2026-12-16; don't build yet): when adding a todo, Sam types the name and taps the keyboard's check mark (return). Today that saves the todo and goes back to the main list. He wants it to only dismiss the keyboard and stay on the sheet, so he can set the other options (group, due, repeat) without the keyboard in the way; Save stays the way to add it.
- **Status bar strip dark in light mode** (Sam, 2026-12-16, screenshot from his iPhone; don't build yet): in light mode the strip behind the clock, Wi-Fi and battery shows near-black (looks like the dark theme-color `#14171d`), not the app's light background (`#fbfcfe`). It should match the app background. Leads: the two media-query `theme-color` metas and `apple-mobile-web-app-status-bar-style` in `src/index.html`, and the 2026-12-03 opaque scroll-box change for WebKit bug 301994 (`src/css/app.css`).
