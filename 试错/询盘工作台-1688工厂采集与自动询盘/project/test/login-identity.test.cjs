const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { readLoginIdentity } = require('../src/login-identity.cjs');

const SEARCH = 'https://s.1688.com/company/pc/factory_search.htm';
const script = `(${readLoginIdentity.toString()})()`;
function fixture(t, html, url = SEARCH) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
    return { top: Number(this.dataset.top || 20), y: Number(this.dataset.top || 20), x: 20, width: Number(this.dataset.width || 600), height: Number(this.dataset.height || 40) };
  };
  t.after(() => dom.window.close());
  return dom;
}
const read = dom => JSON.parse(JSON.stringify(dom.window.eval(script)));
const header = account => `<header><span class="user-nick">${account}</span></header>`;

test('serialized identity reader is self-contained and reads known account containers without DOM writes', t => {
  for (const html of [header('tb123456789'), '<div class="loginInfo"><span class="member-value">文具采购员</span></div>', '<div data-account-name="采购账号甲">当前账号</div>']) {
    const dom = fixture(t, html);
    const before = dom.window.document.documentElement.outerHTML;
    const state = read(dom);
    assert.equal(state.status, 'logged_in');
    assert.equal(state.loggedIn, true);
    assert.ok(state.evidence.includes('account_container'));
    assert.equal(dom.window.document.documentElement.outerHTML, before);
  }
});

test('factory-style unclassified top navigation recognizes truncated tb names with icon children', t => {
  const html = '<div class="generated-layout"><a>手机阿里</a><a class="generated-account"><span>tb41679990...</span><svg><text>图标</text></svg><span>⌄</span></a><a>消息</a><a>1688首页</a><a>我的阿里</a></div>';
  const state = read(fixture(t, html));
  assert.equal(state.loggedIn, true);
  assert.equal(state.account, 'tb41679990...');
  assert.deepEqual(state.evidence, ['top_navigation_account']);
});

test('top navigation accepts a complete tb account in a nested anchor', t => {
  const state = read(fixture(t, '<div class="site-nav"><a><span>tb123456789</span><i aria-hidden="true">▼</i></a><a>我的阿里</a></div>'));
  assert.equal(state.loggedIn, true);
  assert.equal(state.account, 'tb123456789');
});

test('top greetings recognize custom nicknames in text and separate inline elements', t => {
  for (const html of [
    '<header>您好，采购小王</header>',
    '<nav class="top-nav"><span>欢迎回来，文具采购号！</span></nav>',
    '<div id="alibar">您好，<a>中文昵称 01</a><a>退出登录</a></div>',
    '<header><span>采购小王，您好！</span></header>',
  ]) {
    const state = read(fixture(t, html));
    assert.equal(state.status, 'logged_in', html);
    assert.ok(state.evidence.includes('top_greeting'), html);
    assert.doesNotMatch(state.account, /退出|您好|欢迎/, html);
  }
});

test('generic welcome and account-menu labels are not nicknames', t => {
  for (const html of [
    '<header>欢迎来到1688</header>',
    '<header>欢迎，游客</header>',
    '<header>欢迎，来到1688</header>',
    '<header>您好，尊敬的用户</header>',
    '<header>您好，请登录</header>',
    '<header><span class="user-name">我的阿里</span></header>',
    '<header><span class="user-name">账号管理</span></header>',
    '<header><span class="user-nick">undefined</span></header>',
    '<header><span class="user-name">头像</span></header>',
  ]) assert.equal(read(fixture(t, html)).loggedIn, false, html);
});

test('a visible actionable logout in the account header is positive even without a nickname', t => {
  assert.deepEqual(read(fixture(t, '<header><a>退出登录</a></header>')).evidence, ['logout_control']);
  assert.equal(read(fixture(t, '<div class="login-info"><button>安全退出</button></div>')).loggedIn, true);
  assert.equal(read(fixture(t, '<a href="https://login.1688.com/member/logout.htm">退出</a>')).loggedIn, true);
  assert.equal(read(fixture(t, '<main><p>退出登录</p><button>退出</button></main>')).loggedIn, false);
});

test('visible login controls override stale nickname and logout evidence', t => {
  for (const label of ['登录', '请登录', '立即登录', '账号登录', '登录 / 注册']) {
    const state = read(fixture(t, `${header('tb123456789')}<a>${label}</a><header><button>退出登录</button></header>`));
    assert.equal(state.status, 'logged_out', label);
    assert.equal(state.loggedIn, false);
    assert.equal(state.account, '');
    assert.equal(state.code, 'NEEDS_LOGIN');
    assert.deepEqual(state.evidence, ['login_control']);
  }
});

test('hidden account menus, hidden login links and zero-size nicknames do not create false evidence', t => {
  for (const hidden of ['hidden', 'style="display:none"', 'style="visibility:hidden"', 'style="opacity:0"', 'aria-hidden="true"']) {
    assert.equal(read(fixture(t, `<header ${hidden}><span class="user-nick">tb123456789</span><a>退出登录</a></header>`)).loggedIn, false);
    assert.equal(read(fixture(t, `${header('tb123456789')}<header ${hidden}><a>登录</a></header>`)).loggedIn, true);
  }
  const dom = fixture(t, header('tb123456789'));
  dom.window.document.querySelector('span').getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, width: 0, height: 0 });
  assert.equal(read(dom).loggedIn, false);
});

test('known header containers still work when scrolled above the viewport', t => {
  const state = read(fixture(t, '<header data-top="-300"><span class="user-nick" data-top="-300">采购用户甲</span></header>'));
  assert.equal(state.loggedIn, true);
});

test('body accounts, product/review text and collection availability never prove login', t => {
  for (const html of [
    '<span>tb123456789</span>',
    '<main><div>欢迎，采购小王</div></main>',
    '<article><header><span class="user-nick">tb123456789</span></header><a>退出登录</a></article>',
    '<div class="review-list"><span data-account-name="tb123456789">评论人</span></div>',
    '<div class="message-list"><header>您好，采购小王</header></div>',
    '<main><a href="https://sale.1688.com/factory/card.html?memberId=fixture">杭州示例文具有限公司</a></main>',
    '<div data-height="500"><span>手机阿里 我的阿里</span><a>tb123456789</a></div>',
    '<div><span>手机阿里</span><a data-top="500">tb123456789</a><span>我的阿里</span></div>',
  ]) {
    const state = read(fixture(t, html));
    assert.equal(state.status, 'unknown', html);
    assert.equal(state.loggedIn, false, html);
  }
});

test('login dialogs cannot contribute account or logout identity', t => {
  assert.equal(read(fixture(t, `<div role="dialog">${header('tb123456789')}<a>退出登录</a></div>`)).loggedIn, false);
});

test('foreign, credentialed and HTTP pages never authenticate a 1688 session', t => {
  for (const url of ['https://www.taobao.com/', 'https://error.taobao.com/tbpc/error.html', 'https://1688.com.evil.test/', 'http://www.1688.com/', 'https://user:pass@www.1688.com/']) {
    const state = read(fixture(t, header('tb123456789'), url));
    assert.equal(state.status, 'unknown', url);
    assert.equal(state.loggedIn, false);
    assert.equal(state.account, '');
    assert.deepEqual(state.evidence, ['unsupported_context']);
  }
});

test('even a same-origin child frame with a nickname cannot authenticate the outer page', t => {
  const dom = fixture(t, '<iframe src="about:blank"></iframe>');
  const child = dom.window.document.querySelector('iframe').contentWindow;
  child.document.open(); child.document.write(header('tb123456789')); child.document.close();
  const state = JSON.parse(JSON.stringify(child.eval(script)));
  assert.equal(state.loggedIn, false);
  assert.deepEqual(state.evidence, ['unsupported_context']);
});

test('auth endpoints remain explicitly logged out until a normal 1688 page returns', t => {
  for (const url of ['https://login.1688.com/member/signin.htm', 'https://passport.1688.com/', 'https://www.1688.com/oauth/authorize']) {
    const state = read(fixture(t, header('tb123456789'), url));
    assert.equal(state.status, 'logged_out', url);
    assert.deepEqual(state.evidence, ['auth_page']);
  }
});

test('compatible truncated/full nicknames agree, while conflicting current identities remain unknown', t => {
  const matched = read(fixture(t, '<header><span class="user-nick">tb123456...</span><span class="user-name">tb123456789</span></header>'));
  assert.equal(matched.loggedIn, true);
  assert.equal(matched.account, 'tb123456789');
  const conflict = read(fixture(t, '<header><span class="user-nick">采购甲</span><span class="user-name">采购乙</span></header>'));
  assert.equal(conflict.status, 'unknown');
  assert.deepEqual(conflict.evidence, ['conflicting_accounts']);
});

test('identity signals never inspect cookies/storage or include credentials or raw markup', t => {
  const dom = fixture(t, '<header><span class="user-name">采购用户</span></header>');
  Object.defineProperty(dom.window.document, 'cookie', { get() { throw new Error('must not inspect cookies'); } });
  Object.defineProperty(dom.window, 'localStorage', { get() { throw new Error('must not inspect storage'); } });
  const state = read(dom);
  assert.equal(state.loggedIn, true);
  assert.deepEqual(state.evidence, ['account_container']);
  assert.doesNotMatch(JSON.stringify(state), /https?:|<header>|cookie|token|secret/i);
});
