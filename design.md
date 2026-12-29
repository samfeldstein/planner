# Design: "Planner"

A printed day-planner page. Ink on ruled paper, handwritten type, flat and square.

## Style words

Ruled, flat, square corners, no shadows (except the round + button), airy, restrained motion.

## Type

- **Kalam** (self-hosted, `public/fonts/`): date numeral, weekday, group labels, task titles, buttons.
- **Kalam everywhere**: no system sans.
- Fallback for Kalam: Bradley Hand, cursive.

## Color

| Token | Light | Dark |
|---|---|---|
| `--bg` | #fbfcfe (cool white) | #14171d |
| `--ink` | #1b2433 | #e6e9ef |
| `--ink-2` | #667085 | #98a1b2 |
| `--hairline` (ruled line) | #dce5f1 | #252c38 |
| `--margin` (margin rule) | #efc2c2 | #5a3436 |
| `--accent` (priority square, links) | #2a4f9e | #8fb0f0 |
| `--overdue` (red pen) | #b4382f | #ef8a80 |

## Components

- **Page:** a fixed 1px margin rule at 28px; text starts at 36px.
- **Opening:** the plain page colour, light or dark, with no margin rule, until the list and its font are both ready (up to 3 seconds for the font); then everything at once (Sam, 2026-12-29, issue 35). A message that the app can't start or save doesn't wait for the font.
- **Rows:** full-bleed, no lines between them, no card borders.
- **Row options:** swipe a todo right and its actions (Tomorrow, Skip for repeating todos, and Edit: Kalam on `--hairline`, 80px each plus the left safe area) slide in from the left edge inside the row, as the task slides right; nothing above or below moves (Sam, 2026-11-25, replacing the Options button and the menu below the row). Picking one closes the row. One row open at a time; any other tap only closes it. Right-click, or keyboard focus on an action, opens it too; a second right-click closes it, and so does the menu key with focus on one of its actions (focus goes to the todo). A pressed action is a step stronger than the strip (12% ink mixed in: darker in light mode, lighter in dark). An overdue repeating todo shows its repeat after the due date ("Due Nov 20 · Every day"). No visible arrow on rows (removed 2026-11-24).
- **List:** todos due today (and overdue) are one list, with no time-of-day sections (dropped 2026-11-21). Space, not a line, separates the list and Upcoming. Each todo still stores a part of the day, set when it's added, but it isn't shown or used.
- **Priority:** top-priority todos come first in the list; each keeps a filled accent square on the margin rule; an open action strip covers it, and a tap on it reaches the todo.
- **Checked off:** a todo stays in the list struck through, and tapping it again undoes it, until the app is left (hidden, or closed) or relaunched; then it leaves the list. There's no Completed list (removed 2026-11-25: the time until leaving is enough to undo an accidental check-off). The header's done of total still counts every todo checked off today (Sam's pick, 2026-11-25), until a backup is imported: the count then starts again. A struck overdue todo keeps its "Due …" line, in grey, so the row keeps its height.
- **Upcoming:** a collapsed disclosure below the list, its summary a 1.5rem heading with the count and a small arrow. Later todos by day, each day labelled like a group (Tomorrow, then short dates); a repeating todo shows only its next due date. Tapping one opens the edit sheet. Open or closed is remembered on the device. Options, List, Show Upcoming (on by default, remembered on the device) can leave it out of the screen altogether (Sam, 2026-11-26); later todos then can't be seen until their day. When the list is short, Upcoming sits at the bottom of the screen, just clear of the + button; opening Upcoming moves it up as its days fill the space.
- **Groups:** in the user's own order (arrows in Options), after the priority todos, with ungrouped todos last.
- **Done:** 1.5px strike-through.
- **Group label:** Kalam, 1.05rem, letter-spaced, no underline, a step below the Upcoming heading. Upcoming's day labels match.
- **Add / Options:** a round accent + button bottom right opens the sheet for a new todo (there's no inline add field, removed 2026-11-24); an ink three-dot button top-right of the header opens Options, a full-screen sheet like Edit, whose title is 2rem, in the order Groups, List (Show Upcoming), Badge, Backup, App.
- **Notice line:** a ruled bar across the bottom of the screen, level with the + button and as tall as the space the list keeps clear for it; empty and unseen the rest of the time. After a delete: "Deleted Buy milk." with an Undo (the accent text button) for 8 seconds; the todo is deleted at once and Undo puts it back (Sam, 2026-12-23, issue 12, over a confirm box). With Upcoming off, a todo saved for a later day: "Saved for tomorrow.", "Saved for Friday." or "Saved for Tue, Jan 5." for 5 seconds (Sam, 2026-12-22, issue 7). One notice at a time, the newest. It goes when the app is left or a backup is imported, and stays while Undo has keyboard focus. Swiping Tomorrow or Skip gives no notice. No motion.
- **Sheets:** square, margin rule continues; text input is an underline; chips show a checkbox square. In the edit sheet, the keyboard's check mark (Return) in a name field only puts the keyboard away; Save or Done saves (Sam, 2026-12-23, issue 3).

## Motion

Sheet slides up 200ms; done row strikes for 160ms; a swiped row follows the finger and snaps open or shut in 160ms (keyboard focus on one of its actions slides it the same way); the + button scales on press. Nothing else.
