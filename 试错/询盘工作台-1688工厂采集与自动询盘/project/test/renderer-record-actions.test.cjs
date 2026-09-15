const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '../renderer/index.html'), 'utf8');
const script = fs.readFileSync(path.join(__dirname, '../renderer/app.js'), 'utf8');
const settle = () => new Promise(resolve => setImmediate(resolve));

async function fixture(t, overrides = {}) {
  // The renderer only calls this fake IPC bridge. No resources or real websites load.
  const dom = new JSDOM(html, { url: 'https://ui-fixture.invalid/', runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new dom.window.Event('close')); };
  const records = [
    { id: 'linked', taskId: 'task-1', status: 'collected', scope: 'search_results', merchantName: '样本工厂甲', factoryUrl: 'https://sample-a.1688.com/page/offerlist.htm?sample=1&sort=2', chatUrl: 'https://air.1688.com/app/def_cbu_web_im/index.html?touid=sample-a&site=cnalichn', chatVerified: false, createdAt: '2026-09-12T01:00:00Z' },
    { id: 'unlinked', taskId: 'task-1', status: 'collected', scope: 'current_page', merchantName: '样本工厂乙', factoryUrl: 'https://sample-b.1688.com/', createdAt: '2026-09-12T00:59:00Z' },
    { id: 'missing', taskId: 'task-1', status: 'collected', scope: 'current_page', merchantName: '无链接样本', createdAt: '2026-09-12T00:58:00Z' },
  ];
  const snapshot = { login: { status: 'unknown' }, browser: { open: false }, discovery: { busy: '' }, task: { id: 'task-1', status: 'completed', config: { mode: 'preview', limit: 3 } }, records, templates: [], logs: [], latestCapture: { id: 'capture-1', recordIds: records.map(record => record.id), capturedAt: '2026-09-12T01:01:00Z' } };
  const calls = [];
  let update;
  dom.window.inquiry = {
    onState: callback => { update = callback; },
    getState: async () => snapshot,
    openMerchant: async url => { calls.push(['openMerchant', url]); },
    resolveChatLink: async id => { calls.push(['resolveChatLink', id]); return snapshot; },
    copyRecordLink: async (id, kind) => { calls.push(['copyRecordLink', id, kind]); },
    ...overrides,
  };
  const errorMessage = dom.window.eval(script + '\nerrorMessage;');
  await settle();
  return { errorMessage, window: dom.window, document: dom.window.document, records, snapshot, calls, update: value => update(value) };
}

test('task, history and current-page rows directly open saved factory/chat URLs with details as a separate action', async t => {
  const { document, records, calls } = await fixture(t);
  for (const tableId of ['task-records', 'history-records', 'capture-records']) {
    const rows = document.querySelectorAll(`#${tableId} tbody tr`);
    const linkedActions = rows[0].querySelector('td:last-child');
    assert.deepEqual([...linkedActions.querySelectorAll('button')].map(button => button.textContent), ['打开工厂', '打开聊天', '详情']);
    assert.match(linkedActions.textContent, /对象未核对/);
    assert.equal(linkedActions.querySelector('[data-resolve-chat]'), null, 'saved links open directly without a second resolution request');
    const openButtons = linkedActions.querySelectorAll('[data-open-url]');
    assert.equal(openButtons[0].dataset.openUrl, records[0].factoryUrl);
    assert.equal(openButtons[1].dataset.openUrl, records[0].chatUrl);
    for (const button of openButtons) { button.click(); await settle(); }
    assert.equal(rows[1].querySelector('[data-resolve-chat]').textContent, '获取聊天入口');
    assert.equal(rows[1].querySelector('[data-resolve-chat]').dataset.resolveChat, 'unlinked');
    assert.equal(rows[2].querySelector('[data-open-url], [data-resolve-chat]'), null, 'missing links are never synthesized');
    assert.equal(document.querySelector(`#${tableId} [data-copy-record]`), null, 'copy belongs in details only');
  }
  assert.deepEqual(calls, Array.from({ length: 3 }, () => [['openMerchant', records[0].factoryUrl], ['openMerchant', records[0].chatUrl]]).flat());
});

test('details keep copy as a secondary action and separate link opening from chat verification', async t => {
  const { document, records, calls } = await fixture(t);
  document.querySelector('#history-records .record-row-actions [data-record="linked"]').click();
  assert.equal(document.getElementById('record-dialog').open, true);
  const detail = document.getElementById('record-detail');
  assert.deepEqual([...detail.querySelectorAll('[data-open-url]')].map(button => [button.textContent, button.dataset.openUrl]), [['打开工厂', records[0].factoryUrl], ['打开聊天', records[0].chatUrl]]);
  assert.deepEqual([...detail.querySelectorAll('[data-copy-record]')].map(button => [button.textContent, button.classList.contains('secondary-link')]), [['复制工厂链接', true], ['复制聊天链接', true]]);
  assert.equal(detail.querySelector('[data-resolve-chat]').textContent, '重新核对聊天');
  detail.querySelector('[data-copy-record][data-link-kind="chat"]').click();
  await settle();
  assert.deepEqual(calls, [['copyRecordLink', 'linked', 'chat']]);
});

test('active task and discovery states disable navigation/verification while details and copy remain available', async t => {
  const { document, window, snapshot, update, calls } = await fixture(t);
  for (const status of ['running', 'paused', 'waiting_user']) {
    update({ ...snapshot, task: { ...snapshot.task, status } });
    for (const button of document.querySelectorAll('[data-open-url], [data-resolve-chat]')) {
      assert.equal(button.disabled, true, `${status}: ${button.textContent}`);
      button.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    }
  }
  update({ ...snapshot, discovery: { busy: 'chat:unlinked' } });
  assert.ok([...document.querySelectorAll('[data-open-url], [data-resolve-chat]')].every(button => button.disabled));
  assert.equal(document.querySelector('#history-records [data-record="linked"]').disabled, false);
  document.querySelector('#history-records [data-record="linked"]').click();
  assert.ok([...document.querySelectorAll('#record-detail [data-copy-record]')].every(button => !button.disabled));
  assert.deepEqual(calls, []);
  update(snapshot);
  assert.ok([...document.querySelectorAll('[data-open-url], [data-resolve-chat]')].every(button => !button.disabled));
});

test('pending visible navigation blocks a second link action and finishing cannot enable links in a newly running task', async t => {
  let finishOpen;
  const { document, snapshot, update } = await fixture(t, { openMerchant: () => new Promise(resolve => { finishOpen = resolve; }) });
  document.querySelector('#history-records [data-open-url]').click();
  assert.ok([...document.querySelectorAll('[data-open-url], [data-resolve-chat]')].every(button => button.disabled));
  update({ ...snapshot, task: { ...snapshot.task, status: 'running' } });
  finishOpen();
  await settle();
  assert.ok([...document.querySelectorAll('[data-open-url], [data-resolve-chat]')].every(button => button.disabled));
});

test('Electron IPC error prefixes are removed without hiding the underlying business reason or non-IPC errors', async t => {
  const { errorMessage } = await fixture(t);
  assert.equal(errorMessage(new Error("Error invoking remote method 'inquiry:resolveChatLink': Error: 聊天对象不匹配：样本乙\n请核对商家。")), '聊天对象不匹配：样本乙\n请核对商家。');
  assert.equal(errorMessage('Error: Error invoking remote method "inquiry:openMerchant": TypeError: 无效链接'), 'TypeError: 无效链接');
  assert.equal(errorMessage("Error invoking remote method 'outer': Error: Error invoking remote method 'inner': Error: 页面已关闭"), '页面已关闭');
  assert.equal(errorMessage(new Error('读取失败：ERR_ABORTED')), '读取失败：ERR_ABORTED');
  assert.equal(errorMessage("业务文本：Error invoking remote method 'x': 保留"), "业务文本：Error invoking remote method 'x': 保留");
  assert.equal(errorMessage("Error invoking remote method 'x': Error:"), "Error invoking remote method 'x': Error:");
});

test('failed chat lookup displays the same unwrapped reason in the error panel and toast', async t => {
  const reason = '聊天对象不匹配：页面显示样本丙，记录为样本乙。';
  const { document } = await fixture(t, { resolveChatLink: async () => { throw new Error(`Error invoking remote method 'inquiry:resolveChatLink': Error: ${reason}`); } });
  document.querySelector('#capture-records [data-resolve-chat="unlinked"]').click();
  await settle();
  assert.equal(document.getElementById('discovery-error').hidden, false);
  assert.equal(document.getElementById('discovery-error').textContent, reason);
  assert.equal(document.querySelector('#toast-stack .toast.error span').textContent, reason);
});
