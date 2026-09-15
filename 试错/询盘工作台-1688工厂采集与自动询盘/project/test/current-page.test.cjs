const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { FactoryAdapter } = require('../src/adapter.cjs');

const SEARCH = 'https://s.1688.com/company/pc/factory_search.htm';
const NAME = '杭州示例文具有限公司';
const FACTORY = 'https://sale.1688.com/factory/card.html?memberId=b2b-fixture-1';
const FACTORY2 = 'https://sale.1688.com/factory/card.html?memberId=b2b-fixture-2';
const CHAT = 'https://air.1688.com/app/ocms-fusion-components-1688/def_cbu_web_im/index.html?touid=cnalichn-real-dom-account&siteid=cnalichn';
const MERCHANT = { merchantName: NAME, memberId: 'b2b-fixture-1', factoryUrl: FACTORY };
let pageId = 0;

function fixture(t, html, url = SEARCH) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close());
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 20, x: 20, y: 20, width: 600, height: 400 });
  dom.window.document.elementFromPoint = () => null;
  const commands = [];
  const page = {
    id: ++pageId, isDestroyed: () => false, getURL: () => dom.window.location.href,
    loadURL: async () => { throw new Error('unexpected page navigation'); },
    debugger: { isAttached: () => true, sendCommand: async (method, params) => {
      commands.push({ method, params });
      assert.equal(method, 'Runtime.evaluate', 'read-only fixture must not receive input or editor commands');
      return { result: { value: JSON.parse(JSON.stringify(dom.window.eval(params.expression))) } };
    } }
  };
  return { dom, page, commands };
}
function listing(extra = '') {
  return `<main><div class="filter-tag">浙江 ×</div><div class="filter-tag">金华 ×</div><input value="按动笔"><article><a class="company-name" href="${FACTORY}">${NAME}</a><span class="location">浙江 杭州</span>${extra}</article><article><a href="${FACTORY2}">义乌示例文具有限公司</a></article></main>`;
}
function captureAdapter(page, oldPage) {
  const forbidden = () => { throw new Error('capture must not navigate, focus, paginate or enumerate other windows'); };
  const browser = { getPage: () => page, pages: forbidden, navigate: forbidden, navigateNew: forbidden, focusPage: forbidden, show: forbidden };
  const adapter = new FactoryAdapter(browser);
  adapter.searchPage = oldPage;
  adapter.search = forbidden; adapter.nextPage = forbidden; adapter.sendMessage = forbidden;
  return { adapter, browser };
}

test('current-page capture reads only the active list once and preserves observed regions and filters', async t => {
  const current = fixture(t, listing(), `${SEARCH}?province=%E6%B5%99%E6%B1%9F&city=%E9%87%91%E5%8D%8E&page=2`);
  const old = fixture(t, '<p>older search page</p>');
  const { adapter } = captureAdapter(current.page, old.page);
  const before = current.dom.window.document.documentElement.outerHTML;
  const result = await adapter.collectCurrentPage();
  assert.equal(result.sourceUrl, current.page.getURL());
  assert.equal(result.scope, 'current_page');
  assert.equal(result.filtersVerified, false);
  assert.equal(Number.isNaN(Date.parse(result.capturedAt)), false);
  assert.deepEqual(result.selection, { selected: ['浙江 ×', '金华 ×'], keywords: ['按动笔'] });
  assert.equal(result.merchants.length, 2);
  assert.equal(result.merchants[0].region, '浙江 杭州');
  assert.equal(result.merchants[1].region, '', 'query city must not fill an absent merchant region');
  assert.equal(result.merchants.every(item => item.chatVerified === false), true);
  assert.equal(result.merchants.some(item => Object.hasOwn(item, 'chatUrl')), false, 'memberId must never be converted to a chat URL');
  assert.equal(current.commands.length, 1);
  assert.match(current.commands[0].params.expression, /\["captureCurrentPage"\]/);
  assert.equal(old.commands.length, 0);
  assert.equal(current.dom.window.document.documentElement.outerHTML, before);
});

test('an observed chat link is retained but is not marked as recipient-verified', async t => {
  const current = fixture(t, listing(`<a href="${CHAT}">在线沟通</a>`));
  const result = await captureAdapter(current.page).adapter.collectCurrentPage();
  assert.equal(result.merchants[0].chatUrl, CHAT);
  assert.equal(result.merchants[0].chatVerified, false);
  assert.equal(Object.hasOwn(result.merchants[1], 'chatUrl'), false);
});

test('one merchant cannot absorb page-level region filters or unrelated chat links', async t => {
  for (const wrapper of ['main', 'div']) {
    const current = fixture(t, `<${wrapper}><div class="region">金华</div><a href="${CHAT}">其他在线客服</a><article><a href="${FACTORY}">${NAME}</a></article></${wrapper}>`);
    const result = await captureAdapter(current.page).adapter.collectCurrentPage();
    assert.equal(result.merchants[0].region, '');
    assert.equal(Object.hasOwn(result.merchants[0], 'chatUrl'), false);
  }
});

test('capture never falls back to an older list when no page or a different active page is selected', async t => {
  const old = fixture(t, listing());
  await assert.rejects(captureAdapter(null, old.page).adapter.collectCurrentPage(), /先打开内置浏览器/);
  const active = fixture(t, '<h1>1688 首页</h1>', 'https://www.1688.com/');
  await assert.rejects(captureAdapter(active.page, old.page).adapter.collectCurrentPage(), /不是 1688 找工厂列表页/);
  assert.equal(old.commands.length, 0);
  assert.equal(active.commands.length, 0);
});

test('capture discards data when the page URL changes during evaluation', async t => {
  const current = fixture(t, listing());
  const { adapter } = captureAdapter(current.page);
  const original = current.page.debugger.sendCommand;
  current.page.debugger.sendCommand = async (...args) => {
    const result = await original(...args);
    current.dom.reconfigure({ url: `${SEARCH}?page=2` });
    return result;
  };
  await assert.rejects(adapter.collectCurrentPage(), /发生跳转.*结果未保存/);
});

test('capture discards data when the user changes the active browser window', async t => {
  const current = fixture(t, listing()); const other = fixture(t, listing());
  const { adapter, browser } = captureAdapter(current.page);
  const original = current.page.debugger.sendCommand;
  current.page.debugger.sendCommand = async (...args) => { const result = await original(...args); browser.getPage = () => other.page; return result; };
  await assert.rejects(adapter.collectCurrentPage(), /切换了窗口/);
  assert.equal(other.commands.length, 0);
});

test('capture rejects a mismatched document URL even if the browser URL appears unchanged', async t => {
  const current = fixture(t, listing());
  const { adapter } = captureAdapter(current.page);
  const original = current.page.debugger.sendCommand;
  current.page.debugger.sendCommand = async (...args) => {
    const result = await original(...args); result.result.value.sourceUrl = `${SEARCH}?page=3`; return result;
  };
  await assert.rejects(adapter.collectCurrentPage(), /结果未保存/);
});

test('visible login and verification gates prevent current-page collection', async t => {
  for (const [html, code] of [
    ['<iframe src="https://login.1688.com/member/signin.htm"></iframe>', 'NEEDS_LOGIN'],
    ['<div role="dialog"><h2>账号登录</h2><input type="password"></div>', 'NEEDS_LOGIN'],
    ['<div id="nc_1_wrapper">请拖动滑块</div>', 'VERIFICATION'],
    ['<iframe src="https://error.taobao.com/tbpc/error.html"></iframe>', 'NEEDS_LOGIN']
  ]) {
    const current = fixture(t, listing() + html);
    await assert.rejects(captureAdapter(current.page).adapter.collectCurrentPage(), { code });
    assert.equal(current.commands.length, 1);
  }
  const hidden = fixture(t, listing() + '<div role="dialog" hidden>账号登录</div>');
  assert.equal((await captureAdapter(hidden.page).adapter.collectCurrentPage()).merchants.length, 2);
});

test('missing or untrusted factory links yield a clear empty-list error without inventing merchants', async t => {
  for (const html of [
    '<main>列表正在加载</main>',
    `<article data-member-id="b2b-fixture-1"><h2>${NAME}</h2></article>`,
    `<article><a href="https://sale.1688.com.evil.test/factory/card.html?memberId=x">${NAME}</a></article>`
  ]) {
    const current = fixture(t, html);
    await assert.rejects(captureAdapter(current.page).adapter.collectCurrentPage(), /完整商家名称和真实工厂链接/);
  }
});

function chatHtml(name = NAME) {
  return `<aside><h3>您正在沟通的商家</h3><div><span>${name}</span></div></aside><textarea placeholder="请输入消息">保留的手动草稿</textarea><button>发送</button>`;
}
function resolver(t, { contact = `<a href="${CHAT}">在线沟通</a>`, chatName = NAME } = {}) {
  const factory = fixture(t, `<h1>${NAME}</h1>${contact}`, FACTORY);
  const chat = fixture(t, chatHtml(chatName), CHAT);
  const navigation = []; const pages = [];
  const browser = {
    navigateNew: async url => {
      navigation.push(url);
      const target = url === FACTORY ? factory.page : url === CHAT ? chat.page : null;
      assert.ok(target, 'resolver must only follow the actual DOM factory and chat URLs');
      if (!pages.includes(target)) pages.push(target);
      return target;
    },
    focusPage() {}, pages: () => pages
  };
  const adapter = new FactoryAdapter(browser, { timeout: 1 });
  adapter.sendMessage = () => { throw new Error('chat-link resolution must never send'); };
  return { adapter, browser, factory, chat, navigation, pages };
}

test('chat-link resolution follows actual factory contact href and verifies the merchant without touching the editor', async t => {
  const { adapter, factory, chat, navigation } = resolver(t);
  const before = chat.dom.window.document.documentElement.outerHTML;
  const result = await adapter.resolveChatLink(MERCHANT);
  assert.deepEqual(result, { chatUrl: CHAT, verified: true });
  assert.deepEqual(navigation, [FACTORY, CHAT]);
  assert.equal(factory.commands.concat(chat.commands).every(command => command.method === 'Runtime.evaluate'), true);
  assert.equal(chat.commands.some(command => /\["(?:composer|outgoing|sendButton)"\]/.test(command.params.expression)), false);
  assert.equal(chat.dom.window.document.documentElement.outerHTML, before);
  assert.equal(chat.dom.window.document.querySelector('textarea').value, '保留的手动草稿');
});

test('an already observed chat URL still requires full recipient verification', async t => {
  const { adapter, navigation } = resolver(t, { chatName: '另一个示例文具有限公司' });
  await assert.rejects(adapter.resolveChatLink({ ...MERCHANT, chatUrl: CHAT, chatVerified: false }), { code: 'RECIPIENT_UNVERIFIED' });
  assert.deepEqual(navigation, [CHAT]);
});

test('read-only link lookup preserves an observed chat URL when the recipient name has not loaded', async t => {
  const { adapter, chat } = resolver(t);
  chat.dom.window.document.querySelector('aside').innerHTML = '<h3>您正在沟通的商家</h3><span>资料加载中</span>';
  const draft = chat.dom.window.document.querySelector('textarea').value;
  const result = await adapter.resolveChatLink(MERCHANT);
  assert.equal(result.chatUrl, CHAT);
  assert.equal(result.verified, false);
  assert.match(result.detail, /尚未识别到完整商家名称/);
  assert.equal(chat.dom.window.document.querySelector('textarea').value, draft);
  assert.equal(chat.commands.every(command => command.method === 'Runtime.evaluate'), true);
});

test('strict task chat opening still blocks when only an unverified link is available', async t => {
  const { adapter, chat } = resolver(t);
  chat.dom.window.document.querySelector('aside').innerHTML = '<h3>您正在沟通的商家</h3><span>资料加载中</span>';
  await assert.rejects(adapter.openChat(MERCHANT), { code: 'RECIPIENT_UNVERIFIED' });
  assert.equal(adapter.recipient, null);
});

test('link resolver recognizes a plain company span cross-checked with the factory document title', async t => {
  const { adapter, factory } = resolver(t);
  factory.dom.window.document.title = `${NAME}-企业介绍`;
  const heading = factory.dom.window.document.querySelector('h1');
  const label = factory.dom.window.document.createElement('span'); label.textContent = NAME; heading.replaceWith(label);
  assert.deepEqual(await adapter.resolveChatLink(MERCHANT), { chatUrl: CHAT, verified: true });
});

test('a verified off-screen contact is scrolled into view then read again before clicking', async t => {
  const { adapter, factory, chat, pages } = resolver(t, { contact: '<button>在线沟通</button>' });
  adapter.timeout = 1000;
  let scrolled = false; let clicks = 0;
  factory.dom.window.document.querySelector('button').getBoundingClientRect = () => ({ x: 20, y: scrolled ? 20 : 2000, top: scrolled ? 20 : 2000, width: 200, height: 40 });
  const original = factory.page.debugger.sendCommand;
  factory.page.debugger.sendCommand = async (method, params) => {
    if (method === 'Runtime.evaluate') return original(method, params);
    factory.commands.push({ method, params });
    if (method === 'DOM.getDocument') return { root: { nodeId: 1 } };
    if (method === 'DOM.querySelector') { assert.equal(factory.dom.window.document.querySelector(params.selector)?.textContent, '在线沟通'); return { nodeId: 2 }; }
    if (method === 'DOM.scrollIntoViewIfNeeded') { assert.equal(params.nodeId, 2); scrolled = true; return {}; }
    if (method === 'Input.dispatchMouseEvent') { assert.equal(scrolled, true); if (params.type === 'mouseReleased') { clicks++; pages.push(chat.page); } return {}; }
    throw new Error(`Unexpected CDP operation: ${method}`);
  };
  assert.deepEqual(await adapter.resolveChatLink(MERCHANT), { chatUrl: CHAT, verified: true });
  assert.equal(clicks, 1);
  assert.equal(factory.commands.filter(command => command.method === 'DOM.scrollIntoViewIfNeeded').length, 1);
  assert.equal(chat.dom.window.document.querySelector('textarea').value, '保留的手动草稿');
});

test('missing contact never falls back to guessing touid from memberId', async t => {
  const { adapter, navigation } = resolver(t, { contact: '<p>本页没有在线沟通入口</p>' });
  await assert.rejects(adapter.resolveChatLink(MERCHANT), { code: 'RECIPIENT_UNVERIFIED' });
  assert.deepEqual(navigation, [FACTORY]);
});

test('an off-screen contact inside open shadow roots is scrolled then re-read before one click', async t => {
  const { adapter, factory, chat, pages } = resolver(t, { contact: '<factory-contact></factory-contact>' });
  adapter.timeout = 1000;
  const host = factory.dom.window.document.querySelector('factory-contact');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<contact-action></contact-action>';
  const nested = shadow.querySelector('contact-action').attachShadow({ mode: 'open' });
  nested.innerHTML = '<button><img alt="在线沟通"></button>';
  const button = nested.querySelector('button');
  let scrolled = false; let clicks = 0; let rereads = 0;
  button.getBoundingClientRect = () => ({ x: 20, y: scrolled ? 30 : 2000, top: scrolled ? 30 : 2000, width: 200, height: 40 });
  const original = factory.page.debugger.sendCommand;
  factory.page.debugger.sendCommand = async (method, params) => {
    if (method === 'Runtime.evaluate' && params.returnByValue !== false) {
      if (scrolled && /\["contact"\]/.test(params.expression)) rereads++;
      return original(method, params);
    }
    factory.commands.push({ method, params });
    if (method === 'Runtime.evaluate') { assert.equal(factory.dom.window.eval(params.expression), button); return { result: { objectId: 'local-shadow-button' } }; }
    if (method === 'DOM.scrollIntoViewIfNeeded') { assert.equal(params.objectId, 'local-shadow-button'); scrolled = true; return {}; }
    if (method === 'Runtime.releaseObject') { assert.equal(params.objectId, 'local-shadow-button'); return {}; }
    if (method === 'Input.dispatchMouseEvent') {
      assert.ok(rereads > 0); assert.equal(params.y, 50);
      if (params.type === 'mouseReleased') { clicks++; pages.push(chat.page); }
      return {};
    }
    throw new Error(`Unexpected CDP operation: ${method}`);
  };
  assert.deepEqual(await adapter.resolveChatLink(MERCHANT), { chatUrl: CHAT, verified: true });
  assert.equal(clicks, 1);
  assert.equal(factory.commands.filter(command => command.method === 'Runtime.releaseObject').length, 1);
  assert.equal(chat.dom.window.document.querySelector('textarea').value, '保留的手动草稿');
});

test('scrolling a discovered contact never permits clicking after the factory identity changes', async t => {
  const { adapter, factory } = resolver(t, { contact: '<factory-contact></factory-contact>' });
  adapter.timeout = 600;
  const shadow = factory.dom.window.document.querySelector('factory-contact').attachShadow({ mode: 'open' });
  shadow.innerHTML = '<button>在线沟通</button>';
  const button = shadow.querySelector('button');
  button.getBoundingClientRect = () => ({ x: 20, y: 2000, top: 2000, width: 200, height: 40 });
  const original = factory.page.debugger.sendCommand;
  factory.page.debugger.sendCommand = async (method, params) => {
    if (method === 'Runtime.evaluate' && params.returnByValue !== false) return original(method, params);
    factory.commands.push({ method, params });
    if (method === 'Runtime.evaluate') { assert.equal(factory.dom.window.eval(params.expression), button); return { result: { objectId: 'local-shadow-button' } }; }
    if (method === 'DOM.scrollIntoViewIfNeeded') { factory.dom.window.document.querySelector('h1').textContent = '另一个示例文具有限公司'; return {}; }
    if (method === 'Runtime.releaseObject') return {};
    throw new Error(`must not click after factory changed: ${method}`);
  };
  await assert.rejects(adapter.resolveChatLink(MERCHANT), { code: 'RECIPIENT_UNVERIFIED' });
  assert.equal(factory.commands.some(command => command.method === 'Input.dispatchMouseEvent'), false);
  assert.equal(factory.commands.filter(command => command.method === 'Runtime.releaseObject').length, 1);
});

test('inconsistent merchant identities are rejected before opening any page', async t => {
  const { adapter, navigation } = resolver(t);
  await assert.rejects(adapter.resolveChatLink({ ...MERCHANT, memberId: 'different-id' }), { code: 'RECIPIENT_UNVERIFIED' });
  assert.deepEqual(navigation, []);
});

test('a button contact may open an observed popup but never receives editor input', async t => {
  const { adapter, factory, chat, navigation, pages } = resolver(t, { contact: '<button>在线沟通</button>' });
  const original = factory.page.debugger.sendCommand;
  factory.page.debugger.sendCommand = async (method, params) => {
    if (method !== 'Input.dispatchMouseEvent') return original(method, params);
    factory.commands.push({ method, params });
    if (params.type === 'mouseReleased') pages.push(chat.page);
    return {};
  };
  assert.deepEqual(await adapter.resolveChatLink(MERCHANT), { chatUrl: CHAT, verified: true });
  assert.deepEqual(navigation, [FACTORY]);
  assert.equal(chat.commands.every(command => command.method === 'Runtime.evaluate'), true);
  assert.equal(chat.dom.window.document.querySelector('textarea').value, '保留的手动草稿');
});

test('chat verification rejects navigation during the recipient read', async t => {
  const { adapter, chat } = resolver(t);
  const original = chat.page.debugger.sendCommand;
  chat.page.debugger.sendCommand = async (method, params) => {
    const result = await original(method, params);
    if (/\["chatContext"\]/.test(params.expression)) chat.dom.reconfigure({ url: CHAT.replace('cnalichn-real-dom-account', 'different-recipient') });
    return result;
  };
  await assert.rejects(adapter.resolveChatLink(MERCHANT), /核对聊天对象期间页面发生跳转/);
});

test('successive read-only link verifications preserve prior factory/chat windows and manual drafts', async t => {
  const nameB = '义乌第二示例文具有限公司';
  const chatBUrl = CHAT.replace('cnalichn-real-dom-account', 'cnalichn-second-dom-account');
  const factoryA = fixture(t, `<h1>${NAME}</h1><a href="${CHAT}">在线沟通</a>`, FACTORY);
  const chatA = fixture(t, chatHtml(), CHAT);
  const factoryB = fixture(t, `<h1>${nameB}</h1><a href="${chatBUrl}">在线沟通</a>`, FACTORY2);
  const chatB = fixture(t, chatHtml(nameB), chatBUrl);
  const available = new Map([[FACTORY, factoryA.page], [CHAT, chatA.page], [FACTORY2, factoryB.page], [chatBUrl, chatB.page]]);
  const opened = []; const navigation = []; const reloaded = []; const closed = [];
  for (const item of [factoryA, chatA, factoryB, chatB]) item.page.loadURL = async url => { reloaded.push({ page: item.page.id, url }); throw new Error('a previous window must not be reused'); };
  const browser = {
    navigateNew: async url => {
      const page = available.get(url); assert.ok(page);
      navigation.push(url); opened.push(page); return page;
    },
    focusPage() {}, pages: () => opened,
    closePage: page => { closed.push(page.id); throw new Error('a previous window must not be closed'); }
  };
  const adapter = new FactoryAdapter(browser, { timeout: 1 });
  assert.deepEqual(await adapter.resolveChatLink(MERCHANT), { chatUrl: CHAT, verified: true });
  chatA.dom.window.document.querySelector('textarea').value = '核对 A 后手动写下，尚未发送的草稿';
  const before = chatA.dom.window.document.documentElement.outerHTML;
  const commandCount = chatA.commands.length;
  assert.deepEqual(await adapter.resolveChatLink({ merchantName: nameB, memberId: 'b2b-fixture-2', factoryUrl: FACTORY2 }), { chatUrl: chatBUrl, verified: true });
  assert.deepEqual(navigation, [FACTORY, CHAT, FACTORY2, chatBUrl]);
  assert.equal(opened.length, 4);
  assert.deepEqual(reloaded, []);
  assert.deepEqual(closed, []);
  assert.equal(chatA.commands.length, commandCount, 'the earlier chat must not be inspected or mutated again');
  assert.equal(chatA.dom.window.document.querySelector('textarea').value, '核对 A 后手动写下，尚未发送的草稿');
  assert.equal(chatA.dom.window.document.documentElement.outerHTML, before);
  assert.equal(adapter.factoryPage, null, 'read-only lookups must not replace task-owned navigation slots');
  assert.equal(adapter.chatPage, null);
  assert.equal(adapter.recipient, null);
});

test('a contact popup on a non-chat verification URL reveals that popup without touching any editor', async t => {
  const { adapter, browser, factory, chat, navigation, pages } = resolver(t, { contact: '<button>在线沟通</button>' });
  const challenge = fixture(t, '<div id="nc_1_wrapper">请拖动滑块完成安全验证</div><input value="保留的验证输入">', 'https://punish.1688.com/verify');
  const shown = [];
  browser.showForAttention = page => shown.push(page);
  const chatBefore = chat.dom.window.document.documentElement.outerHTML;
  const challengeBefore = challenge.dom.window.document.documentElement.outerHTML;
  const original = factory.page.debugger.sendCommand;
  factory.page.debugger.sendCommand = async (method, params) => {
    if (method !== 'Input.dispatchMouseEvent') return original(method, params);
    factory.commands.push({ method, params });
    if (params.type === 'mouseReleased') pages.push(challenge.page);
    return {};
  };

  await assert.rejects(adapter.resolveChatLink(MERCHANT), error => {
    assert.equal(error.code, 'VERIFICATION');
    assert.equal(error.page, challenge.page);
    return true;
  });
  assert.deepEqual(shown, [challenge.page], 'the verification child, rather than the factory parent, must be shown');
  assert.deepEqual(navigation, [FACTORY]);
  assert.equal(challenge.commands.length, 1);
  assert.match(challenge.commands[0].params.expression, /\["gate"\]/);
  assert.equal(challenge.commands[0].method, 'Runtime.evaluate');
  assert.equal(challenge.dom.window.document.documentElement.outerHTML, challengeBefore);
  assert.equal(challenge.dom.window.document.querySelector('input').value, '保留的验证输入');
  assert.equal(chat.commands.length, 0, 'the unopened chat and its editor must not be inspected or mutated');
  assert.equal(chat.dom.window.document.documentElement.outerHTML, chatBefore);
  assert.equal(chat.dom.window.document.querySelector('textarea').value, '保留的手动草稿');
});
