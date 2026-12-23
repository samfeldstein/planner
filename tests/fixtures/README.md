# Test fixtures

`release-70697eb65c/` is a frozen copy of `docs/` as released in commit c49d458 (2026-12): the last plain HTML release, and the one installed on phones when the Astro rebuild started. `tests/browser/move.html` runs it at `/old/` to make todos and a backup with that release's own code, then imports the backup into the new app. `tests/old-app.test.js` fails if `docs/` stops matching it file for file. Never edit it or rebuild it.
