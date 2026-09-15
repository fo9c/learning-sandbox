'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store, canonicalUrl } = require('../src/store.cjs');

function createStore(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inquiry-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return new Store(dir);
}

test('atomic persistence survives reload and snapshot mutations are isolated', t => {
  const store = createStore(t);
  const record = store.addRecord({ merchantName: '杭州工厂', memberId: 'b2b-1', status: 'sent', message: '你好' });
  store.updateRecord(record.id, { detail: '页面确认' });
  const snapshot = store.snapshot();
  snapshot.records[0].status = 'failed';
  assert.equal(store.snapshot().records[0].status, 'sent');
  const reloaded = new Store(store.dataDir);
  assert.equal(reloaded.snapshot().records[0].detail, '页面确认');
  assert.deepEqual(fs.readdirSync(store.dataDir), ['state.json']);
  assert.equal(fs.statSync(store.file).mode & 0o777, 0o600);
});

test('interrupted sends become unconfirmed and remain deduplicated after reload', t => {
  const store = createStore(t);
  store.setTask({ id: 'old-task', status: 'running', processed: 1 });
  store.addRecord({ taskId: 'old-task', memberId: 'supplier-1', factoryUrl: 'https://sale.1688.com/factory/card.html?memberId=supplier-1', status: 'sending' });
  const reloaded = new Store(store.dataDir);
  assert.equal(reloaded.snapshot().records[0].status, 'unconfirmed');
  assert.equal(reloaded.snapshot().task.status, 'stopped');
  assert.equal(reloaded.snapshot().task.processed, 1);
  assert.equal(reloaded.snapshot().task.unconfirmed, 1);
  assert.equal(reloaded.isContacted({ memberId: 'supplier-1' }), true);
  assert.equal(reloaded.findContactRecord({ memberId: 'supplier-1' }, ['unconfirmed']).status, 'unconfirmed');
});

test('dedupe supports member IDs and ignores known URL tracking parameters', t => {
  const store = createStore(t);
  store.addRecord({ factoryUrl: 'https://sale.1688.com/factory/card.html?memberId=a&spm=old#about', status: 'sent' });
  assert.equal(store.isContacted({ factoryUrl: 'https://sale.1688.com/factory/card.html?spm=new&memberId=a' }), true);
  assert.equal(store.isContacted({ factoryUrl: 'https://sale.1688.com/factory/card.html?memberId=b' }), false);
  store.addRecord({ memberId: 'm1', status: 'collected' });
  assert.equal(store.isContacted({ memberId: 'm1' }), false);
  assert.equal(canonicalUrl('invalid-url'), 'invalid-url');
});

test('CSV preserves Unicode and escapes formulas, multiline fields and quotes', t => {
  const store = createStore(t);
  store.addRecord({ merchantName: '=HYPERLINK("https://bad.test")', memberId: '+123', region: '\t公式', message: '你好,"商家"\n第二行', status: 'sent' });
  const csv = store.exportCsv();
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  assert.ok(csv.includes('"\'=HYPERLINK(""https://bad.test"")"'));
  assert.ok(csv.includes('"\'+123"'));
  assert.ok(csv.includes('"\'\t公式"'));
  assert.ok(csv.includes('"你好,""商家""\n第二行"'));
  assert.ok(csv.includes('已发送'));
});

test('corrupt history blocks startup instead of silently losing dedupe data', t => {
  const store = createStore(t);
  fs.writeFileSync(store.file, '{invalid');
  assert.throws(() => new Store(store.dataDir), /避免重复发送/);
});

test('template validation is atomic and accepts 500 Unicode codepoints', t => {
  const store = createStore(t);
  store.saveTemplates([{ id: 'a', name: 'emoji', message: '😀'.repeat(500) }]);
  assert.throws(() => store.saveTemplates([{ id: 'b', name: 'bad', message: '😀'.repeat(501) }]), /500/);
  assert.equal(store.snapshot().templates[0].id, 'a');
  assert.throws(() => store.saveTemplates([{ id: 'a', name: '1', message: 'a' }, { id: 'a', name: '2', message: 'b' }]), /重复/);
});
