import test from 'node:test';
import assert from 'node:assert/strict';
import { cspLines } from '../tools/csp-log.mjs';

// Copied from Chromium's stderr when a component had a style="…" attribute.
const BLOCKED = `[13113:13113:1223/010313.800346:INFO:CONSOLE:1] "Applying inline style violates the following Content Security Policy directive 'style-src 'self' 'sha256-vv9IoKo7BSLbWcUHr3tNmfNVmm5L/9Cfn2H6LMk7/ow=''. Either the 'unsafe-inline' keyword, a hash ('sha256-NerDAUWfwD31YdZHveMrq0GLjsNFMwxLpZl0dPUeCcw='), or a nonce ('nonce-...') is required to enable inline execution. Note that hashes do not apply to event handlers, style attributes and javascript: navigations unless the 'unsafe-hashes' keyword is present. The action has been blocked.", source: http://127.0.0.1:37727/assets/client.0oNiRi4g.js (1)`;
const NOISE = `[13113:13130:1223/010313.655580:ERROR:dbus/bus.cc:405] Failed to connect to the bus: Could not parse server address
[13113:13113:1223/010313.656676:WARNING:ui/base/idle/idle_linux.cc:111] None of the known D-Bus ScreenSaver services could be used.`;

test("finds a Content Security Policy block in Chrome's log", () => {
  assert.deepEqual(cspLines(`${NOISE}\n${BLOCKED}\n${NOISE}\n`), [BLOCKED]);
});

test('finds the header spelling too', () => {
  assert.equal(cspLines('Unrecognized Content-Security-Policy directive').length, 1);
});

test("Chrome's own noise is not a block", () => {
  assert.deepEqual(cspLines(NOISE), []);
});
