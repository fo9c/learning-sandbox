const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { buildScript } = require('../src/dom-scripts.cjs');
const { FactoryAdapter } = require('../src/adapter.cjs');

const SEARCH = 'https://s.1688.com/company/pc/factory_search.htm';
const LOGIN_ERROR = 'https://error.taobao.com/tbpc/error.html';
const ACCOUNT = '<header><span class="user-nick">tb123456789</span></header>';
function fixture(t, html, url = SEARCH) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 20, x: 20, y: 20, width: 600, height: 400 });
  t.after(() => dom.window.close());
  return dom;
}
function read(dom, operation = 'login') { return JSON.parse(JSON.stringify(dom.window.eval(buildScript(operation)))); }
function page(dom, id) {
  return {
    id, isDestroyed: () => false, getURL: () => dom.window.location.href,
    debugger: { isAttached: () => true, sendCommand: async (_method, params) => ({ result: { value: dom.window.eval(params.expression) } }) }
  };
}
function adapter(pages, active = pages.at(-1), auth) {
  return new FactoryAdapter({ getPage: () => active, pages: () => pages, getAuthStatus: () => auth });
}

test('Taobao account and error pages never prove the 1688 session', t => {
  for (const url of ['https://www.taobao.com/', 'https://www.taobao.com/error.html', 'https://1688.com.evil.test/']) {
    const result = read(fixture(t, `${ACCOUNT}<h1>抱歉！页面无法访问</h1>`, url));
    assert.equal(result.status, 'unknown', url);
    assert.equal(result.loggedIn, false, url);
  }
  assert.equal(read(fixture(t, ACCOUNT)).status, 'logged_in');
});

test('visible login iframe blocks the outer page even when its account header is stale', t => {
  const dom = fixture(t, `${ACCOUNT}<div role="dialog"><iframe src="https://login.taobao.com/member/login.jhtml"></iframe></div>`);
  const result = read(dom);
  assert.equal(result.status, 'logged_out');
  assert.equal(result.code, 'NEEDS_LOGIN');
  assert.match(result.detail, /官网完成登录/);
  assert.equal(read(dom, 'gate').code, 'NEEDS_LOGIN');
});

test('Taobao error page displayed in the login modal remains a login gate', t => {
  const result = read(fixture(t, `${ACCOUNT}<div role="dialog"><iframe src="https://www.taobao.com/error.html"></iframe></div>`));
  assert.equal(result.status, 'logged_out');
  assert.match(result.detail, /淘宝账号不代表 1688/);
});

test('neither same-origin nor foreign iframe account is accepted as outer login', t => {
  for (const src of ['https://www.taobao.com/', 'https://s.1688.com/account.html']) {
    const dom = fixture(t, `<iframe src="${src}"></iframe>`);
    const child = dom.window.document.querySelector('iframe').contentWindow;
    child.document.open(); child.document.write(`<!doctype html><html><body>${ACCOUNT}</body></html>`); child.document.close();
    const inner = JSON.parse(JSON.stringify(child.eval(buildScript('login'))));
    assert.equal(inner.loggedIn, false, src);
    assert.equal(read(dom).loggedIn, false, src);
  }
});

test('hidden and zero-size SSO helper iframes do not block a valid account', t => {
  const hidden = fixture(t, `${ACCOUNT}<div hidden><iframe src="https://login.taobao.com/member/login.jhtml"></iframe></div>`);
  assert.equal(read(hidden).status, 'logged_in');
  const zero = fixture(t, `${ACCOUNT}<iframe src="https://login.taobao.com/member/login.jhtml"></iframe>`);
  zero.window.document.querySelector('iframe').getBoundingClientRect = () => ({ width: 0, height: 0 });
  assert.equal(read(zero).status, 'logged_in');
});

test('explicit outer logged-out state and visible verification take precedence over nicknames', t => {
  assert.equal(read(fixture(t, `${ACCOUNT}<a>请登录</a>`)).status, 'logged_out');
  assert.equal(read(fixture(t, `${ACCOUNT}<a>登录</a>`)).status, 'logged_out');
  assert.equal(read(fixture(t, `${ACCOUNT}<iframe src="https://login.taobao.com/member/login.jhtml"></iframe><div id="nc_1_wrapper">请拖动滑块</div>`)).status, 'verification');
  assert.equal(read(fixture(t, ACCOUNT, 'https://login.1688.com/member/signin.htm')).status, 'logged_out');
});

test('active Taobao popup does not hide a valid 1688 main page', async t => {
  const main = page(fixture(t, ACCOUNT), 1);
  const popup = page(fixture(t, ACCOUNT, 'https://www.taobao.com/error.html'), 2);
  const result = await adapter([main, popup], popup).checkLogin();
  assert.equal(result.status, 'logged_in');
  assert.equal(result.account, 'tb123456789');
});

test('Taobao logged-in popup cannot override logged-out outer 1688', async t => {
  const main = page(fixture(t, '<header><a>请登录</a></header>'), 1);
  const popup = page(fixture(t, ACCOUNT, 'https://www.taobao.com/error.html'), 2);
  const result = await adapter([main, popup], popup).checkLogin();
  assert.equal(result.status, 'logged_out');
  assert.equal(result.loggedIn, false);
});

test('Taobao-only session explains why 1688 remains unconfirmed', async t => {
  const popup = page(fixture(t, ACCOUNT, 'https://www.taobao.com/error.html'), 1);
  const result = await adapter([popup]).checkLogin();
  assert.equal(result.status, 'unknown');
  assert.equal(result.loggedIn, false);
  assert.match(result.detail, /淘宝显示账号不代表 1688/);
});

test('task search login gate takes precedence over another signed-in factory window', async t => {
  const main = page(fixture(t, `${ACCOUNT}<iframe id="loginIframe" src="https://www.taobao.com/error.html"></iframe>`), 1);
  const factory = page(fixture(t, ACCOUNT, 'https://sale.1688.com/factory/card.html?memberId=fixture'), 2);
  const a = adapter([main, factory]); a.searchPage = main;
  assert.equal((await a.checkLogin()).status, 'logged_out');
});

test('pending native auth callback prevents premature success despite old main-page account', async t => {
  const main = page(fixture(t, ACCOUNT), 1);
  const result = await adapter([main], main, { inProgress: true }).checkLogin();
  assert.equal(result.status, 'unknown');
  assert.equal(result.loggedIn, false);
  assert.match(result.detail, /登录回调/);
});

test('active Taobao captcha remains visible to login status during auth', async t => {
  const main = page(fixture(t, ACCOUNT), 1);
  const popup = page(fixture(t, '<div id="nc_1_wrapper">请拖动滑块</div>', 'https://login.taobao.com/member/login.jhtml'), 2);
  assert.equal((await adapter([main, popup], popup, { inProgress: true }).checkLogin()).status, 'verification');
});

test('closed or redirecting popup does not break detection on the main window', async t => {
  const main = page(fixture(t, ACCOUNT), 1);
  const popup = page(fixture(t, ACCOUNT, 'https://www.taobao.com/'), 2);
  popup.debugger.sendCommand = async () => { throw new Error('context destroyed during redirect'); };
  assert.equal((await adapter([main, popup], popup).checkLogin()).status, 'logged_in');
});

test('positive evidence is discarded if the inspected main document navigated away', async t => {
  const main = page(fixture(t, ACCOUNT), 1);
  main.debugger.sendCommand = async () => {
    main.getURL = () => 'https://www.taobao.com/error.html';
    return { result: { value: { status: 'logged_in', loggedIn: true, account: 'tb123456789' } } };
  };
  assert.equal((await adapter([main]).checkLogin()).loggedIn, false);
});

test('the observed Taobao error URL reports failed login despite its account header', t => {
  const result = read(fixture(t, `${ACCOUNT}<h1>抱歉！页面无法访问</h1>`, LOGIN_ERROR));
  assert.equal(result.status, 'login_failed');
  assert.equal(result.loggedIn, false);
  assert.equal(result.code, 'LOGIN_REDIRECT_FAILED');
  assert.match(result.detail, /淘宝错误页/);
  assert.equal(read(fixture(t, ACCOUNT, 'https://error.taobao.com.evil.test/tbpc/error.html')).status, 'unknown');
});

test('a visible error login iframe blocks stale outer account evidence with a failure reason', t => {
  const dom = fixture(t, `${ACCOUNT}<div role="dialog"><iframe src="${LOGIN_ERROR}"></iframe></div>`);
  assert.equal(read(dom).status, 'login_failed');
  assert.equal(read(dom, 'gate').code, 'LOGIN_REDIRECT_FAILED');
  assert.match(read(dom).detail, /登录弹层停在淘宝错误页/);
  const hidden = fixture(t, `${ACCOUNT}<iframe hidden src="${LOGIN_ERROR}"></iframe>`);
  assert.equal(read(hidden).status, 'logged_in');
});

test('terminal login error ends pending interpretation even if the browser flag was not cleared', async t => {
  const popup = page(fixture(t, ACCOUNT, LOGIN_ERROR), 1);
  const result = await adapter([popup], popup, { inProgress: true }).checkLogin();
  assert.equal(result.status, 'login_failed');
  assert.equal(result.code, 'LOGIN_REDIRECT_FAILED');
  assert.equal(result.loggedIn, false);
});

test('a known error URL remains diagnostic even if its DOM cannot be inspected', async t => {
  const popup = page(fixture(t, '', LOGIN_ERROR), 1);
  popup.debugger.sendCommand = async () => { throw new Error('no execution context'); };
  const result = await adapter([popup]).checkLogin();
  assert.equal(result.status, 'login_failed');
  assert.equal(result.code, 'LOGIN_REDIRECT_FAILED');
});

test('a failed login popup cannot erase a reliable 1688 main-page login', async t => {
  const main = page(fixture(t, ACCOUNT), 1);
  const popup = page(fixture(t, ACCOUNT, LOGIN_ERROR), 2);
  const result = await adapter([main, popup], popup, { inProgress: false, failed: true, code: 'LOGIN_REDIRECT_FAILED' }).checkLogin();
  assert.equal(result.status, 'logged_in');
  assert.equal(result.loggedIn, true);
  assert.equal(result.account, 'tb123456789');
});

test('an explicitly signed-out 1688 page keeps its state and explains the failed popup', async t => {
  const main = page(fixture(t, '<header><a>登录</a></header>'), 1);
  const popup = page(fixture(t, ACCOUNT, LOGIN_ERROR), 2);
  const result = await adapter([main, popup]).checkLogin();
  assert.equal(result.status, 'logged_out');
  assert.equal(result.code, 'NEEDS_LOGIN');
  assert.equal(result.loginErrorCode, 'LOGIN_REDIRECT_FAILED');
  assert.match(result.detail, /本次登录跳转失败/);
});

test('task-page error modal takes precedence over a signed-in factory window', async t => {
  const main = page(fixture(t, `${ACCOUNT}<div role="dialog"><iframe src="${LOGIN_ERROR}"></iframe></div>`), 1);
  const factory = page(fixture(t, ACCOUNT, 'https://sale.1688.com/factory/card.html?memberId=fixture'), 2);
  const a = adapter([main, factory]); a.searchPage = main;
  assert.equal((await a.checkLogin()).status, 'login_failed');
});

test('verification still takes precedence over a terminal redirect failure', async t => {
  const main = page(fixture(t, '<div id="nc_1_wrapper">请拖动滑块</div>'), 1);
  const popup = page(fixture(t, ACCOUNT, LOGIN_ERROR), 2);
  assert.equal((await adapter([main, popup]).checkLogin()).status, 'verification');
});

test('browser load failure is reported when 1688 login evidence is unknown', async t => {
  const main = page(fixture(t, '<main>正在加载</main>'), 1);
  const result = await adapter([main], main, { inProgress: false, failed: true, code: 'LOGIN_LOAD_FAILED', detail: '登录页加载失败。' }).checkLogin();
  assert.equal(result.status, 'login_failed');
  assert.equal(result.code, 'LOGIN_LOAD_FAILED');
  assert.equal(result.detail, '登录页加载失败。');
});

test('a redirect failure discovered during task navigation pauses for login recovery', async t => {
  const main = page(fixture(t, `${ACCOUNT}<div role="dialog"><iframe src="${LOGIN_ERROR}"></iframe></div>`), 1);
  await assert.rejects(adapter([main]).assertGate(main), error => error.code === 'NEEDS_LOGIN' && /淘宝错误页/.test(error.message));
});
