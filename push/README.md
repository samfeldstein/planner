# Push Worker

One small Cloudflare Worker, `planner-push`, that sends the daily "due today" notification. It stores up to three phone subscriptions in KV and, once an hour, sends an empty push to each phone whose local hour is its chosen hour (7). The phone's service worker builds the notification and sets the badge from the forecast the app keeps. No todo data reaches the Worker. It isn't part of the app's build, and a merge to `main` doesn't deploy it: it is deployed by hand from `push/`.

Files: `index.js` (routes and cron), `lib.js` (pure helpers, tested in `tests/push.test.js`), `make-keys.mjs`, `wrangler.jsonc`.

## Deploy (once)

Run these from the `push/` folder. Run `npm install` at the top of the repo first, so `npx` uses the wrangler version pinned there.

1. Log in: `npx wrangler login`.
2. Make the KV namespace: `npx wrangler kv namespace create SUBS --update-config`. The flag writes the new `id` into `wrangler.jsonc` for you (replacing `REPLACE-WITH-NAMESPACE-ID`); without it, copy the `id` it prints in by hand.
3. `VAPID_SUBJECT` in `wrangler.jsonc` is the app's own URL (Apple accepts a URL or a `mailto:`), so no email address is needed. It is only a contact address for the push service: changing it leaves phones subscribed.
4. Deploy: `npx wrangler deploy`. It prints the URL, like `https://planner-push.<your-subdomain>.workers.dev`, and registers the hourly cron. Until the secrets and `VAPID_PUBLIC` are set, the Worker sends nothing and logs why.
5. Make the keys and store the private one without showing it (`put` accepts piped input):
   `node make-keys.mjs | npx wrangler secret put VAPID_PRIVATE`
   The public key prints to your terminal (stderr). Copy it.
6. Set a token for the test route, kept in the gitignored `.test-token`: `openssl rand -hex 24 | tee .test-token | npx wrangler secret put TEST_TOKEN`.
7. Set `VAPID_PUBLIC` in `wrangler.jsonc` to the public key and run `npx wrangler deploy` again.
   Two checks catch a missed step. The Worker logs an error and sends nothing while `VAPID_SUBJECT` is still `mailto:CHANGE-ME`, `VAPID_PUBLIC` is empty, or `VAPID_PRIVATE` is missing or not a valid key (read the logs, below). And `npm test` fails if `VAPID_PUBLIC` in `badge.js` is set and differs from the one in `wrangler.jsonc`, or if only one of `PUSH_URL` and `VAPID_PUBLIC` is set.
8. Wire the app to it:
   - In `src/js/features/badge.js`, set `PUSH_URL` to that URL (no trailing slash) and `VAPID_PUBLIC` to the public key.
   - In `astro.config.mjs`, name the Worker's origin in the CSP's `connect-src`. `npm test` fails if the built page's CSP doesn't name it.
   - Release the app as usual (`RELEASE.md`).

## Origins

The Worker sends CORS headers only to the addresses in `ORIGINS` in `index.js`, so a page anywhere else can't read its replies or subscribe:

- `https://planner.samfeldstein.workers.dev`: the app.
- `http://localhost:8766`: the dev server.

A change to the list does nothing until the Worker is redeployed: `npx wrangler deploy` from `push/`. **When the app moves to another address, add that address and redeploy before turning the badge on there.** Until then, Turn on fails there with "Couldn't turn on the badge. Try again." Keep the address being left in the list until the phone has moved: the badge is turned off through it, and without it Turn off leaves the stored subscription behind without saying so. The keys, the token, and the stored subscriptions are kept.

## Check it on the phone (once)

1. Open Planner from the Home Screen, then Options (the three-dot button), Badge, Turn on, and allow notifications.
2. From the Mac: `curl -X POST -H "x-test-token: $(cat push/.test-token)" https://<worker-url>/test`. The reply counts what was sent. The badge and a notification should appear on the phone.
3. Logs: Cloudflare dashboard, Workers & Pages, `planner-push`, Logs (Workers Logs; kept 3 days). `npx wrangler tail` shows them live. One line per run that sent anything (counts, status codes, Apple's reason; every failed send also logs as an error); never the endpoint.

## Notes

- If Options shows "No morning notification came today", read the logs first (step 3 above).
- Only Apple push endpoints are accepted (the app is iPhone-only).
- There's no secret in the app and no rate limit, so anyone who finds the URL could keep posting subscriptions and push your phone out of the list, or use up the free 1,000 KV writes a day. They learn nothing. If it ever happens, add a pairing code.
- Changing the hour or cron: the hour is sent by the app (`HOUR` in `badge.js`); the cron stays hourly.
