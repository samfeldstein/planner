# Planner: hide Upcoming (side session, 2026-11-28)

Branch `claude/sleepy-kapitsa-bb04ee`. Commits 372fd65 (the switch), 9ff7bfc (roadmap, test fix), plus this report. Not released, not pushed.

## Done

- Options has a new **List** block between Groups and Badge. It holds a **Show Upcoming** checkbox (the existing chip style), on by default and remembered on the device (localStorage `planner:showUpcoming`, not the backup, so no DB or backup change).
- With it off, the Upcoming section isn't drawn at all. Todos due later can't be seen or edited until their day. The switch redraws the list right away. When it's turned back on, Upcoming comes back open or closed as before.
- Focus fallbacks that went to the Upcoming summary now go on to + when it's hidden.
- New browser test `tests/browser/upcoming.html` (added to `npm run test:browser`). The other browser tests clear the new key.
- `design.md` (Upcoming and Options order) and `plans/roadmap.md` (Next item 3 done, item 4 phone checks, follow-ups, limits) updated.

## Decisions (mine, per the brief)

- **Wording:** heading "List", checkbox "Show Upcoming" (checked means shown).
- **Default:** on, so nothing changes until Sam turns it off.
- **Reading of Sam's note:** a switch, as the brief and the roadmap suggest. The plan reviewer said "hide it in the menu" could instead mean moving Upcoming into the Options screen, where it would stay reachable. If that's what Sam meant, it's a new task.

## Build-loop rounds

- Plan review (Opus, high, 2 min): 1 Important (switch vs. moving Upcoming into Options; kept the switch, per the brief and commit 4cbde38), 6 nits. All nits were taken: comments, a null guard, the setting kept in memory, inline (not a core helper), tests clear the key, and a test of the remembered open state.
- Build (me): 372fd65.
- Cold review 1 (Opus, high, 2 min, full diff f9bba72..372fd65): clean, nits only. Fixed: new-todo.html clears the Upcoming keys. Noted as follow-ups: focus may be lost on return with Upcoming off (keyboard or VoiceOver only), and that leave path is untested.
- Wrap-up code review (medium, f9bba72..HEAD): 3 nits, the same two plus no feedback when a later todo is saved with Upcoming off. All recorded in the roadmap, none fixed.

## Checks

- `npm test`: 195/195 in five timezones.
- Browser tests: headless Chrome can't start in the sandbox (code 21). In the Claude browser pane, all seven pages PASS: upcoming, rows, checkoff, new-todo, new-group, badge, and swipe (swipe skipped its keyboard checks; the pane page had no focus). new-todo.html failed once in the pane before its key fix, then passed. That was probably leftover state from earlier pages (unchecked).
- Options screen checked in the pane at phone width: List block in place, box checked.
- Still owed: headless `npm run test:browser` (command below).

## For the orchestrator

Headless browser tests, run outside the sandbox:

```bash
npm --prefix /Users/Samfeld/claude/dev/apps/planner/.claude/worktrees/sleepy-kapitsa-bb04ee run test:browser
```

Sam's phone checks after release: in Options, List, turn off Show Upcoming. Upcoming leaves the list and stays gone after closing and reopening the app. Turn it back on: Upcoming returns, open or closed as before.

Tracker: no changes from this session (`tasks.mjs list` failed with MODULE_NOT_FOUND from the worktree sandbox, as the roadmap notes). The next-step line:

```bash
node /Users/Samfeld/claude/tracker/tasks.mjs next planner "Sam's phone checks after the next release (Show Upcoming switch, 7 a.m. notification)" --done "Sam confirms Show Upcoming off and on works on the phone, and the morning notification reads as planned"
```
