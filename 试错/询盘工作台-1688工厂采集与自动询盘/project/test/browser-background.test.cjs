const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');
const { createRequire } = require('node:module');

// These fakes exercise window lifecycle, not a website or its authentication.
function fixture() {
  const sessions = [];
  class Contents extends EventEmitter {
    constructor(preferences = {}) { super(); this.preferences = preferences; this.url = ''; this.destroyed = false; this.loads = []; this.messages = []; this.draft = 'unsent local draft'; }
    isDestroyed() { return this.destroyed; }
    getURL() { return this.url; }
    async loadURL(url) { this.loads.push(url); this.url = url; }
    send(...args) { this.messages.push(args); }
    setWindowOpenHandler(handler) { this.popupHandler = handler; }
    setBackgroundThrottling(value) { this.backgroundThrottling = value; }
    close() { this.destroyed = true; this.emit('destroyed'); }
  }
  class Window extends EventEmitter {
    constructor(options) { super(); this.options = options; this.visible = options.show !== false; this.destroyed = false; this.focuses = 0; this.webContents = new Contents(options.webPreferences); this.contentView = { addChildView: view => { this.view = view; } }; }
    isDestroyed() { return this.destroyed; }
    isVisible() { return this.visible; }
    show() { this.visible = true; this.emit('show'); }
    hide() { this.visible = false; this.emit('hide'); }
    focus() { this.focuses++; this.emit('focus'); }
    getContentSize() { return [1380, 960]; }
    async loadFile() {}
    close() { if (this.destroyed) return; this.destroyed = true; this.visible = false; this.emit('closed'); }
  }
  class View {
    constructor(options) { this.options = options; this.webContents = options.webContents || new Contents(options.webPreferences); }
    setBounds(bounds) { this.bounds = bounds; }
  }
  const remoteSession = { cookies: new EventEmitter(), setPermissionRequestHandler() {}, setPermissionCheckHandler() {} };
  remoteSession.cookies.flushStore = async () => {};
  remoteSession.flushStorageData = () => {};
  const filename = path.join(__dirname, '../src/browser.cjs');
  const localRequire = createRequire(filename);
  const exports = {};
  const module = { exports };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module, exports, __dirname: path.dirname(filename), URL, setTimeout, clearTimeout,
    require: name => name === 'electron' ? { BrowserWindow: Window, WebContentsView: View, session: { fromPartition: name => { sessions.push(name); return remoteSession; } } } : localRequire(name),
  }, { filename });
  const { EmbeddedBrowser, HOME, LOGIN_HOME } = module.exports;
  return { browser: new EmbeddedBrowser(), Contents, sessions, HOME, LOGIN_HOME };
}

test('automatic navigation and focus keep live browser views hidden and unthrottled', async () => {
  const { browser, sessions, HOME } = fixture();
  const page = await browser.navigateNew(HOME);
  const first = browser.windows[0];
  assert.equal(first.window.isVisible(), false);
  assert.equal(first.window.options.show, false);
  assert.equal(first.view.options.webPreferences.backgroundThrottling, false);
  assert.equal(first.window.options.webPreferences.backgroundThrottling, false);
  browser.focusPage(page);
  await browser.navigate(HOME + '?page=2');
  assert.equal(first.window.focuses, 0);
  assert.equal(first.window.isVisible(), false);
  assert.equal(browser.getPage(), page);
  assert.equal(browser.snapshot().visible, false);
  assert.equal(browser.snapshot().background, true);
  assert.deepEqual(sessions, ['persist:1688-inquiry']);
  browser.close();
});

test('manual show and explicit navigation display the requested page despite background mode', async () => {
  const { browser, HOME } = fixture();
  await browser.show();
  const initial = browser.windows[0];
  assert.equal(initial.window.isVisible(), true);
  assert.equal(initial.window.focuses, 1);
  browser.hideAll();
  const page = await browser.navigateNew(HOME + '?manual=1', { visible: true });
  const second = browser.windows[1];
  assert.equal(browser.getPage(), page);
  assert.equal(second.window.isVisible(), true);
  await browser.action(second.window.webContents, 'hide');
  assert.equal(browser.snapshot().visible, false);
  await browser.action(second.window.webContents, 'home');
  assert.equal(second.window.isVisible(), true);
  assert.equal(browser.snapshot().background, true);
  browser.close();
});

test('hiding preserves pages, session and drafts; resuming enables a new attention notification', async () => {
  const { browser, HOME } = fixture();
  const page = await browser.navigateNew(HOME);
  const item = browser.windows[0];
  const session = browser.session;
  browser.showForAttention(page);
  const focuses = item.window.focuses;
  browser.showForAttention(page);
  assert.equal(item.window.focuses, focuses);
  browser.hideAll();
  browser.showForAttention(page);
  assert.equal(item.window.isVisible(), false, 'repeated gate polling must not undo a manual hide');
  browser.setBackgroundMode(true);
  assert.equal(browser.getPage(), page);
  assert.equal(browser.pages().length, 1);
  assert.equal(browser.session, session);
  assert.equal(page.draft, 'unsent local draft');
  assert.equal(page.isDestroyed(), false);
  browser.showForAttention(page);
  assert.equal(item.window.isVisible(), true);
  assert.equal(item.window.focuses, focuses + 1);
  browser.close();
  assert.equal(page.isDestroyed(), true);
  assert.equal(browser.pages().length, 0);
});

test('official login is explicitly visible and auth/error notifications only focus once per state', async () => {
  const { browser, LOGIN_HOME } = fixture();
  await browser.openLogin();
  const item = browser.windows[0];
  assert.equal(item.window.isVisible(), true);
  assert.equal(item.view.webContents.loads[0], LOGIN_HOME);
  browser.setBackgroundMode(true);
  item.view.webContents.url = 'https://login.taobao.com/member/login.jhtml';
  browser.observeAuth(item);
  const afterLogin = item.window.focuses;
  browser.observeAuth(item);
  item.view.webContents.url = 'https://login.taobao.com/member/login.jhtml?stage=2';
  browser.observeAuth(item);
  assert.equal(item.window.focuses, afterLogin);
  assert.equal(item.window.isVisible(), true);
  browser.hideAll();
  item.view.webContents.url = 'https://error.taobao.com/tbpc/error.html';
  browser.observeAuth(item);
  assert.equal(item.window.isVisible(), true);
  assert.equal(item.window.focuses, afterLogin + 1);
  browser.observeAuth(item);
  assert.equal(item.window.focuses, afterLogin + 1);
  browser.close();
});

test('native popup visibility follows the opener while native contents and options survive', async () => {
  const { browser, Contents, HOME } = fixture();
  const opener = await browser.navigateNew(HOME);
  const response = browser.popupResponse(opener, { url: 'about:blank' });
  assert.equal(response.action, 'allow');
  assert.equal(response.overrideBrowserWindowOptions.show, false);
  assert.equal(response.overrideBrowserWindowOptions.webPreferences.backgroundThrottling, false);
  const native = new Contents();
  const prefs = { openerId: 42 };
  assert.equal(response.createWindow({ webContents: native, webPreferences: prefs }), native);
  assert.equal(browser.windows[1].view.options.webContents, native);
  assert.equal(browser.windows[1].view.options.webPreferences.openerId, 42);
  assert.equal(native.loads.length, 0, 'native POST navigation must never become a second GET');
  assert.equal(browser.windows[1].window.isVisible(), false);
  browser.focusPage(opener, { force: true });
  const foreground = browser.popupResponse(opener, { url: 'https://login.taobao.com/member/login.jhtml' });
  assert.equal(foreground.overrideBrowserWindowOptions.show, true);
  foreground.createWindow({ webPreferences: prefs });
  assert.equal(browser.windows[2].window.isVisible(), true);
  browser.close();
});

test('late navigation from a retired login popup cannot reopen or replace the current login attempt', async () => {
  const { browser, HOME } = fixture();
  const page = await browser.navigateNew(HOME);
  const old = browser.windows[0]; old.loginRetired = true; old.attentionShown = false;
  browser.loginAttempt = { id: 9, rootId: 99, pageIds: [99], kind: 'login' };
  const revision = browser.loginRevision;
  for (const url of ['https://login.taobao.com/member/login.jhtml', 'https://error.taobao.com/tbpc/error.html']) {
    page.url = url; browser.observeAuth(old);
    assert.equal(old.loginRetired, true); assert.equal(old.window.isVisible(), false);
    assert.equal(old.window.focuses, 0); assert.equal(browser.loginAttempt.id, 9);
    assert.equal(browser.loginRevision, revision); assert.equal(browser.auth.inProgress, false);
    assert.equal(browser.auth.failed, undefined);
  }
  browser.syncLogin = () => { throw new Error('A retired popup must not refresh current pages'); };
  old.auth = true; page.url = 'https://www.1688.com/'; page.emit('did-finish-load');
  assert.equal(browser.loginAttempt.id, 9);
  old.window.close();
  assert.equal(browser.loginAttempt.id, 9);
  browser.close();
});

test('late popup creation from a retired opener stays retired and cannot steal the active login', async () => {
  const { browser, Contents, HOME } = fixture();
  const opener = await browser.navigateNew(HOME);
  const item = browser.windows[0];
  const response = browser.popupResponse(opener, { url: 'https://login.taobao.com/member/login.jhtml' });
  item.loginRetired = true;
  browser.loginAttempt = { id: 9, rootId: 99, pageIds: [99], kind: 'login' };
  assert.equal(browser.popupResponse(opener, { url: 'https://login.taobao.com/member/login.jhtml' }).action, 'deny');
  const native = new Contents(); native.url = 'https://login.taobao.com/member/login.jhtml';
  response.createWindow({ webContents: native });
  const child = browser.windows[1]; browser.observeAuth(child);
  assert.equal(child.loginRetired, true); assert.equal(child.window.isVisible(), false);
  assert.equal(child.window.focuses, 0); assert.equal(browser.loginAttempt.id, 9);
  assert.equal(browser.active, item);
  browser.close();
});
