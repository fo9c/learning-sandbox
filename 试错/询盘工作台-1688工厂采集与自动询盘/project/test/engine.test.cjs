'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setImmediate: nextTick } = require('node:timers/promises');
const { Store } = require('../src/store.cjs');
const { Engine, normalizeConfig, renderMessage } = require('../src/engine.cjs');

const merchant = n => ({ merchantName: `工厂 ${n}`, memberId: `member-${n}`, region: '浙江 / 金华', factoryUrl: `https://sale.1688.com/factory/card.html?memberId=member-${n}` });
const config = extra => ({ keyword: '按动笔', mode: 'preview', limit: 12, intervalSeconds: 10, ...extra });

function fixture(t, pages, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inquiry-engine-'));
  const store = new Store(dir);
  let currentPage = 0;
  const calls = { search: 0, collect: 0, next: 0, open: [], send: [] };
  const adapter = {
    checkLogin: async () => ({ status: 'logged_in', account: 'test' }),
    search: async () => { calls.search++; currentPage = 0; },
    collectPage: async () => {
      calls.collect++;
      return { merchants: pages[currentPage] || [], page: currentPage + 1, sourceUrl: `https://s.1688.com/company/pc/factory_search.htm?page=${currentPage + 1}`, capturedAt: new Date().toISOString(), selection: { selected: ['浙江'], keywords: ['按动笔'] }, filtersVerified: true, missingFilters: [] };
    },
    nextPage: async () => { calls.next++; currentPage++; return currentPage < pages.length; },
    openChat: async item => { calls.open.push(item.memberId); return { chatUrl: `https://air.1688.com/chat?touid=${item.memberId}` }; },
    sendMessage: async (item, message) => { calls.send.push({ item, message }); return { status: 'sent', detail: 'confirmed outgoing bubble' }; },
    show: async () => {},
    ...overrides,
  };
  const engine = new Engine({ store, adapter });
  t.after(async () => { engine.stop(); await engine.waitForIdle(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { store, engine, adapter, calls };
}

async function until(predicate, description) {
  const deadline = Date.now() + 2000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${description}`);
    await nextTick();
  }
}

test('preview crosses ten-result page boundary, preserves records and never opens chat', async t => {
  const { engine, store, calls } = fixture(t, [Array.from({ length: 10 }, (_, i) => merchant(i)), Array.from({ length: 10 }, (_, i) => merchant(i + 10))], {
    checkLogin: async () => { throw new Error('preview must not require login'); },
  });
  engine.start(config());
  await engine.waitForIdle();
  assert.equal(engine.getTask().status, 'completed');
  assert.equal(engine.getTask().processed, 12);
  assert.equal(engine.getTask().page, 2);
  assert.equal(calls.next, 1);
  assert.equal(calls.open.length, 0);
  assert.equal(calls.send.length, 0);
  assert.equal(store.snapshot().records.length, 12);
  assert.ok(store.snapshot().records.every(item => item.status === 'collected'));
});

test('duplicates within and between pages do not consume the target count', async t => {
  const { engine, store } = fixture(t, [[merchant(1), merchant(1)], [merchant(1), merchant(2)], [merchant(3)]]);
  engine.start(config({ limit: 3 }));
  await engine.waitForIdle();
  assert.equal(engine.getTask().processed, 3);
  assert.deepEqual(store.snapshot().records.map(item => item.memberId), ['member-1', 'member-2', 'member-3']);
});

test('repeating pagination terminates instead of looping forever', async t => {
  const { engine, calls } = fixture(t, [[merchant(1)], [merchant(1)], [merchant(1)], [merchant(1)]]);
  engine.start(config({ limit: 100 }));
  await engine.waitForIdle();
  assert.equal(engine.getTask().status, 'completed');
  assert.equal(engine.getTask().processed, 1);
  assert.equal(calls.collect, 3);
});

test('sending marker is on disk before external send and template substitutions are exact', async t => {
  const { engine, store, adapter } = fixture(t, [[merchant(1)]]);
  adapter.sendMessage = async (item, message) => {
    const disk = JSON.parse(fs.readFileSync(store.file, 'utf8'));
    assert.equal(disk.records[0].status, 'sending');
    assert.equal(disk.records[0].message, '工厂 1 您好，我需要按动笔。');
    assert.equal(message, disk.records[0].message);
    return { status: 'sent' };
  };
  engine.start(config({ mode: 'send', limit: 1, message: '{{商家名称}} 您好，我需要{{品类}}。' }));
  await engine.waitForIdle();
  assert.equal(engine.getTask().sent, 1);
  assert.equal(store.snapshot().records[0].status, 'sent');
});

test('ambiguous send waits for user, resumes next merchant and never retries across tasks', async t => {
  const { engine, store, adapter } = fixture(t, [[merchant(1), merchant(2)]]);
  const attempts = [];
  const waits = [];
  engine._delay = async seconds => { waits.push(seconds); };
  adapter.sendMessage = async item => {
    attempts.push(item.memberId);
    if (item.memberId === 'member-1') throw Object.assign(new Error('connection lost after click'), { code: 'SELECTOR_CHANGED' });
    return { status: 'sent' };
  };
  engine.start(config({ mode: 'send', limit: 2, message: '您好' }));
  await until(() => engine.getTask().status === 'waiting_user', 'uncertain send pause');
  assert.deepEqual(attempts, ['member-1']);
  assert.equal(store.snapshot().records[0].status, 'unconfirmed');
  engine.resume();
  await engine.waitForIdle();
  assert.deepEqual(attempts, ['member-1', 'member-2']);
  assert.deepEqual(waits, [10]);
  assert.equal(engine.getTask().unconfirmed, 1);
  engine.start(config({ mode: 'send', limit: 2, message: '您好', skipContacted: false }));
  await engine.waitForIdle();
  assert.deepEqual(attempts, ['member-1', 'member-2', 'member-2']);
  assert.equal(engine.getTask().skipped, 1);
});

test('login and verification pause before sending and safely resume the same pre-send action', async t => {
  let loggedIn = false;
  let verified = false;
  let openCount = 0;
  const { engine, adapter, calls } = fixture(t, [[merchant(1)]], {
    checkLogin: async () => ({ status: loggedIn ? 'logged_in' : 'logged_out' }),
  });
  const open = adapter.openChat;
  adapter.openChat = async item => {
    openCount++;
    if (!verified) throw Object.assign(new Error('请完成验证'), { code: 'VERIFICATION' });
    return open(item);
  };
  engine.start(config({ mode: 'send', limit: 1, message: '您好' }));
  await until(() => engine.getTask().status === 'waiting_user', 'login pause');
  assert.equal(calls.search, 0);
  loggedIn = true;
  engine.resume();
  await until(() => engine.getTask().status === 'waiting_user', 'verification pause');
  assert.equal(calls.send.length, 0);
  verified = true;
  engine.resume();
  await engine.waitForIdle();
  assert.equal(openCount, 2);
  assert.equal(calls.send.length, 1);
  assert.equal(engine.getTask().processed, 1);
});

test('stop interrupts interval promptly without starting another send', async t => {
  const { engine, calls } = fixture(t, [[merchant(1), merchant(2)]]);
  engine.start(config({ mode: 'send', limit: 2, message: '您好' }));
  await until(() => engine.getTask().phase === 'waiting', 'interval');
  const started = Date.now();
  engine.stop();
  await engine.waitForIdle();
  assert.ok(Date.now() - started < 1000);
  assert.equal(calls.send.length, 1);
  assert.equal(engine.getTask().status, 'stopped');
});

test('stop during an in-flight send preserves its final result and blocks new tasks until settled', async t => {
  let resolveSend;
  const { engine, store } = fixture(t, [[merchant(1)]], {
    sendMessage: () => new Promise(resolve => { resolveSend = resolve; }),
  });
  engine.start(config({ mode: 'send', limit: 1, message: '您好' }));
  await until(() => !!resolveSend, 'send started');
  engine.stop();
  assert.throws(() => engine.start(config()), /已有任务/);
  resolveSend({ status: 'sent' });
  await engine.waitForIdle();
  assert.equal(engine.getTask().status, 'stopped');
  assert.equal(engine.getTask().sent, 1);
  assert.equal(store.snapshot().records[0].status, 'sent');
});

test('pause before action prevents chat and send until explicitly resumed', async t => {
  const { engine, calls } = fixture(t, [[merchant(1)]]);
  engine.start(config({ mode: 'send', limit: 1, message: '您好' }));
  engine.pause();
  await nextTick();
  assert.equal(calls.search, 0);
  assert.equal(calls.send.length, 0);
  engine.resume();
  await engine.waitForIdle();
  assert.equal(calls.send.length, 1);
});

test('failed pre-send action counts as one attempted merchant without sending', async t => {
  const { engine, store, calls } = fixture(t, [[merchant(1), merchant(2)]], {
    openChat: async () => { throw new Error('browser closed'); },
  });
  engine.start(config({ mode: 'send', limit: 1, message: '您好' }));
  await engine.waitForIdle();
  assert.equal(engine.getTask().processed, 1);
  assert.equal(engine.getTask().failed, 1);
  assert.equal(calls.send.length, 0);
  assert.equal(store.snapshot().records[0].status, 'failed');
});

test('history skip does not consume attempted-merchant limit', async t => {
  const { engine, store } = fixture(t, [[merchant(1), merchant(2)]]);
  store.addRecord({ ...merchant(1), status: 'sent' });
  engine.start(config({ limit: 1 }));
  await engine.waitForIdle();
  assert.equal(engine.getTask().processed, 1);
  assert.equal(engine.getTask().skipped, 1);
  assert.equal(store.snapshot().records.at(-1).memberId, 'member-2');
});

test('validates limits, intervals and Unicode-expanded message lengths', () => {
  for (const limit of [0, 501, 1.5, 'invalid']) assert.throws(() => normalizeConfig(config({ limit })), /数量/);
  for (const intervalSeconds of [0, 9, 301, Infinity]) assert.throws(() => normalizeConfig(config({ intervalSeconds })), /间隔/);
  assert.throws(() => normalizeConfig(config({ mode: 'send', message: '' })), /话术/);
  assert.equal([...normalizeConfig(config({ mode: 'send', message: '😀'.repeat(500) })).message].length, 500);
  assert.throws(() => renderMessage('{{商家名称}}' + 'a'.repeat(495), { merchantName: '商家名字超过五字' }, config()), /替换/);
});

test('preview preserves page evidence and cumulative uncertainty without inventing merchant regions', async t => {
  const { engine, adapter, store, calls } = fixture(t, [[{ ...merchant(1), region: '' }], [{ ...merchant(2), region: '观察原文：广东' }], [merchant(3)]]);
  const collect = adapter.collectPage;
  let attention = 0;
  adapter.show = async () => { attention++; };
  adapter.showForAttention = async () => { attention++; };
  adapter.collectPage = async () => {
    const page = await collect();
    const index = page.page;
    return {
      ...page, capturedAt: `2026-09-12T10:20:0${index}.000Z`,
      selection: { selected: index === 3 ? ['浙江 ×'] : [], keywords: index === 2 ? [] : ['按动笔'] },
      filtersVerified: index === 3,
      missingFilters: index === 3 ? [] : [{ field: 'province', value: '浙江' }, ...(index === 2 ? [{ field: 'keyword', value: '按动笔' }] : [])],
    };
  };
  engine.start(config({ limit: 3, province: '浙江', city: '金华' }));
  await engine.waitForIdle();
  const task = engine.getTask();
  const records = store.snapshot().records;
  assert.equal(task.status, 'completed');
  assert.equal(task.unverifiedCount, 2);
  assert.deepEqual(task.missingFilters, [{ field: 'province', value: '浙江' }, { field: 'keyword', value: '按动笔' }]);
  assert.match(task.message, /3 家候选.*2 家筛选条件待核对.*未发送/);
  assert.equal(records[0].region, '');
  assert.equal(records[1].region, '观察原文：广东');
  assert.equal(records[0].scope, 'search_results');
  assert.equal(records[0].filtersVerified, false);
  assert.equal(records[2].filtersVerified, true);
  assert.equal(records[0].sourceUrl, 'https://s.1688.com/company/pc/factory_search.htm?page=1');
  assert.equal(records[0].capturedAt, '2026-09-12T10:20:01.000Z');
  assert.deepEqual(records[1].selection, { selected: [], keywords: [] });
  assert.deepEqual(records[0].missingFilters, [{ field: 'province', value: '浙江' }]);
  assert.match(records[0].detail, /待核对.*不代表符合.*未发送/);
  assert.equal(calls.open.length, 0);
  assert.equal(calls.send.length, 0);
  assert.equal(attention, 0);
});

test('send requires explicit filter evidence on every page and resumes by re-reading that page', async t => {
  const { engine, adapter, calls, store } = fixture(t, [[merchant(1)], [merchant(2)]]);
  const collect = adapter.collectPage;
  let secondPageVerified = false;
  let attention = 0;
  adapter.showForAttention = async () => { attention++; };
  adapter.show = async () => { attention++; };
  adapter.collectPage = async () => {
    const page = await collect();
    return page.page === 2 && !secondPageVerified
      ? { ...page, filtersVerified: false, missingFilters: [{ field: 'province', value: '浙江' }] }
      : page;
  };
  engine._delay = async () => {};
  engine.start(config({ mode: 'send', limit: 2, province: '浙江', message: '您好' }));
  await until(() => engine.getTask().status === 'waiting_user', 'unverified second page');
  assert.equal(engine.getTask().waitingCode, 'SELECTOR_CHANGED');
  assert.deepEqual(engine.getTask().missingFilters, [{ field: 'province', value: '浙江' }]);
  assert.equal(calls.send.length, 1);
  assert.equal(calls.open.length, 1);
  assert.equal(store.snapshot().records.length, 1);
  assert.equal(attention, 0);
  secondPageVerified = true;
  engine.resume();
  assert.equal(engine.getTask().waitingCode, '');
  await engine.waitForIdle();
  assert.equal(calls.search, 1);
  assert.equal(calls.send.length, 2);
  assert.equal(calls.collect, 3);
  assert.equal(engine.getTask().unverifiedCount, 0);
  assert.deepEqual(engine.getTask().missingFilters, [{ field: 'province', value: '浙江' }]);
});

test('send never treats missing filter metadata as verified', async t => {
  const { engine, adapter, calls, store } = fixture(t, [[merchant(1)]]);
  const collect = adapter.collectPage;
  adapter.collectPage = async () => { const page = await collect(); delete page.filtersVerified; return page; };
  engine.start(config({ mode: 'send', limit: 1, message: '您好' }));
  await until(() => engine.getTask().status === 'waiting_user', 'missing filter evidence');
  assert.equal(engine.getTask().waitingCode, 'SELECTOR_CHANGED');
  assert.equal(calls.send.length, 0);
  assert.equal(calls.open.length, 0);
  assert.equal(store.snapshot().records.length, 0);
  engine.stop();
  await engine.waitForIdle();
});

test('login waits for explicit continue even after account state changes', async t => {
  const { engine, adapter, calls } = fixture(t, [[merchant(1)]]);
  let loggedIn = false;
  let checks = 0;
  const attention = [];
  adapter.checkLogin = async () => { checks++; return { status: loggedIn ? 'logged_in' : 'logged_out' }; };
  adapter.showForAttention = async error => { attention.push(error.code); };
  adapter.show = async () => { throw new Error('generic show must not be called'); };
  engine.start(config({ mode: 'send', limit: 1, message: '您好' }));
  await until(() => engine.getTask().status === 'waiting_user', 'login attention');
  assert.equal(engine.getTask().waitingCode, 'NEEDS_LOGIN');
  assert.deepEqual(attention, ['NEEDS_LOGIN']);
  loggedIn = true;
  await nextTick();
  await nextTick();
  assert.equal(engine.getTask().status, 'waiting_user');
  assert.equal(checks, 1);
  assert.equal(calls.search, 0);
  engine.resume();
  await engine.waitForIdle();
  assert.equal(checks, 2);
  assert.equal(engine.getTask().waitingCode, '');
  assert.equal(calls.send.length, 1);
});

test('search retries carry one task ID and only verification asks for browser attention', async t => {
  const { engine, adapter } = fixture(t, [[merchant(1)]]);
  const attempts = [];
  const attention = [];
  adapter.search = async input => {
    attempts.push(input);
    if (attempts.length === 1) throw Object.assign(new Error('请处理验证码'), { code: 'VERIFICATION' });
    if (attempts.length === 2) throw Object.assign(new Error('请检查列表'), { code: 'SELECTOR_CHANGED' });
  };
  adapter.showForAttention = async error => { attention.push(error.code); };
  engine.start(config({ limit: 1 }));
  await until(() => engine.getTask().waitingCode === 'VERIFICATION', 'verification pause');
  engine.resume();
  await until(() => engine.getTask().waitingCode === 'SELECTOR_CHANGED', 'selector pause');
  engine.resume();
  await engine.waitForIdle();
  assert.deepEqual(attention, ['VERIFICATION']);
  assert.equal(attempts.length, 3);
  assert.ok(attempts.every(input => input.taskId === engine.getTask().id));
  assert.equal(engine.getTask().waitingCode, '');
});
