'use strict';

const { app, session } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-login-monitor-'));
app.setPath('userData', tempDir);
const { createWorkbench } = require('../src/main.cjs');
const artifacts = path.resolve(__dirname, '../artifacts');
const reportPath = path.join(artifacts, 'login-monitor-regression.json');
fs.mkdirSync(artifacts, { recursive: true });
const fixturePath = path.join(tempDir, 'login-state-fixture.html');
fs.writeFileSync(fixturePath, `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>仅本地：登录监测夹具</title><style>body{font:18px sans-serif;padding:45px;background:#faf9f5;color:#333}textarea{display:block;width:85%;height:100px;margin-top:20px}</style></head><body data-fixture-status="unknown"><h1>本地 DOM 登录状态夹具</h1><p>此页面不连接 1688，不验证真实登录身份。</p><p id="status">unknown</p><textarea id="draft">夹具中的未发送草稿</textarea></body></html>`);

const networkAttempts = [];
const protectedSessions = new WeakSet();
function blockNetwork(targetSession) {
  if (protectedSessions.has(targetSession)) return;
  protectedSessions.add(targetSession);
  targetSession.webRequest.onBeforeRequest((details, callback) => {
    const blocked = /^https?:/i.test(details.url);
    if (blocked) networkAttempts.push({ protocol: new URL(details.url).protocol });
    callback({ cancel: blocked });
  });
}
app.on('session-created', blockNetwork);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, description, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await pause(35);
  }
  throw new Error(`Timed out: ${description}`);
}

let workbench;
let finished = false;
let reads = 0;
let hides = 0;
let nativeHideEvents = 0;
const observed = { navigationEvents: 0, cookieEvents: 0, focusEvents: 0 };
const report = {
  passed: false,
  environment: 'Electron with createWorkbench, real EmbeddedBrowser and temporary file:// DOM fixtures only; every HTTP(S) request is blocked.',
  mockBoundary: 'The injected adapter reads data-fixture-status from the local DOM and returns synthetic login proof. This tests monitor scheduling, login-attempt window ownership, and dashboard publication; it does not test the production DOM identity selector, real 1688 authentication, cookies, redirects, or SSO.',
  checks: [],
};

function finish(error) {
  if (finished) return;
  finished = true;
  clearTimeout(watchdog);
  report.passed = !error;
  report.reads = reads;
  report.loginWindowHideCalls = hides;
  report.nativeHideEvents = nativeHideEvents;
  report.blockedHttpRequests = networkAttempts.length;
  report.generatedAt = new Date().toISOString();
  if (error) report.error = error.stack || String(error);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  try { workbench?.close(); } catch { /* Always terminate this isolated run. */ }
  app.exit(error ? 1 : 0);
}
const watchdog = setTimeout(() => finish(new Error('Local monitor regression exceeded 30 seconds')), 30000);

app.whenReady().then(async () => {
  try {
    blockNetwork(session.defaultSession);
    workbench = await createWorkbench({
      dataDir: path.join(tempDir, 'data'),
      adapterFactory: browser => ({
        checkLogin: async () => {
          reads++;
          const context = browser.getLoginContext();
          const pageId = context?.rootId || browser.loginReferencePageId;
          const page = browser.pages().find(item => item.id === pageId);
          if (!page || page.isDestroyed() || !page.getURL().startsWith('file:')) return { status: 'unknown', loggedIn: false, detail: '本地夹具尚未准备' };
          const status = await page.executeJavaScript('document.body.dataset.fixtureStatus || "unknown"');
          const loggedIn = status === 'logged_in';
          return {
            status, loggedIn,
            detail: '本地夹具的模拟身份结果，未验证真实 1688 身份',
            ...(loggedIn ? { account: '本地模拟账号' } : {}),
            ...(loggedIn && context ? { loginAttemptId: context.id, verifiedPageId: page.id, verifiedLoginRevision: browser.loginRevision } : {}),
          };
        },
      }),
    });
    const browser = workbench.browser;
    blockNetwork(browser.session);
    workbench.dashboard.setTitle('本地回归：登录监测工作台');
    const dashboardContents = workbench.dashboard.webContents;
    await until(() => dashboardContents.executeJavaScript('Boolean(window.inquiry && document.querySelector("#login-badge"))'), 'dashboard IPC/renderer ready');

    const manualItem = browser.create({ visible: true });
    manualItem.window.setTitle('本地夹具：其他手工窗口与草稿');
    await manualItem.view.webContents.loadFile(fixturePath);
    await manualItem.view.webContents.executeJavaScript('document.body.dataset.fixtureStatus="logged_in";document.querySelector("#status").textContent="旧页面上的模拟正向证据";document.querySelector("#draft").value="其他手工窗口中尚未发送的草稿"');
    const manualContents = manualItem.view.webContents;
    const manualUrl = manualContents.getURL();
    const manualDom = await manualContents.executeJavaScript('document.documentElement.outerHTML');

    const loginItem = browser.create({ visible: true });
    loginItem.window.setTitle('本地夹具：本次登录窗口');
    await loginItem.view.webContents.loadFile(fixturePath);
    const loginContents = loginItem.view.webContents;
    browser.beginLoginAttempt(loginContents, 'login');
    browser.focusPage(loginContents, { force: true });
    await until(() => workbench.snapshot().login.status === 'unknown', 'unknown attempt is published');
    await pause(950);
    assert.equal(loginItem.window.isVisible(), true, 'an unknown login attempt must remain visible');
    assert.equal(manualItem.window.isVisible(), true, 'ordinary manual windows must remain visible');
    assert.ok(browser.getLoginContext(), 'an unrelated positive page cannot complete this attempt');
    report.checks.push('An unknown login attempt stays visible even while a different local window contains positive mock account state.');

    let baselineStarted = false;
    let completedAt = 0;
    for (const item of [loginItem, manualItem]) {
      item.view.webContents.on('did-start-loading', () => { if (baselineStarted && !completedAt) observed.navigationEvents++; });
      item.view.webContents.on('did-navigate-in-page', () => { if (baselineStarted && !completedAt) observed.navigationEvents++; });
      item.window.on('focus', () => { if (baselineStarted && !completedAt) observed.focusEvents++; });
    }
    browser.session.cookies.on('changed', () => { if (baselineStarted && !completedAt) observed.cookieEvents++; });
    const hideLoginWindow = loginItem.window.hide.bind(loginItem.window);
    loginItem.window.hide = (...args) => { hides++; completedAt ||= Date.now(); return hideLoginWindow(...args); };
    loginItem.window.on('hide', () => { nativeHideEvents++; });
    baselineStarted = true;
    const readsBeforeMutation = reads;
    // Mutate only this local DOM after a delay. No navigation, cookies, IPC
    // detection request, window focus, or manually scheduled monitor event.
    await loginContents.executeJavaScript('setTimeout(()=>{window.fixtureChangedAt=Date.now();document.body.dataset.fixtureStatus="logged_in";document.querySelector("#status").textContent="本地 DOM 现在模拟登录成功"},1100);void 0');
    await pause(850);
    assert.equal(workbench.snapshot().login.status, 'unknown');
    assert.equal(loginItem.window.isVisible(), true, 'ordinary polling must not hide unknown state');
    await until(() => workbench.snapshot().login.status === 'logged_in' && !loginItem.window.isVisible(), 'delayed DOM login publishes and hides its own window');
    await until(() => dashboardContents.executeJavaScript('document.querySelector("#login-badge").textContent === "已登录"'), 'dashboard login badge updates without a focus change');
    const changedAt = await loginContents.executeJavaScript('window.fixtureChangedAt');
    const latency = completedAt - changedAt;
    assert.ok(latency >= 0 && latency < 1600, `Expected login detection near the 750 ms poll cadence, observed ${latency} ms`);
    assert.deepEqual(observed, { navigationEvents: 0, cookieEvents: 0, focusEvents: 0 }, 'no navigation, cookie or focus event may trigger this transition');
    assert.ok(reads > readsBeforeMutation, 'the monitor must poll the DOM without a new event');
    assert.equal(browser.getLoginContext(), null, 'the completed attempt is consumed once');
    assert.equal(manualItem.window.isVisible(), true, 'auto-hide must target only the current attempt');
    assert.equal(manualContents.isDestroyed(), false);
    assert.equal(manualContents.getURL(), manualUrl);
    assert.equal(await manualContents.executeJavaScript('document.documentElement.outerHTML'), manualDom);
    assert.equal(await manualContents.executeJavaScript('document.querySelector("#draft").value'), '其他手工窗口中尚未发送的草稿');
    assert.equal(await loginContents.executeJavaScript('document.querySelector("#draft").value'), '夹具中的未发送草稿');
    assert.equal(browser.pages().length, 2);
    report.detectionLatencyMs = latency;
    report.transitionsBeforeSuccess = observed;
    report.checks.push('A delayed local DOM transition, without navigation/cookie/focus activity, automatically updates workbench login state and the real renderer badge.');
    report.checks.push('Only the current login-attempt window is hidden; both file pages and their unsent draft values survive, and the unrelated manual window remains visible.');

    browser.focusPage(loginContents, { force: true });
    assert.equal(loginItem.window.isVisible(), true);
    const readsBeforeReopen = reads;
    await until(() => reads >= readsBeforeReopen + 2, 'two further polls after explicitly showing the completed page');
    await pause(150);
    assert.equal(loginItem.window.isVisible(), true, 'later polling must not hide a page the user explicitly reopened');
    assert.equal(hides, 1, 'one completed attempt can auto-hide only once');
    assert.equal(await dashboardContents.executeJavaScript('document.querySelector("#login-badge").textContent'), '已登录');
    assert.equal(networkAttempts.length, 0, 'this test must not attempt any HTTP(S) request');
    report.checks.push('Explicitly reopening the completed page survives repeated polling; no recurring auto-hide occurs.');
    report.checks.push('All HTTP(S) traffic is blocked and zero HTTP(S) attempts occurred; production user data and real websites were not used.');
    finish();
  } catch (error) { finish(error); }
}).catch(finish);
