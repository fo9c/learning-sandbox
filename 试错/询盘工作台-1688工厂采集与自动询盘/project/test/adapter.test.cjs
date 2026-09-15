const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { buildScript } = require('../src/dom-scripts.cjs');
const { FactoryAdapter, searchUrl, selectionMatches, isFactoryUrl, isChatUrl, pageSignature } = require('../src/adapter.cjs');

const NAME = '金华示例文具有限公司';
const FACTORY = 'https://sale.1688.com/factory/card.html?memberId=b2b-fixture-1';
const CHAT = 'https://air.1688.com/app/ocms-fusion-components-1688/def_cbu_web_im/index.html?touid=cnalichnfixture&siteid=cnalichn';
const SEARCH = 'https://s.1688.com/company/pc/factory_search.htm';
const merchant = { merchantName: NAME, memberId: 'b2b-fixture-1', factoryUrl: FACTORY };
function fixture(html, url = SEARCH) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ x: 20, y: 20, width: 120, height: 30 });
  dom.window.document.elementFromPoint = () => null;
  return dom;
}
function read(dom, operation, args) { return JSON.parse(JSON.stringify(dom.window.eval(buildScript(operation, args)))); }
function chatHtml(extra = '') { return `<header><span class="user-nick">tb123456789</span></header><aside><h3>您正在沟通的商家</h3><div><span>${NAME}</span></div></aside><section class="messages">${extra}</section><textarea placeholder="请输入消息，按Enter键 或 点击发送按钮发送"></textarea><button>发送</button>`; }

test('factory/chat URL trust rejects lookalike hosts, credentials, missing recipient and HTTP', () => {
  assert.equal(isFactoryUrl(FACTORY), true); assert.equal(isChatUrl(CHAT), true);
  for (const url of [FACTORY.replace('https:', 'http:'), FACTORY.replace('sale.1688.com', 'sale.1688.com.evil.test'), FACTORY.replace('https://', 'https://u:p@'), FACTORY.replace('?memberId=b2b-fixture-1', '')]) assert.equal(isFactoryUrl(url), false, url);
  for (const url of [CHAT.replace('air.1688.com', 'evil.test'), CHAT.replace('touid=cnalichnfixture', 'touid='), CHAT.replace('https:', 'javascript:'), CHAT.replace('https://', 'https://u@')]) assert.equal(isChatUrl(url), false, url);
});

test('search builds screenshot-supported GBK keyword and UTF-8 region parameters', () => {
  const url = searchUrl({ keyword: '按动笔', province: '浙江', city: '金华' });
  assert.match(url, /keywords=%B0%B4%B6%AF%B1%CA/);
  assert.equal(new URL(url).searchParams.get('province'), '浙江');
  assert.equal(new URL(url).searchParams.get('city'), '金华');
  assert.throws(() => searchUrl({ keyword: '😀' }), { code: 'INVALID_CONFIG' });
});

test('collection keeps a merchant once and rejects unsafe factory links', () => {
  const dom = fixture(`<article><a href="${FACTORY}"><img alt="商品"></a><a class="company-name" href="${FACTORY}">${NAME}</a><span class="location">浙江 金华</span></article><article><a href="https://sale.1688.com.evil.test/factory/card.html?memberId=evil">伪造链接有限公司</a></article><nav class="pagination"><a aria-current="page">2</a></nav>`);
  const data = read(dom, 'collect');
  assert.equal(data.page, 2); assert.equal(data.merchants.length, 1);
  assert.equal(data.merchants[0].merchantName, NAME); assert.equal(data.merchants[0].region, '浙江 金华');
  assert.equal(data.merchants[0].memberId, 'b2b-fixture-1');
});

test('region/keyword readback needs selected chips, not unselected dropdown options', () => {
  const config = { keyword: '按动笔', province: '浙江', city: '金华' };
  const options = fixture('<input value="按动笔"><div>浙江</div><div>金华</div>');
  assert.equal(selectionMatches(read(options, 'selection'), config).valid, false);
  const selected = fixture('<input value="按动笔"><div class="filter-tag">浙江 ×</div><div class="filter-tag">金华 ×</div>');
  assert.equal(selectionMatches(read(selected, 'selection'), config).valid, true);
  assert.equal(selectionMatches(read(selected, 'selection'), { ...config, keyword: '橡皮' }).valid, false);
  assert.equal(selectionMatches({ selected: ['浙江省 ×', '金华市 ×'], keywords: ['按动笔'] }, config).valid, true);
});

test('login reports reliable positive account evidence and visible challenge gates', () => {
  assert.equal(read(fixture('<header><span class="user-nick">tb123456789</span></header>'), 'login').status, 'logged_in');
  assert.equal(read(fixture('<a>请登录</a>'), 'login').status, 'logged_out');
  assert.equal(read(fixture('<header>我的阿里 首页</header><a style="display:none">退出登录</a>'), 'login').status, 'unknown');
  assert.equal(read(fixture('<div id="nc_1_wrapper">请拖动滑块</div>'), 'login').status, 'verification');
  assert.equal(read(fixture('<div id="nc_1_wrapper" style="display:none">请拖动滑块</div>'), 'gate'), null);
});

test('recipient verification requires exact legal company name beside active-merchant label', () => {
  assert.equal(read(fixture(chatHtml(), CHAT), 'chatContext', merchant).verified, true);
  const contactListOnly = fixture(`<div class="contacts">${NAME}</div><aside><h3>您正在沟通的商家</h3><span>另一个示例有限公司</span></aside>`, CHAT);
  assert.equal(read(contactListOnly, 'chatContext', merchant).verified, false);
  assert.equal(read(fixture(chatHtml().replace(NAME, '示例文具'), CHAT), 'chatContext', merchant).verified, false);
  assert.equal(read(fixture(chatHtml(), SEARCH), 'chatContext', merchant).verified, false);
});

test('outgoing evidence excludes editor drafts and identical incoming messages', () => {
  const dom = fixture(chatHtml('<div class="message-item incoming"><span class="message-content">你好</span></div>'), CHAT);
  dom.window.document.querySelector('textarea').value = '你好';
  assert.equal(read(dom, 'outgoing', { message: '你好' }).count, 0);
  const outgoing = dom.window.document.createElement('div'); outgoing.className = 'message-item self'; outgoing.innerHTML = '<span class="message-content">你好</span>';
  dom.window.document.querySelector('.messages').append(outgoing);
  assert.equal(read(dom, 'outgoing', { message: '你好' }).count, 1);
  outgoing.setAttribute('data-status', 'pending'); assert.equal(read(dom, 'outgoing', { message: '你好' }).pending, 1);
  outgoing.setAttribute('data-status', 'failed'); assert.equal(read(dom, 'outgoing', { message: '你好' }).failed, 1);
});

test('pagination distinguishes disabled last page and missing selectors, and ignores fake page-number progress', () => {
  assert.deepEqual(read(fixture('<button disabled>下一页</button>'), 'next'), { available: false, missing: false });
  assert.deepEqual(read(fixture('<div>无按钮</div>'), 'next'), { available: false, missing: true });
  assert.equal(pageSignature({ page: 1, merchants: [merchant] }), pageSignature({ page: 2, merchants: [merchant] }));
});

function fakeAdapter({ existing = '', sentBehavior = 'append', sendTimeout = 250 } = {}) {
  const dom = fixture(chatHtml(existing), CHAT); const commands = [];
  const page = {
    id: 1, isDestroyed: () => false, getURL: () => dom.window.location.href,
    debugger: { isAttached: () => true, sendCommand: async (method, params) => {
      commands.push({ method, params });
      if (method === 'Runtime.evaluate') return { result: { value: dom.window.eval(params.expression) } };
      if (method === 'DOM.getDocument') return { root: { nodeId: 1 } };
      if (method === 'DOM.querySelector') return { nodeId: dom.window.document.querySelector(params.selector) ? 2 : 0 };
      if (method === 'Input.insertText') dom.window.document.querySelector('textarea').value = params.text;
      if (method === 'Input.dispatchMouseEvent' && params.type === 'mouseReleased') {
        if (sentBehavior === 'throw') throw new Error('disconnected during click');
        const editor = dom.window.document.querySelector('textarea');
        if (sentBehavior === 'append') {
          const el = dom.window.document.createElement('div'); el.className = 'message-item self';
          const bubble = dom.window.document.createElement('span'); bubble.className = 'message-content'; bubble.textContent = editor.value; el.append(bubble);
          dom.window.document.querySelector('.messages').append(el); editor.value = '';
        } else if (sentBehavior === 'clear-only') editor.value = '';
      }
      return {};
    } }
  };
  const adapter = new FactoryAdapter({ getPage: () => page }, { sendTimeout });
  adapter.chatPage = page; adapter.recipient = { ...merchant, recipient: 'cnalichnfixture', chatUrl: CHAT };
  return { adapter, dom, commands };
}

test('send refuses a changed recipient before issuing any input commands', async () => {
  const { adapter, commands } = fakeAdapter(); adapter.recipient.recipient = 'different-account';
  await assert.rejects(adapter.sendMessage(merchant, '你好'), { code: 'RECIPIENT_UNVERIFIED' });
  assert.equal(commands.some(item => item.method.startsWith('Input.')), false);
});

test('send preserves an existing unsent draft', async () => {
  const { adapter, dom, commands } = fakeAdapter(); dom.window.document.querySelector('textarea').value = '手动草稿';
  await assert.rejects(adapter.sendMessage(merchant, '你好'), { code: 'SELECTOR_CHANGED' });
  assert.equal(dom.window.document.querySelector('textarea').value, '手动草稿');
  assert.equal(commands.some(item => item.method.startsWith('Input.')), false);
});

test('cleared input plus an old matching outgoing bubble cannot confirm a new send', async () => {
  const { adapter, commands } = fakeAdapter({ existing: '<div class="message-item self"><span class="message-content">你好</span></div>', sentBehavior: 'clear-only' });
  const result = await adapter.sendMessage(merchant, '你好');
  assert.equal(result.status, 'unconfirmed');
  assert.equal(commands.filter(item => item.method === 'Input.dispatchMouseEvent' && item.params.type === 'mouseReleased').length, 1);
});

test('a new settled outgoing bubble and empty editor confirm one local fixture send', async () => {
  const { adapter, commands } = fakeAdapter({ sendTimeout: 2400 });
  const result = await adapter.sendMessage(merchant, '你好');
  assert.equal(result.status, 'sent');
  assert.equal(commands.filter(item => item.method === 'Input.insertText').length, 1);
  assert.equal(commands.filter(item => item.method === 'Input.dispatchMouseEvent' && item.params.type === 'mouseReleased').length, 1);
});

test('a transport failure after clicking is unconfirmed and does not trigger a retry', async () => {
  const { adapter, commands } = fakeAdapter({ sentBehavior: 'throw' });
  const result = await adapter.sendMessage(merchant, '你好');
  assert.equal(result.status, 'unconfirmed');
  assert.equal(commands.filter(item => item.method === 'Input.dispatchMouseEvent' && item.params.type === 'mouseReleased').length, 1);
});
