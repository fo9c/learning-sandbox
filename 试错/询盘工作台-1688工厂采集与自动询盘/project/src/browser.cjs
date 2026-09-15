const { BrowserWindow, WebContentsView, session } = require('electron');
const path = require('node:path');
const HOME = 'https://s.1688.com/company/pc/factory_search.htm';
const { LOGIN_HOME, LOGIN_ERROR_DETAIL, isAllowedUrl, is1688Page, isAuthUrl, isLoginErrorUrl } = require('./login-state.cjs');
class EmbeddedBrowser {
  constructor({ onChange = () => {}, onLoginActivity = () => {}, beforeLoginSync = () => {}, dashboard = () => {}, urlAllowed = isAllowedUrl } = {}) {
    this.windows = []; this.active = null; this.onChange = onChange; this.dashboard = dashboard;
    this.onLoginActivity = onLoginActivity; this.beforeLoginSync = beforeLoginSync; this.auth = { inProgress: false }; this.loginItem = null; this.syncPromise = null; this.closing = false;
    this.urlAllowed = urlAllowed; this.backgroundMode = true;
    this.loginRevision = 0; this.loginAttemptSequence = 0; this.loginAttempt = null; this.loginReferencePageId = null;
    this.session = session.fromPartition('persist:1688-inquiry');
    this.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    this.session.setPermissionCheckHandler(() => false);
    this.onCookieChanged = (_event, cookie) => { if (/(^|\.)1688\.com$/.test(cookie.domain.replace(/^\./, ''))) this.onLoginActivity(); };
    this.session.cookies.on('changed', this.onCookieChanged);
  }
  pages() { return this.windows.filter(item => !item.view.webContents.isDestroyed()).map(item => item.view.webContents); }
  loginPages() { return this.windows.filter(item => !item.loginRetired && !item.view.webContents.isDestroyed()).map(item => item.view.webContents); }
  getPage() { return this.active && !this.active.view.webContents.isDestroyed() ? this.active.view.webContents : this.pages()[0]; }
  focusPage(page, { force = false } = {}) {
    const item = this.windows.find(x => x.view.webContents === page && !x.window.isDestroyed());
    if (!item) return;
    this.active = item;
    if (force || !this.backgroundMode) { item.loginRetired = false; item.window.show(); item.window.focus(); }
    this.onChange();
  }
  beginLoginAttempt(page, kind = 'login', { fresh = false } = {}) {
    const id = page?.id;
    if (id == null) return;
    const item = this.windows.find(value => value.view.webContents === page);
    if (item) item.loginRetired = false;
    if (!fresh && this.loginAttempt && (this.loginAttempt.pageIds.includes(id) || this.loginAttempt.pageIds.includes(item?.opener?.id))) {
      if (!this.loginAttempt.pageIds.includes(id)) { this.loginAttempt.pageIds.push(id); this.loginRevision++; }
      return;
    }
    if (this.loginAttempt) for (const previous of this.windows) if (previous !== item && this.loginAttempt.pageIds.includes(previous.view.webContents.id)) previous.loginRetired = true;
    this.loginAttempt = { id: ++this.loginAttemptSequence, rootId: id, pageIds: [id], kind };
    this.loginRevision++; this.onLoginActivity();
  }
  getLoginContext() {
    if (!this.loginAttempt) return null;
    const alive = new Set(this.pages().map(page => page.id));
    return { ...this.loginAttempt, pageIds: this.loginAttempt.pageIds.filter(id => alive.has(id)) };
  }
  confirmLogin(result) {
    const attempt = this.getLoginContext();
    if (!attempt || result.status !== 'logged_in' || !result.loggedIn || result.loginAttemptId !== attempt.id || !attempt.pageIds.includes(result.verifiedPageId)) return false;
    if (typeof result.verifiedLoginRevision === 'number' && result.verifiedLoginRevision !== this.loginRevision) return false;
    const source = this.pages().find(page => page.id === result.verifiedPageId);
    if (!source || source.isLoadingMainFrame?.()) return false;
    this.loginReferencePageId = result.verifiedPageId;
    this.loginAttempt = null; this.auth = { inProgress: false }; this.loginRevision++;
    for (const item of this.windows) if (attempt.pageIds.includes(item.view.webContents.id) && !item.window.isDestroyed()) {
      item.auth = false; item.loginFailed = false; item.attentionShown = false; item.loginRetired = item.view.webContents !== source; item.window.hide();
    }
    this.onChange(); return true;
  }
  showForAttention(page = this.getPage(), kind = 'verification') {
    const item = this.windows.find(x => x.view.webContents === page && !x.window.isDestroyed());
    if (!item || item.attentionShown) return;
    this.beginLoginAttempt(page, kind);
    item.attentionShown = true;
    this.focusPage(page, { force: true });
  }
  hideAll() {
    for (const item of this.windows) if (!item.window.isDestroyed()) item.window.hide();
    this.onChange();
  }
  setBackgroundMode(background = true) {
    this.backgroundMode = Boolean(background);
    if (this.backgroundMode) {
      for (const item of this.windows) item.attentionShown = false;
      this.hideAll();
    } else this.onChange();
  }
  closePage(page) { const item = this.windows.find(x => x.view.webContents === page); if (item) item.window.close(); }
  getAuthStatus() { return { ...this.auth }; }
  snapshot() { const page = this.getPage(); return { open: !!page, visible: this.windows.some(item => !item.window.isDestroyed() && item.window.isVisible()), background: this.backgroundMode, url: page?.getURL() || '', auth: this.getAuthStatus() }; }
  ownsShell(webContents) { return this.windows.some(item => item.window.webContents === webContents); }
  forShell(webContents) { return this.windows.find(item => item.window.webContents === webContents); }
  observeAuth(item) {
    if (item.loginRetired) return;
    const url = item.view.webContents.getURL();
    if (isLoginErrorUrl(url)) {
      if (!item.loginFailed) item.attentionShown = false;
      item.auth = false; item.loginFailed = true;
      this.auth = { inProgress: false, failed: true, code: 'LOGIN_REDIRECT_FAILED', detail: LOGIN_ERROR_DETAIL };
      this.showForAttention?.(item.view.webContents, 'login');
    } else if (isAuthUrl(url)) {
      item.auth = true; item.loginFailed = false;
      this.auth = { inProgress: true, detail: '请完成官网提供的登录步骤，并等待返回 1688。' };
      this.showForAttention?.(item.view.webContents, 'login');
    }
  }
  create({ webPreferences = {}, webContents, opener = null, auth = false, visible = false } = {}) {
    // Native creation can run after a popup response was approved. Recheck its
    // opener here so a completed/retired login cannot spawn a fresh attempt.
    const retired = Boolean(this.windows.find(item => item.view.webContents === opener)?.loginRetired);
    if (retired) visible = false;
    const window = new BrowserWindow({ show: visible, width: 1380, height: 960, minWidth: 880, minHeight: 680, title: '1688 浏览器 · 询盘工作台', backgroundColor: '#f6f5f1', titleBarStyle: 'hiddenInset', webPreferences: { preload: path.join(__dirname, 'browser-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } });
    // Keep Electron's native popup options (including opener information). The
    // website view never inherits our local toolbar preload or Node privileges.
    const view = new WebContentsView({ ...(webContents ? { webContents } : {}), webPreferences: { ...webPreferences, preload: undefined, session: this.session, contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false } });
    const item = { window, view, opener, auth, attentionShown: false, loginRetired: retired }; this.windows.push(item);
    if (!retired) this.active = item;
    this.loginRevision++;
    if (!retired && this.loginAttempt?.pageIds.includes(opener?.id)) this.loginAttempt.pageIds.push(view.webContents.id);
    window.contentView.addChildView(view);
    const resize = () => { const [width, height] = window.getContentSize(); view.setBounds({ x: 0, y: 84, width, height: Math.max(0, height - 84) }); };
    resize(); window.on('resize', resize);
    window.on('focus', () => { this.active = item; this.onChange(); this.onLoginActivity(); });
    window.on('show', () => this.onChange()); window.on('hide', () => this.onChange());
    window.loadFile(path.join(__dirname, 'browser-shell.html'));
    const wc = view.webContents;
    wc.on('did-start-loading', () => { this.loginRevision++; this.onLoginActivity(); });
    // Adopting native popup contents can retain their existing runtime value;
    // enforce this explicitly as well as in creation preferences.
    wc.setBackgroundThrottling(false);
    wc.setWindowOpenHandler(details => this.popupResponse(wc, details));
    wc.on('will-navigate', (event, url) => { if (!this.urlAllowed(url)) event.preventDefault(); });
    wc.on('will-redirect', (event, url) => { if (!this.urlAllowed(url)) event.preventDefault(); });
    const update = () => {
      this.observeAuth(item);
      if (!window.isDestroyed()) window.webContents.send('inquiry:location', { version: require('../package.json').version, url: wc.getURL(), detail: isLoginErrorUrl(wc.getURL()) ? LOGIN_ERROR_DETAIL : item.auth ? this.auth.detail : '' });
      this.onChange(); this.onLoginActivity();
    };
    wc.on('did-navigate', update); wc.on('did-navigate-in-page', update); wc.on('did-stop-loading', update);
    wc.on('did-finish-load', () => {
      if (!item.loginRetired && (item.auth || item.loginFailed) && is1688Page(wc.getURL())) {
        item.auth = false; item.loginFailed = false; item.attentionShown = false; this.auth = { inProgress: false, detail: '已返回 1688，正在检测页面上的登录状态。' };
        this.syncLogin({ exclude: wc, createIfMissing: false }).catch(() => this.onLoginActivity());
      }
    });
    wc.on('destroyed', () => { if (!window.isDestroyed()) window.close(); });
    window.on('closed', () => {
      this.loginRevision++;
      if (!wc.isDestroyed()) wc.close(); this.windows = this.windows.filter(x => x !== item);
      if (this.active === item) this.active = this.windows.at(-1) || null;
      if (this.loginItem === item) this.loginItem = null;
      if (item.auth && !item.loginRetired && !this.closing) { this.auth = { inProgress: false }; this.syncLogin({ createIfMissing: false }).catch(() => this.onLoginActivity()); }
      this.onChange(); this.onLoginActivity();
    });
    return item;
  }
  popupResponse(opener, { url }) {
    const blankFromTrusted = url === 'about:blank' && this.urlAllowed(opener.getURL());
    if (!this.urlAllowed(url) && !blankFromTrusted) return { action: 'deny' };
    const openerItem = this.windows?.find(item => item.view.webContents === opener && !item.window.isDestroyed());
    if (openerItem?.loginRetired) return { action: 'deny' };
    // Explicitly shown login/verification windows must retain visible popups;
    // an automated hidden page must not bring ordinary child windows forward.
    const visible = this.backgroundMode === false || Boolean(openerItem?.window.isVisible());
    return {
      action: 'allow',
      overrideBrowserWindowOptions: { show: visible, webPreferences: { session: this.session, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false } },
      createWindow: options => {
        const child = this.create({ webPreferences: options.webPreferences, webContents: options.webContents, opener, auth: isAuthUrl(url), visible });
        // Electron performs the original navigation, POST and referrer handling.
        // Calling loadURL here would turn a form POST into a fresh GET.
        return child.view.webContents;
      },
    };
  }
  async openLogin() {
    const item = this.loginItem && !this.loginItem.window.isDestroyed() ? this.loginItem : this.create();
    this.loginItem = item; item.auth = false; item.loginFailed = false;
    this.beginLoginAttempt?.(item.view.webContents, 'login', { fresh: true });
    this.auth = { inProgress: false, detail: '请点击 1688 官网顶部的登录入口；若已显示账号，可直接检测登录。' };
    this.focusPage(item.view.webContents, { force: true }); this.onChange(); this.onLoginActivity();
    // Let the website generate its own current SSO URL, parameters and context.
    // A guessed signin URL can redirect to an HTTP-200 error page.
    item.view.webContents.loadURL(LOGIN_HOME).catch(error => {
      if (item.view.webContents.isDestroyed() || error.code === 'ERR_ABORTED') return;
      this.auth = { inProgress: false, failed: true, code: 'LOGIN_LOAD_FAILED', detail: '1688 官网加载失败，请检查网络后重试“官网登录”。' }; this.onChange(); this.onLoginActivity();
    });
  }
  async syncLogin({ exclude = null, createIfMissing = true } = {}) {
    if (this.syncPromise) return this.syncPromise;
    this.beforeLoginSync();
    this.auth ||= { inProgress: false };
    this.syncPromise = (async () => {
      await this.session.cookies.flushStore(); this.session.flushStorageData();
      // Do not reload message editors: they can hold the user's unsent draft.
      const pages = this.pages().filter(page => page !== exclude && is1688Page(page.getURL()) && !page.getURL().includes('/def_cbu_web_im/'));
      const reload = async (page, url = page.getURL()) => {
        let timer;
        try { await Promise.race([page.loadURL(url), new Promise((_, reject) => { timer = setTimeout(() => { if (!page.isDestroyed()) page.stop(); reject(new Error('1688 页面刷新超时，请稍后重试')); }, 15000); })]); }
        finally { clearTimeout(timer); }
      };
      if (!pages.length && createIfMissing && !exclude) {
        const item = this.create(); await reload(item.view.webContents, HOME);
      } else await Promise.all(pages.map(page => reload(page)));
    })().finally(() => { this.syncPromise = null; this.onChange(); this.onLoginActivity(); });
    return this.syncPromise;
  }
  async navigate(raw, { visible = false } = {}) {
    if (!this.urlAllowed(raw)) throw new Error('浏览器仅支持 1688 及其官方登录页面');
    const item = this.active && !this.active.window.isDestroyed() ? this.active : this.create();
    this.focusPage(item.view.webContents, { force: visible });
    await item.view.webContents.loadURL(raw); return item.view.webContents;
  }
  async navigateNew(raw, { visible = false } = {}) {
    if (!this.urlAllowed(raw)) throw new Error('无法打开非 1688 链接');
    const item = this.create({ visible });
    if (visible) this.focusPage(item.view.webContents, { force: true });
    await item.view.webContents.loadURL(raw); return item.view.webContents;
  }
  async show() {
    let page = this.getPage();
    if (!page) { const item = this.create(); page = item.view.webContents; page.loadURL(HOME).catch(() => this.onChange()); }
    this.focusPage(page, { force: true });
  }
  async waitForPage(predicate, timeout = 15000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) { const page = this.pages().find(predicate); if (page) return page; await new Promise(resolve => setTimeout(resolve, 150)); }
    throw new Error('未能找到新打开的聊天页面');
  }
  async action(sender, action, url) {
    const item = this.forShell(sender); if (!item) throw new Error('无效浏览器窗口');
    this.active = item; const wc = item.view.webContents;
    if (action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    else if (action === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    else if (action === 'reload') wc.reload();
    else if (action === 'navigate') await this.navigate(url, { visible: true });
    else if (action === 'home') await this.navigate(HOME, { visible: true });
    else if (action === 'login') await this.openLogin();
    else if (action === 'hide') { this.backgroundMode = true; this.hideAll(); }
    else if (action === 'dashboard') this.dashboard();
  }
  close() { this.closing = true; this.session.cookies.removeListener('changed', this.onCookieChanged); for (const item of [...this.windows]) if (!item.window.isDestroyed()) item.window.close(); }
}
module.exports = { EmbeddedBrowser, isAllowedUrl, is1688Page, isAuthUrl, HOME, LOGIN_HOME };
