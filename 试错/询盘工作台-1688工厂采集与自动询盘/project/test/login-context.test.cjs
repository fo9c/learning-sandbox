const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { FactoryAdapter } = require('../src/adapter.cjs');
const { EmbeddedBrowser } = require('../src/browser.cjs');

const HOME = 'https://www.1688.com/';
const SEARCH = 'https://s.1688.com/company/pc/factory_search.htm';
const ERROR = 'https://error.taobao.com/tbpc/error.html';
const ACCOUNT = '<header><span class="user-nick">tb123456789</span></header>';
let sequence = 0;
function fixture(t, html = ACCOUNT, url = HOME) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ top: 20, y: 20, x: 20, width: 600, height: 40 });
  t.after(() => dom.window.close());
  const calls = [];
  const page = {
    id: ++sequence, destroyed: false, loading: false,
    isDestroyed() { return this.destroyed; },
    isLoadingMainFrame() { return this.loading; },
    getURL: () => dom.window.location.href,
    debugger: { isAttached: () => true, sendCommand: async (method, params) => {
      calls.push({ method, params });
      assert.equal(method, 'Runtime.evaluate', 'login checks must only read the local DOM');
      return { result: { value: JSON.parse(JSON.stringify(dom.window.eval(params.expression))) } };
    } },
  };
  const window = {
    visible: true, hides: 0, focuses: 0,
    isDestroyed: () => page.destroyed,
    isVisible() { return this.visible; },
    show() { this.visible = true; },
    focus() { this.focuses++; },
    hide() { this.visible = false; this.hides++; },
  };
  return { dom, page, calls, item: { window, view: { webContents: page }, opener: null, auth: false, attentionShown: false } };
}
function setup(fixtures) {
  const browser = Object.create(EmbeddedBrowser.prototype);
  Object.assign(browser, { windows: fixtures.map(value => value.item), active: fixtures[0]?.item || null, auth: { inProgress: false }, backgroundMode: true, loginRevision: 0, loginAttemptSequence: 0, loginAttempt: null, loginReferencePageId: null, onChange() {}, onLoginActivity() {} });
  return { browser, adapter: new FactoryAdapter(browser) };
}
function join(browser, root, child) {
  child.item.opener = root.page;
  browser.beginLoginAttempt(child.page);
}

test('current login homepage succeeds independently of an old signed-out search and old Taobao error', async t => {
  const home = fixture(t);
  const oldSearch = fixture(t, '<header><a>登录</a></header>', SEARCH);
  const oldError = fixture(t, ACCOUNT, ERROR);
  const { browser, adapter } = setup([home, oldSearch, oldError]);
  adapter.searchPage = oldSearch.page;
  browser.active = oldError.item;
  browser.beginLoginAttempt(home.page, 'login', { fresh: true });
  browser.auth = { inProgress: false, failed: true, code: 'LOGIN_REDIRECT_FAILED' };
  const result = await adapter.checkLogin();
  assert.equal(result.status, 'logged_in');
  assert.equal(result.verifiedPageId, home.page.id);
  assert.equal(result.loginAttemptId, browser.getLoginContext().id);
  assert.equal(oldSearch.calls.length, 0);
  assert.equal(oldError.calls.length, 0);
});

test('the current login root takes precedence over an earlier search page in the same group', async t => {
  const home = fixture(t);
  const search = fixture(t, '<header><a>请登录</a></header>', SEARCH);
  const { browser, adapter } = setup([home, search]);
  adapter.searchPage = search.page;
  browser.beginLoginAttempt(home.page, 'login', { fresh: true });
  join(browser, home, search);
  const result = await adapter.checkLogin();
  assert.equal(result.loggedIn, true);
  assert.equal(result.verifiedPageId, home.page.id);
});

test('a live login gate in the current group prevents a stale positive root from hiding the login flow', async t => {
  const home = fixture(t);
  const gated = fixture(t, `${ACCOUNT}<div role="dialog">账号登录<input type="password"></div>`, SEARCH);
  const { browser, adapter } = setup([home, gated]);
  browser.beginLoginAttempt(home.page, 'login', { fresh: true });
  join(browser, home, gated);
  const result = await adapter.checkLogin();
  assert.equal(result.loggedIn, false);
  assert.equal(result.status, 'logged_out');
  assert.equal(browser.confirmLogin(result), false);
  assert.equal(home.item.window.hides + gated.item.window.hides, 0);
});

test('a current auth popup blocks old root account text until authentication returns', async t => {
  const home = fixture(t);
  const auth = fixture(t, ACCOUNT, 'https://login.taobao.com/member/login.jhtml');
  const { browser, adapter } = setup([home, auth]);
  browser.beginLoginAttempt(home.page, 'login', { fresh: true });
  join(browser, home, auth);
  browser.auth = { inProgress: true };
  const result = await adapter.checkLogin();
  assert.equal(result.loggedIn, false);
  assert.equal(result.code, 'NEEDS_LOGIN');
  assert.equal(browser.confirmLogin(result), false);
  assert.equal(auth.item.window.visible, true);
});

test('verification in the current group is preserved and identifies the page needing attention', async t => {
  const home = fixture(t);
  const challenge = fixture(t, '<div id="nc_1_wrapper">请拖动滑块</div>', 'https://punish.1688.com/verify');
  const { browser, adapter } = setup([home, challenge]);
  browser.beginLoginAttempt(home.page, 'login', { fresh: true });
  join(browser, home, challenge);
  challenge.item.window.visible = false;
  const result = await adapter.checkLogin();
  assert.equal(result.status, 'verification');
  assert.equal(result.loggedIn, false);
  assert.equal(adapter.attentionPage, challenge.page);
  assert.equal(challenge.item.window.visible, true);
  assert.equal(browser.confirmLogin(result), false);
});

test('same-URL main-frame loading is not accepted as completed login', async t => {
  const home = fixture(t);
  const { browser, adapter } = setup([home]);
  browser.beginLoginAttempt(home.page, 'login', { fresh: true });
  home.page.loading = true;
  const result = await adapter.checkLogin();
  assert.equal(result.status, 'unknown');
  assert.equal(result.loggedIn, false);
  assert.equal(home.calls.length, 0);
  home.page.loading = false;
  const positive = await adapter.checkLogin();
  assert.equal(positive.loggedIn, true);
  home.page.loading = true;
  assert.equal(browser.confirmLogin(positive), false, 'a reload beginning after the read must also prevent hiding');
  assert.equal(home.item.window.hides, 0);
});

test('a same-URL reload beginning during identity evaluation invalidates the returned identity', async t => {
  const home = fixture(t);
  const { browser, adapter } = setup([home]);
  browser.beginLoginAttempt(home.page, 'login', { fresh: true });
  const original = home.page.debugger.sendCommand;
  home.page.debugger.sendCommand = async (...args) => {
    const result = await original(...args);
    home.page.loading = true;
    return result;
  };
  const result = await adapter.checkLogin();
  assert.equal(result.loggedIn, false, 'the old document must not be returned as authenticated during a same-URL reload');
  assert.equal(browser.confirmLogin(result), false);
});

test('closing every page in a login attempt never falls back to an older signed-in account', async t => {
  const current = fixture(t, '<header><a>登录</a></header>');
  const old = fixture(t, ACCOUNT, SEARCH);
  const { browser, adapter } = setup([current, old]);
  browser.beginLoginAttempt(current.page, 'login', { fresh: true });
  current.page.destroyed = true;
  const context = browser.getLoginContext();
  assert.deepEqual(context.pageIds, []);
  const result = await adapter.checkLogin();
  assert.equal(result.loggedIn, false);
  assert.equal(result.status, 'unknown');
  assert.match(result.detail, /登录窗口已关闭/);
  assert.equal(old.calls.length, 0);
  assert.equal(browser.confirmLogin(result), false);
});

test('confirmation hides only the login group and preserves unrelated pages, DOM and drafts', async t => {
  const home = fixture(t);
  const callback = fixture(t, ACCOUNT, 'https://sale.1688.com/factory/card.html?memberId=fixture');
  const unrelated = fixture(t, '<textarea>另一窗口未发送的草稿</textarea>', 'https://air.1688.com/app/def_cbu_web_im/index.html?touid=another');
  const { browser, adapter } = setup([home, callback, unrelated]);
  browser.beginLoginAttempt(home.page, 'login', { fresh: true });
  join(browser, home, callback);
  const draftBefore = unrelated.dom.window.document.documentElement.outerHTML;
  const result = await adapter.checkLogin();
  assert.equal(result.loggedIn, true);
  assert.equal(browser.confirmLogin(result), true);
  assert.equal(home.item.window.visible, false);
  assert.equal(callback.item.window.visible, false);
  assert.equal(unrelated.item.window.visible, true);
  assert.equal(unrelated.item.window.hides, 0);
  assert.equal(unrelated.page.destroyed, false);
  assert.equal(unrelated.dom.window.document.documentElement.outerHTML, draftBefore);
  assert.equal(unrelated.dom.window.document.querySelector('textarea').value, '另一窗口未发送的草稿');
  assert.equal(browser.pages().length, 3);
  assert.equal(browser.getLoginContext(), null);
  assert.equal(browser.loginReferencePageId, home.page.id);
  assert.equal(browser.confirmLogin(result), false, 'the same result must not re-confirm or hide again');
});

test('ordinary manual viewing does not create a login attempt or automatically hide', async t => {
  const home = fixture(t);
  const { browser, adapter } = setup([home]);
  await browser.show();
  assert.equal(browser.getLoginContext(), null);
  const result = await adapter.checkLogin();
  assert.equal(result.loggedIn, true);
  assert.equal(result.loginAttemptId, undefined);
  assert.equal(browser.confirmLogin(result), false);
  assert.equal(home.item.window.visible, true);
  assert.equal(home.item.window.hides, 0);
});

test('a new login attempt supersedes an older positive result without hiding either group', async t => {
  const old = fixture(t);
  const next = fixture(t, '<header><a>登录</a></header>', HOME + '?new=1');
  const { browser, adapter } = setup([old, next]);
  browser.beginLoginAttempt(old.page, 'login', { fresh: true });
  const oldResult = await adapter.checkLogin();
  browser.beginLoginAttempt(next.page, 'login', { fresh: true });
  assert.notEqual(oldResult.loginAttemptId, browser.getLoginContext().id);
  assert.equal(browser.confirmLogin(oldResult), false);
  assert.equal(old.item.window.hides + next.item.window.hides, 0);
  const nextResult = await adapter.checkLogin();
  assert.equal(nextResult.loggedIn, false);
  assert.equal(nextResult.status, 'logged_out');
});

test('retired verification pages cannot pull a confirmed login back into verification on later polls', async t => {
  const oldChallenge = fixture(t, '<div id="nc_1_wrapper">请拖动滑块</div>', 'https://punish.1688.com/verify');
  const home = fixture(t);
  const callback = fixture(t, ACCOUNT, 'https://sale.1688.com/factory/card.html?memberId=callback');
  const { browser, adapter } = setup([oldChallenge, home, callback]);
  browser.beginLoginAttempt(oldChallenge.page, 'verification', { fresh: true });
  browser.beginLoginAttempt(home.page, 'login', { fresh: true });
  assert.equal(oldChallenge.item.loginRetired, true);
  join(browser, home, callback);
  const result = await adapter.checkLogin();
  assert.equal(result.loggedIn, true);
  assert.equal(browser.confirmLogin(result), true);
  assert.equal(home.item.loginRetired, false);
  assert.equal(callback.item.loginRetired, true);
  assert.equal(oldChallenge.item.loginRetired, true);
  const callbackReads = callback.calls.length;
  callback.dom.window.document.body.innerHTML = '<div id="nc_1_wrapper">请拖动滑块</div>';
  browser.active = oldChallenge.item;

  for (let poll = 0; poll < 2; poll++) {
    const later = await adapter.checkLogin();
    assert.equal(later.status, 'logged_in');
    assert.equal(later.verifiedPageId, home.page.id);
    assert.equal(later.loginAttemptId, undefined);
    assert.equal(browser.getLoginContext(), null);
  }
  assert.equal(oldChallenge.calls.length, 0, 'even an old active page must stay excluded after retirement');
  assert.equal(callback.calls.length, callbackReads, 'a retired callback must not be read on later polls');
  assert.equal(browser.pages().length, 3, 'retirement must not destroy any window');

  browser.focusPage(oldChallenge.page, { force: true });
  assert.equal(oldChallenge.item.loginRetired, false, 'explicit manual viewing re-enables inspection');
  const manual = await adapter.checkLogin();
  assert.equal(manual.status, 'verification');
  assert.equal(manual.loggedIn, false);
  assert.equal(adapter.attentionPage, oldChallenge.page);
});

test('confirmation rejects identity evidence from a different login revision without hiding pages', async t => {
  const home = fixture(t);
  const { browser, adapter } = setup([home]);
  browser.beginLoginAttempt(home.page, 'login', { fresh: true });
  const result = await adapter.checkLogin();
  assert.equal(result.loggedIn, true);
  assert.equal(result.verifiedLoginRevision, browser.loginRevision);
  assert.equal(browser.confirmLogin({ ...result, verifiedLoginRevision: result.verifiedLoginRevision + 1 }), false);
  assert.equal(home.item.window.hides, 0);
  browser.loginRevision++;
  assert.equal(browser.confirmLogin(result), false, 'a navigation revision after the read must invalidate that proof');
  assert.equal(home.item.window.visible, true);
  assert.equal(home.item.window.hides, 0);
  assert.notEqual(browser.getLoginContext(), null);
  const current = await adapter.checkLogin();
  assert.equal(current.verifiedLoginRevision, browser.loginRevision);
  assert.equal(browser.confirmLogin(current), true);
  assert.equal(home.item.window.hides, 1);
});
