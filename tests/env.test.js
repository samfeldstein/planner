import test from 'node:test';
import assert from 'node:assert/strict';
import { runMode } from '../src/js/env.js';

const LIVE = 'planner.example.workers.dev';
const LOCAL = ['localhost', '127.0.0.1', '192.168.1.20'];

test('a public address without a secure context is insecure, installed or not', () => {
  assert.equal(runMode({ hostname: LIVE, standalone: false, secure: false }), 'insecure');
  assert.equal(runMode({ hostname: LIVE, standalone: true, secure: false }), 'insecure');
});

test('a browser tab on the live address gets the gate', () => {
  assert.equal(runMode({ hostname: LIVE, standalone: false, secure: true }), 'gate');
});

test('the installed app runs', () => {
  assert.equal(runMode({ hostname: LIVE, standalone: true, secure: true }), 'run');
});

test('local hosts run over http, in a tab', () => {
  for (const hostname of LOCAL) assert.equal(runMode({ hostname, standalone: false, secure: false }), 'run', hostname);
});
