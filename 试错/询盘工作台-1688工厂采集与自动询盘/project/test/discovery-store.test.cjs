'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../src/store.cjs');

const merchant = (memberId = 'member-1') => ({ merchantName: '观察到的文具有限公司', memberId, region: ' 浙江  金华 ', factoryUrl: `https://sale.1688.com/factory/card.html?memberId=${memberId}` });
const payload = (patch = {}) => ({ sourceUrl: 'https://s.1688.com/company/pc/factory_search.htm?keywords=%B0%B4%B6%AF%B1%CA&province=%E6%B5%99%E6%B1%9F&page=2', capturedAt: '2026-09-12T10:20:30.000Z', selection: { selected: ['浙江 ×'], keywords: ['按动笔'] }, merchants: [merchant()], scope: 'current_page', filtersVerified: false, ...patch });
const chatUrl = 'https://air.1688.com/app/ocms-fusion-components-1688/def_cbu_web_im/index.html?touid=cnalichnexample&siteid=cnalichn&status=1';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inquiry-discovery-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return new Store(dir);
}

test('current-page capture is saved once, deduped per batch, and restored with original region', t => {
  const store = fixture(t);
  const old = store.addRecord({ memberId: 'old', status: 'sent', message: '旧消息' });
  store.saveTemplates([{ id: 'custom', name: '保留话术', message: '保留内容' }]);
  const previous = store.snapshot();
  let writes = 0;
  const write = store._write.bind(store);
  store._write = () => { writes++; write(); };
  const capture = store.saveCapture(payload({ merchants: [merchant(), merchant(), merchant('member-2')] }));
  assert.equal(writes, 1);
  assert.equal(capture.count, 2);
  assert.equal(capture.recordIds.length, 2);
  const records = store.snapshot().records;
  assert.deepEqual(records[0], old);
  assert.deepEqual(store.snapshot().templates, previous.templates);
  assert.equal(records[1].region, ' 浙江  金华 ');
  assert.equal(records[1].captureId, capture.id);
  assert.equal(records[1].message, '');
  assert.equal(records[1].status, 'collected');
  assert.equal(records[1].filtersVerified, false);
  assert.equal(records[1].chatVerified, false);
  assert.equal(Object.hasOwn(records[1], 'taskId'), false);
  assert.deepEqual(new Store(store.dataDir).snapshot().latestCapture, capture);
});

test('another click preserves a separate batch and ignores untrusted record fields', t => {
  const store = fixture(t);
  const a = store.saveCapture(payload());
  const b = store.saveCapture(payload({ merchants: [{ ...merchant(), region: undefined, status: 'sent', message: '不能写入', taskId: 'injected', chatVerified: true, token: 'secret' }] }));
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.recordIds[0], b.recordIds[0]);
  const record = store.snapshot().records[1];
  assert.equal(record.status, 'collected');
  assert.equal(record.message, '');
  assert.equal(record.region, '');
  assert.equal(record.chatVerified, false);
  assert.equal(Object.hasOwn(record, 'token'), false);
  assert.equal(Object.hasOwn(record, 'taskId'), false);
  assert.equal(record.chatUrl, '');
});

test('failed write rolls back metadata and all records in memory and leaves disk unchanged', t => {
  const store = fixture(t);
  store.saveCapture(payload());
  const previous = store.snapshot();
  const disk = fs.readFileSync(store.file, 'utf8');
  store._write = () => { throw new Error('disk full'); };
  assert.throws(() => store.saveCapture(payload({ merchants: [merchant('new')] })), /disk full/);
  assert.deepEqual(store.snapshot(), previous);
  assert.equal(fs.readFileSync(store.file, 'utf8'), disk);
});

test('rejects foreign or credential URLs and mismatched merchant IDs without partial persistence', t => {
  const store = fixture(t);
  const original = store.snapshot();
  for (const sourceUrl of ['http://s.1688.com/company/pc/factory_search.htm', 'https://s.1688.com.evil.test/company/pc/factory_search.htm', 'https://s.1688.com:444/company/pc/factory_search.htm', 'https://user:secret@s.1688.com/company/pc/factory_search.htm', 'https://s.1688.com/other', 'https://s.\n1688.com/company/pc/factory_search.htm']) {
    assert.throws(() => store.saveCapture(payload({ sourceUrl })), /官方/);
  }
  for (const bad of [{ ...merchant(), memberId: '' }, { ...merchant(), merchantName: ' ' }, { ...merchant(), memberId: 'different' }, { ...merchant(), factoryUrl: 'javascript:alert(1)' }, { ...merchant(), factoryUrl: `${merchant().factoryUrl}&memberId=member-1` }, { ...merchant(), chatUrl: 'https://evil.test/chat' }, { ...merchant(), chatUrl: 'https://air.1688.com/app/def_cbu_web_im/index.html?touid=a&touid=b' }]) {
    assert.throws(() => store.saveCapture(payload({ merchants: [merchant('first-valid'), bad] })));
  }
  assert.deepEqual(store.snapshot(), original);
});

test('scope, unverified filters, source selection and timestamp remain explicit', t => {
  const store = fixture(t);
  for (const patch of [{ scope: 'all_pages' }, { filtersVerified: true }, { filtersVerified: undefined }, { capturedAt: 'yesterday' }, { capturedAt: '2026-02-30T10:20:30.000Z' }, { capturedAt: null }, { selection: {} }, { selection: { selected: ['浙江'], keywords: [123] } }, { merchants: {} }, { merchants: [{ ...merchant(), chatUrl: 0 }] }]) {
    assert.throws(() => store.saveCapture(payload(patch)));
  }
  const result = store.saveCapture(payload({ merchants: [] }));
  assert.equal(result.count, 0);
  assert.deepEqual(result.recordIds, []);
  assert.equal(result.filtersVerified, false);
});

test('sanitizes the search source while preserving exact observed business links', t => {
  const store = fixture(t);
  const factory = merchant().factoryUrl + '&__existtitle__=1&__removesafearea__=1&aHdkaW5n_example=observed';
  const chat = chatUrl + '&observedBusinessField=keep-me#observed';
  const capture = store.saveCapture(payload({ sourceUrl: payload().sourceUrl + '&token=PRIVATE&cookie=PRIVATE&spm=tracking#PRIVATE', selection: { selected: ['浙江 ×'], keywords: ['按动笔'], account: 'PRIVATE' }, merchants: [{ ...merchant(), factoryUrl: factory, chatUrl: chat }] }));
  const saved = JSON.stringify(store.snapshot());
  assert.ok(capture.sourceUrl.includes('keywords=%B0%B4%B6%AF%B1%CA'));
  assert.equal(saved.includes('PRIVATE'), false);
  assert.equal(saved.includes('tracking'), false);
  assert.equal(store.snapshot().records[0].factoryUrl, factory);
  assert.equal(store.snapshot().records[0].chatUrl, chat);
  capture.selection.selected.push('modified');
  capture.recordIds.length = 0;
  assert.equal(store.snapshot().latestCapture.recordIds.length, 1);
  assert.deepEqual(store.snapshot().latestCapture.selection.selected, ['浙江 ×']);
});

test('rejects credentials in factory and chat business links instead of silently changing them', t => {
  const store = fixture(t);
  for (const secret of ['access_token=secret', 'password=secret', 'authToken=secret', 'cookie=secret', 'sessionId=secret']) {
    assert.throws(() => store.saveCapture(payload({ merchants: [{ ...merchant(), factoryUrl: `${merchant().factoryUrl}&${secret}` }] })), /认证凭据/);
    assert.throws(() => store.saveCapture(payload({ merchants: [{ ...merchant(), chatUrl: `${chatUrl}&${secret}` }] })), /认证凭据/);
  }
  assert.throws(() => store.saveCapture(payload({ merchants: [{ ...merchant(), chatUrl: `${chatUrl}#access_token=secret` }] })), /认证凭据/);
  assert.equal(store.snapshot().records.length, 0);
});

test('chat verification only updates a captured record and never changes message status', t => {
  const store = fixture(t);
  const capture = store.saveCapture(payload());
  const observedChat = chatUrl + '&businessRoute=123#observed';
  const updated = store.updateCaptureChat(capture.recordIds[0], { chatUrl: observedChat, verified: true });
  assert.equal(updated.chatVerified, true);
  assert.equal(updated.chatUrl, observedChat);
  assert.equal(updated.status, 'collected');
  assert.equal(updated.message, '');
  assert.equal(updated.filtersVerified, false);
  assert.equal(updated.scope, 'current_page');
  assert.equal(new Store(store.dataDir).snapshot().records[0].chatVerified, true);
  assert.throws(() => store.updateCaptureChat(capture.recordIds[0], { chatUrl: 'javascript:bad', verified: true }));
  assert.throws(() => store.updateCaptureChat(capture.recordIds[0], { chatUrl, verified: 'true' }));
  assert.throws(() => store.updateCaptureChat('missing', { chatUrl, verified: true }));
  const old = store.addRecord({ memberId: 'old', status: 'sent' });
  assert.throws(() => store.updateCaptureChat(old.id, { chatUrl, verified: true }));
  const before = store.snapshot();
  store._write = () => { throw new Error('write failed'); };
  assert.throws(() => store.updateCaptureChat(capture.recordIds[0], { chatUrl: '', verified: false }), /write failed/);
  assert.deepEqual(store.snapshot(), before);
});

test('CSV appends capture evidence columns and supports exporting only one batch', t => {
  const store = fixture(t);
  store.addRecord({ merchantName: '旧记录', memberId: 'old', status: 'sent', message: '旧话术' });
  const capture = store.saveCapture(payload({ merchants: [{ ...merchant(), merchantName: '=FORMULA' }] }));
  const csv = store.exportCsv();
  const heading = csv.split('\r\n')[0];
  assert.equal(heading, '\uFEFF"记录时间","商家名称","商家 ID","地区","工厂链接","聊天链接","发送话术","状态","详情","任务 ID","来源页面","采集范围","条件核对","聊天入口核对状态","未核对的查询条件","页面观察到的筛选"');
  assert.ok(csv.includes('旧记录'));
  assert.ok(csv.includes('"\'=FORMULA"'));
  assert.ok(csv.includes('"仅当前页","未核对","未核对"'));
  const subset = store.exportCsv(store.snapshot().records.filter(record => capture.recordIds.includes(record.id)));
  assert.equal(subset.includes('旧记录'), false);
  assert.ok(subset.includes('=FORMULA'));
  assert.equal(subset.split('\r\n').length, 3);
});


test('successful chat recheck clears the previous error without changing collected status', t => {
  const store = fixture(t); const capture = store.saveCapture(payload());
  const id = capture.recordIds[0]; store.updateRecord(id, { chatError: '上一次未核对成功', chatVerified: false });
  const record = store.updateCaptureChat(id, { chatUrl, verified: true });
  assert.equal(record.chatError, ''); assert.equal(record.chatVerified, true);
  assert.equal(record.status, 'collected'); assert.equal(record.message, '');
});

test('an observed but unverified chat link is saved without claiming a verified recipient', t => {
  const store = fixture(t); const capture = store.saveCapture(payload());
  const id = capture.recordIds[0]; store.updateRecord(id, { chatError: '以前的名称识别失败' });
  const saved = store.updateCaptureChat(id, { chatUrl, verified: false, detail: '网页入口已取得，商家名称尚未核对' });
  assert.equal(saved.chatUrl, chatUrl); assert.equal(saved.chatVerified, false);
  assert.equal(saved.chatError, ''); assert.equal(saved.message, '');
  assert.match(saved.chatDetail, /尚未核对/);
  assert.ok(store.exportCsv([saved]).includes('未核对'));
});
