const test = require('node:test');
const assert = require('node:assert/strict');
const { EmbeddedBrowser, LOGIN_HOME, isAllowedUrl, HOME } = require('../src/browser.cjs');

test('login enters the regular official homepage without invented SSO parameters', async () => {
  const loaded = []; let created = 0;
  const wc = { isDestroyed: () => false, loadURL: async url => loaded.push(url) };
  const item = { window: { isDestroyed: () => false }, view: { webContents: wc } };
  const browser = { loginItem: null, create: () => { created++; return item; }, focusPage() {}, onChange() {}, onLoginActivity() {} };
  await EmbeddedBrowser.prototype.openLogin.call(browser);
  assert.deepEqual(loaded, ['https://www.1688.com/']);
  assert.equal(browser.auth.inProgress, false);
  item.auth = true; item.loginFailed = true;
  await EmbeddedBrowser.prototype.openLogin.call(browser);
  assert.equal(created, 1); assert.equal(loaded[1], LOGIN_HOME);
  assert.equal(item.auth, false); assert.equal(item.loginFailed, false);
});

test('observed Taobao error terminates pending auth even though the page loads successfully', () => {
  let url = 'https://login.taobao.com/member/login.jhtml';
  const item = { view: { webContents: { getURL: () => url } } };
  const browser = { auth: { inProgress: false } };
  EmbeddedBrowser.prototype.observeAuth.call(browser, item);
  assert.equal(browser.auth.inProgress, true); assert.equal(item.auth, true);
  url = 'https://error.taobao.com/tbpc/error.html';
  EmbeddedBrowser.prototype.observeAuth.call(browser, item);
  assert.equal(browser.auth.inProgress, false); assert.equal(browser.auth.failed, true);
  assert.equal(browser.auth.code, 'LOGIN_REDIRECT_FAILED'); assert.equal(item.auth, false);
  assert.equal(item.loginFailed, true);
  // Load-stop notifications must not put the same error page back into pending.
  EmbeddedBrowser.prototype.observeAuth.call(browser, item);
  assert.equal(browser.auth.inProgress, false);
});

test('known login error matcher cannot mistake unrelated domains or paths', () => {
  const { isLoginErrorUrl } = require('../src/login-state.cjs');
  assert.equal(isLoginErrorUrl('https://error.taobao.com/tbpc/error.html?from=login'), true);
  for (const url of ['https://error.taobao.com.evil.test/tbpc/error.html', 'https://www.1688.com/?next=https://error.taobao.com/tbpc/error.html', 'https://error.taobao.com/other', 'http://error.taobao.com/tbpc/error.html', 'https://user:pass@error.taobao.com/tbpc/error.html']) assert.equal(isLoginErrorUrl(url), false);
});

test('native popup response adopts Electron webContents without reopening URL', () => {
  const opener = { getURL: () => HOME };
  const nativeContents = { native: true }; const prefs = { openerId: 7 }; let created;
  const browser = { urlAllowed: isAllowedUrl, session: {}, create: value => { created = value; return { view: { webContents: nativeContents } }; } };
  const result = EmbeddedBrowser.prototype.popupResponse.call(browser, opener, { url: 'https://login.1688.com/member/signin.htm' });
  assert.equal(result.action, 'allow'); assert.equal(result.createWindow({ webContents: nativeContents, webPreferences: prefs }), nativeContents);
  assert.equal(created.webContents, nativeContents); assert.equal(created.webPreferences, prefs); assert.equal(created.opener, opener); assert.equal(created.auth, true);
  assert.equal(result.overrideBrowserWindowOptions.webPreferences.nodeIntegration, false);
  assert.equal(EmbeddedBrowser.prototype.popupResponse.call(browser, opener, { url: 'https://1688.com.evil.test' }).action, 'deny');
  assert.equal(EmbeddedBrowser.prototype.popupResponse.call(browser, { getURL: () => 'https://evil.test' }, { url: 'about:blank' }).action, 'deny');
});

test('login sync refreshes outer1688 pages once, flushes same session and protects chat drafts', async () => {
  const loaded = []; let paused = 0; let flushes = 0;
  const page = url => ({ getURL: () => url, loadURL: async value => loaded.push(value) });
  const pages = [page(HOME + '?city=test'), page('https://www.1688.com/'), page('https://air.1688.com/app/def_cbu_web_im/index.html?touid=test'), page('https://www.taobao.com/'), page('https://login.1688.com/member/signin.htm')];
  const browser = { syncPromise: null, beforeLoginSync: () => paused++, session: { cookies: { flushStore: async () => flushes++ }, flushStorageData: () => flushes++ }, pages: () => pages, onChange() {}, onLoginActivity() {} };
  await Promise.all([EmbeddedBrowser.prototype.syncLogin.call(browser), EmbeddedBrowser.prototype.syncLogin.call(browser)]);
  assert.deepEqual(loaded, [HOME + '?city=test', 'https://www.1688.com/']); assert.equal(paused, 1); assert.equal(flushes, 2);
  assert.equal(browser.auth.inProgress, false); assert.equal(browser.syncPromise, null);
});
