'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { LoginMonitor } = require('../src/login-monitor.cjs');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
async function until(predicate, description = 'condition') {
  const deadline = Date.now() + 1500;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${description}`);
    await sleep(2);
  }
}
function monitor(t, options) {
  const instance = new LoginMonitor({ intervalMs: 12, eventDelayMs: 12, ...options });
  t.after(() => instance.stop());
  return instance;
}

test('polling detects a delayed DOM login transition without navigation or focus events', async t => {
  let domState = 'logged_out'; const published = [];
  const m = monitor(t, { read: async () => ({ status: domState }), onResult: result => published.push(result.status) });
  m.start();
  await until(() => published.includes('logged_out'));
  domState = 'logged_in';
  await until(() => published.includes('logged_in'));
  assert.deepEqual(published.slice(0, 2), ['logged_out', 'logged_in']);
});

test('scheduled event storms retain their first deadline instead of trailing-debounce starvation', async t => {
  let reads = 0;
  const m = monitor(t, { read: async () => ++reads, eventDelayMs: 20 });
  for (let i = 0; i < 8; i++) { m.schedule(); await sleep(7); }
  assert.ok(reads > 0, 'a result must arrive before the event stream becomes quiet');
  assert.ok(reads < 8, 'events must be coalesced');
});

test('overlapping manual requests share one read and one result Promise', async t => {
  const gate = deferred(); let reads = 0; const published = [];
  const m = monitor(t, { read: () => { reads++; return gate.promise; }, onResult: result => published.push(result) });
  const first = m.request(); const second = m.request();
  assert.equal(first, second);
  assert.equal(reads, 1);
  gate.resolve({ status: 'logged_in' });
  assert.deepEqual(await first, { status: 'logged_in' });
  assert.equal(published.length, 1);
});

test('events during an in-flight read queue one fresh follow-up instead of returning only stale state', async t => {
  const gate = deferred(); let reads = 0; const published = [];
  const m = monitor(t, { read: () => ++reads === 1 ? gate.promise : Promise.resolve('new DOM'), onResult: result => published.push(result) });
  const result = m.request();
  m.schedule(); m.schedule(); m.schedule();
  gate.resolve('old DOM');
  assert.equal(await result, 'new DOM');
  assert.deepEqual(published, ['old DOM', 'new DOM']);
  assert.equal(reads, 2);
});

test('revision changes discard outdated results and re-read even with no further event', async t => {
  const gate = deferred(); let revision = 1; let reads = 0; const published = [];
  const m = monitor(t, { getRevision: () => revision, read: () => ++reads === 1 ? gate.promise : Promise.resolve('current attempt'), onResult: result => published.push(result) });
  const result = m.request(); revision = 2; gate.resolve('previous attempt');
  assert.equal(await result, 'current attempt');
  assert.deepEqual(published, ['current attempt']);
  assert.equal(reads, 2);
});

test('periodic work waits for slow reads to finish and never overlaps manual requests', async t => {
  let concurrent = 0; let maximum = 0; let reads = 0;
  const m = monitor(t, { intervalMs: 5, read: async () => { reads++; maximum = Math.max(maximum, ++concurrent); await sleep(20); concurrent--; return reads; } });
  m.start();
  await until(() => concurrent === 1);
  await Promise.all([m.request(), m.request()]);
  await until(() => reads >= 3);
  m.stop();
  await sleep(25);
  assert.equal(maximum, 1);
  assert.equal(concurrent, 0);
});

test('async onResult self-notifications cannot recursively request or schedule infinite checks', async t => {
  let reads = 0; let notifications = 0; let m;
  m = monitor(t, { read: async () => ++reads, onResult: async result => {
    notifications++;
    m.schedule();
    await Promise.resolve();
    m.schedule();
    assert.equal(await m.request(), result, 'self-request must not deadlock on its own publish Promise');
  } });
  assert.equal(await m.request(), 1);
  await sleep(25);
  assert.equal(reads, 1);
  assert.equal(notifications, 1);
});

test('independent events arriving during async onResult still cause a follow-up read', async t => {
  const publishing = deferred(); const entered = deferred(); let reads = 0; const published = [];
  const m = monitor(t, { read: async () => ++reads, onResult: async result => {
    published.push(result);
    if (result === 1) { entered.resolve(); await publishing.promise; }
  } });
  const result = m.request(); await entered.promise;
  m.schedule(); m.schedule(); publishing.resolve();
  assert.equal(await result, 2);
  assert.deepEqual(published, [1, 2]);
});

test('inactive browser state suppresses polling and automatic events until pages exist', async t => {
  let active = false; let reads = 0;
  const m = monitor(t, { isActive: () => active, read: async () => ++reads });
  m.start(); m.schedule();
  await sleep(35);
  assert.equal(reads, 0);
  active = true;
  await until(() => reads > 0);
});

test('explicit requests may report no-browser state even when automatic work is inactive', async t => {
  let reads = 0;
  const m = monitor(t, { isActive: () => false, read: async () => { reads++; return { status: 'unknown', detail: 'No browser pages' }; } });
  assert.equal((await m.request()).status, 'unknown');
  assert.equal(reads, 1);
});

test('stop cancels scheduled events and polling and cannot be restarted accidentally', async t => {
  let reads = 0;
  const m = monitor(t, { read: async () => ++reads });
  m.start(); m.schedule(); m.stop(); m.start(); m.schedule();
  assert.equal(await m.request(), undefined);
  await sleep(35);
  assert.equal(reads, 0);
});

test('stop discards a late read result and prevents its publish callback', async t => {
  const gate = deferred(); const published = [];
  const m = monitor(t, { read: () => gate.promise, onResult: result => published.push(result) });
  const result = m.request(); m.schedule(); m.stop(); gate.resolve('late login');
  assert.equal(await result, undefined);
  assert.deepEqual(published, []);
});

test('async result handlers receive cancellation guards for delayed side effects', async t => {
  const publishing = deferred(); const entered = deferred(); const published = [];
  const m = monitor(t, { read: async () => 'login', onResult: async (result, context) => {
    entered.resolve(); await publishing.promise;
    if (context.isCurrent() && !context.signal.aborted) published.push(result);
  } });
  const result = m.request(); await entered.promise; m.stop(); publishing.resolve();
  assert.equal(await result, undefined);
  assert.deepEqual(published, []);
});

test('a failed explicit check rejects without wedging the single-flight queue', async t => {
  let reads = 0; const published = [];
  const m = monitor(t, { read: async () => { if (++reads === 1) throw new Error('navigation in progress'); return 'ready'; }, onResult: result => published.push(result) });
  await assert.rejects(m.request(), /navigation in progress/);
  assert.equal(await m.request(), 'ready');
  assert.deepEqual(published, ['ready']);
});

test('automatic polling survives a transient DOM read failure', async t => {
  let reads = 0; const published = [];
  const m = monitor(t, { read: async () => { if (++reads === 1) throw new Error('execution context replaced'); return 'ready'; }, onResult: result => published.push(result) });
  m.start();
  await until(() => published.includes('ready'));
  assert.ok(reads >= 2);
});
