const { app, BrowserWindow, dialog, clipboard } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-inquiry-smoke-'));
app.setPath('userData', tempDir);
let blockedRemoteRequests = 0;
const blockRemote = (details, callback) => {
  const cancel = /^https?:/.test(details.url);
  if (cancel) blockedRemoteRequests++;
  callback({ cancel });
};
app.on('session-created', session => session.webRequest.onBeforeRequest(blockRemote));
const { createWorkbench } = require('../src/main.cjs');
const { FactoryAdapter } = require('../src/adapter.cjs');
const artifacts = path.resolve(__dirname, '../artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, timeout = 12000) { const end = Date.now() + timeout; while (Date.now() < end) { if (await check()) return; await wait(80); } throw new Error('Timed out awaiting desktop state'); }

app.whenReady().then(async () => {
  let workbench; let fixture;
  try {
    fixture = new BrowserWindow({ width: 1000, height: 800, show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true } });
    // This is a file:// test page. It has no requests to 1688 or real accounts.
    fixture.webContents.session.webRequest.onBeforeRequest(blockRemote);
    await fixture.loadFile(path.join(__dirname, 'fixture.html'));
    const cdp = new FactoryAdapter({});
    let captureCalls = 0, resolveCalls = 0, captureFails = false, resolveFails = true, resolveVerified = true;
    let nextClicks = 0, loginReads = 0; let fixtureLogin = { status: 'logged_in', account: '本地测试账号', detail: '隔离模拟环境' };
    const localAdapter = {
      collectCurrentPage: async () => {
        captureCalls++;
        if (captureFails) throw new Error('本地测试：当前窗口不是找工厂页');
        const data = await cdp.dom(fixture.webContents, 'captureCurrentPage');
        return { ...data, sourceUrl: 'https://s.1688.com/company/pc/factory_search.htm?keywords=fixture', scope: 'current_page', filtersVerified: false };
      },
      resolveChatLink: async record => {
        resolveCalls++;
        if (resolveFails) throw new Error('本地测试：聊天对象未核对');
        return { chatUrl: `https://air.1688.com/app/def_cbu_web_im/index.html?touid=local-test-${record.memberId}`, verified: resolveVerified, detail: resolveVerified ? '' : '本地模拟：链接已取得，商家名称尚未核对' };
      },
      checkLogin: async () => { loginReads++; return fixtureLogin; },
      search: async () => fixture.loadFile(path.join(__dirname, 'fixture.html')),
      collectPage: async () => ({ ...(await cdp.dom(fixture.webContents, 'captureCurrentPage')), sourceUrl: 'https://s.1688.com/company/pc/factory_search.htm?keywords=fixture', filtersVerified: false, missingFilters: [{ field: 'province', value: '浙江' }] }),
      nextPage: async () => { const next = await cdp.dom(fixture.webContents, 'next'); if (!next.available) return false; await cdp.click(fixture.webContents, next.point); nextClicks++; await wait(100); return true; },
      openChat: async () => { throw new Error('Preview must never open chat'); },
      sendMessage: async () => { throw new Error('Desktop smoke must never send messages'); },
      show: async () => {},
    };
    workbench = await createWorkbench({ dataDir: path.join(tempDir, 'data'), adapterFactory: () => localAdapter });
    workbench.browser.session.webRequest.onBeforeRequest(blockRemote);
    const wc = workbench.dashboard.webContents;
    const directOpenCalls = [];
    async function clickSavedLink(tableId, record, kind) {
      const label = kind === 'factory' ? '打开工厂' : '打开聊天';
      const expectedUrl = kind === 'factory' ? record.factoryUrl : record.chatUrl;
      const rowSelector = `#${tableId} .record-row-actions [data-record="${record.id}"]`;
      const buttonScript = `Array.from(document.querySelector(${JSON.stringify(rowSelector)})?.closest('tr').querySelectorAll('[data-open-url]') || []).find(button => button.textContent === ${JSON.stringify(label)})`;
      await until(() => wc.executeJavaScript(`(() => { const button = ${buttonScript}; return Boolean(button && !button.disabled); })()`));
      const realNavigateNew = workbench.browser.navigateNew;
      const beforeCalls = directOpenCalls.length;
      const beforePages = workbench.browser.pages().length;
      // The actual renderer click and IPC handler execute. Only the final browser
      // navigation is replaced, so the saved URL can never reach a remote site.
      workbench.browser.navigateNew = async (url, options) => { directOpenCalls.push({ tableId, kind, url, options }); };
      try {
        await wc.executeJavaScript(`(${buttonScript}).click()`);
        await until(() => directOpenCalls.length === beforeCalls + 1);
        await until(() => wc.executeJavaScript(`(() => { const button = ${buttonScript}; return Boolean(button && !button.disabled); })()`));
        assert.deepEqual(directOpenCalls.at(-1), { tableId, kind, url: expectedUrl, options: { visible: true } });
        assert.equal(workbench.browser.pages().length, beforePages, 'The intercepted link click must not create a remote page');
      } finally { workbench.browser.navigateNew = realNavigateNew; }
    }
    const errors = [];
    wc.on('console-message', (_event, level, message) => { if (level >= 3) errors.push(message); });
    await until(() => wc.executeJavaScript('!!window.inquiry && !!document.querySelector("#keyword")'));
    await wait(350);
    fs.writeFileSync(path.join(artifacts, 'dashboard-initial.png'), (await wc.capturePage()).toPNG());
    assert.equal(await wc.executeJavaScript('document.querySelector("#nav-record-count").textContent'), '0');
    // Verify the UI's read-only detection action through real IPC. Stub only
    // official-site navigation; never request a real login service in this test.
    let loginClicks = 0, syncClicks = 0;
    const realOpenLogin = workbench.browser.openLogin, realSyncLogin = workbench.browser.syncLogin;
    workbench.browser.openLogin = async () => { loginClicks++; };
    workbench.browser.syncLogin = async () => { syncClicks++; };
    await wc.executeJavaScript('document.querySelector("#login-button").click()');
    await until(() => loginClicks === 1);
    await until(() => wc.executeJavaScript('!document.querySelector("#check-login-button").disabled'));
    const readsBefore = loginReads;
    await wc.executeJavaScript('document.querySelector("#check-login-button").click()');
    await until(() => loginReads > readsBefore);
    await until(() => wc.executeJavaScript('!document.querySelector("#check-login-button").disabled'));
    assert.equal(workbench.snapshot().login.status, 'logged_in');
    assert.equal(syncClicks, 0, 'Detect login must not reload or sync pages');
    assert.equal(await wc.executeJavaScript('document.querySelector("#check-login-label").textContent'), '检测登录');
    assert.equal(await wc.executeJavaScript('document.body.innerText.includes("同步登录")'), false);
    fixtureLogin = { status: 'login_failed', detail: '登录跳转到了淘宝错误页，1688 登录尚未完成。' };
    await wc.executeJavaScript('document.querySelector("#check-login-button").click()');
    await until(() => wc.executeJavaScript('document.querySelector("#login-badge").textContent === "登录异常"'));
    await until(() => wc.executeJavaScript('!document.querySelector("#check-login-button").disabled'));
    await wait(350);
    fs.writeFileSync(path.join(artifacts, 'dashboard-login-error-local-test.png'), (await wc.capturePage()).toPNG());
    fixtureLogin = { status: 'logged_in', account: '本地测试账号', detail: '隔离模拟环境' };
    workbench.browser.openLogin = realOpenLogin; workbench.browser.syncLogin = realSyncLogin;
    await wc.executeJavaScript('window.inquiry.checkLogin()');
    const backgroundPage = workbench.browser.create({ visible: true });
    await backgroundPage.view.webContents.loadFile(path.join(__dirname, 'fixture.html'));
    assert.equal(backgroundPage.window.isVisible(), true);
    // Real IPC bridge, renderer event listeners, engine, CDP extraction and next-page input.
    await wc.executeJavaScript(`document.querySelector('#keyword').value='按动笔'; document.querySelector('#province').value='浙江'; document.querySelector('#city').value='金华'; document.querySelector('#limit').value='12';document.querySelector('#task-form').requestSubmit();`);
    await until(() => workbench.engine.getTask()?.status === 'completed');
    const state = workbench.snapshot();
    assert.equal(state.task.processed, 12); assert.equal(state.task.sent, 0);
    assert.equal(state.task.unverifiedCount, 12);
    assert.equal(backgroundPage.window.isVisible(), false, 'Starting a task hides the browser');
    assert.ok(state.records.every(item => item.filtersVerified === false && item.missingFilters[0].value === '浙江'));
    assert.equal(nextClicks, 1); assert.equal(state.records.length, 12);
    assert.ok(state.records.every(item => item.status === 'collected'));
    await until(() => wc.executeJavaScript('document.querySelector("#metric-processed").textContent.includes("12")'));
    await until(() => wc.executeJavaScript('!document.querySelector("#task-filter-warning").hidden'));
    await wc.executeJavaScript('window.inquiry.openBrowser()');
    assert.equal(backgroundPage.window.isVisible(), true);
    await wc.executeJavaScript('window.inquiry.browserAction("hide")');
    assert.equal(backgroundPage.window.isVisible(), false);
    assert.equal(backgroundPage.view.webContents.getURL().startsWith('file:'), true);
    workbench.browser.closePage(backgroundPage.view.webContents);
    await until(() => workbench.browser.pages().length === 0);
    resolveFails = false;
    await wc.executeJavaScript(`window.inquiry.resolveChatLink(${JSON.stringify(state.records[0].id)})`);
    const candidate = workbench.store.snapshot().records.find(record => record.id === state.records[0].id);
    assert.equal(candidate.chatVerified, true, 'Search candidates support chat link verification');
    assert.equal(candidate.message, '');
    resolveVerified = false;
    const unresolvedId = state.records.at(-1).id;
    await wc.executeJavaScript(`document.querySelector('[data-view="task"]').click(); document.querySelector('[data-resolve-chat="${unresolvedId}"]').click()`);
    await until(() => workbench.store.snapshot().records.find(record => record.id === unresolvedId)?.chatUrl);
    assert.equal(workbench.store.snapshot().records.find(record => record.id === unresolvedId).chatVerified, false);
    await until(() => wc.executeJavaScript(`document.querySelector('#toast-stack').textContent.includes('聊天链接已保存，商家名称尚未核对')`));
    assert.ok(await wc.executeJavaScript(`document.body.textContent.includes('链接已有 · 对象未核对')`));
    resolveVerified = true;
    resolveFails = true; resolveCalls = 0;
    const linkedCandidate = workbench.store.snapshot().records.find(record => record.id === unresolvedId);
    await clickSavedLink('task-records', linkedCandidate, 'factory');
    await clickSavedLink('task-records', linkedCandidate, 'chat');
    assert.equal(resolveCalls, 0, 'Opening a saved chat URL must not resolve it again');
    fs.writeFileSync(path.join(artifacts, 'dashboard-local-test.png'), (await wc.capturePage()).toPNG());
    await wc.executeJavaScript(`document.querySelector('[data-view="records"]').click()`);
    await wait(120);
    assert.ok(await wc.executeJavaScript('document.body.innerText.includes("本地测试文具1有限公司")'));
    await clickSavedLink('history-records', linkedCandidate, 'factory');
    await clickSavedLink('history-records', linkedCandidate, 'chat');
    assert.equal(await wc.executeJavaScript('document.querySelectorAll("#task-records [data-copy-record], #history-records [data-copy-record]").length'), 0);
    await wc.executeJavaScript(`document.querySelector('[data-view="templates"]').click()`);
    await wait(120);
    assert.ok(await wc.executeJavaScript('document.body.innerText.includes("初次询价")'));
    await wc.executeJavaScript(`document.querySelector('[data-view="task"]').click()`);
    workbench.dashboard.setSize(1100, 800);
    await wait(250);
    const width = await wc.executeJavaScript('({scroll:document.documentElement.scrollWidth,inner:innerWidth})');
    assert.ok(width.scroll <= width.inner, `Horizontal overflow ${JSON.stringify(width)}`);
    fs.writeFileSync(path.join(artifacts, 'dashboard-1100.png'), (await wc.capturePage()).toPNG());
    // Read-only discovery screen, real IPC/store/export boundary, local fixture
    // adapter only. These generated URLs are fixture metadata, never visited.
    await wc.executeJavaScript(`document.querySelector('[data-view="discovery"]').click()`);
    const beforeTask = workbench.engine.getTask().id;
    const sendBlocked = await wc.executeJavaScript(`window.inquiry.startTask({mode:'send'}).then(()=>false,e=>e.message.includes('自动发送已关闭'))`);
    assert.equal(sendBlocked, true); assert.equal(workbench.engine.getTask().id, beforeTask);
    captureFails = true;
    await wc.executeJavaScript(`document.querySelector('#collect-current-page').click()`);
    await until(() => wc.executeJavaScript(`!document.querySelector('#discovery-error').hidden`));
    assert.equal(workbench.store.snapshot().latestCapture, null);
    assert.equal(await wc.executeJavaScript('document.querySelector("#discovery-error").textContent'), '本地测试：当前窗口不是找工厂页', 'Renderer error keeps the business reason without Electron IPC wrapping');
    captureFails = false;
    await until(() => wc.executeJavaScript(`!document.querySelector('#collect-current-page').disabled`));
    await wc.executeJavaScript(`document.querySelector('#collect-current-page').click()`);
    await until(() => workbench.store.snapshot().latestCapture?.count === 10);
    await until(() => wc.executeJavaScript(`document.querySelectorAll('#capture-records tbody tr').length === 10`));
    assert.equal(nextClicks, 1, 'Current-page capture must not paginate');
    assert.equal(captureCalls, 2);
    const capture = workbench.store.snapshot().latestCapture;
    const captured = () => workbench.store.snapshot().records.find(record => record.id === capture.recordIds[0]);
    assert.equal(captured().chatUrl, ''); assert.equal(captured().message, '');
    await until(() => wc.executeJavaScript(`!document.querySelector('#capture-records [data-resolve-chat="${captured().id}"]').disabled`));
    await wc.executeJavaScript(`document.querySelector('#capture-records [data-resolve-chat="${captured().id}"]').click()`);
    await until(() => !!captured().chatError);
    assert.equal(captured().chatVerified, false);
    resolveFails = false;
    await until(() => wc.executeJavaScript(`!document.querySelector('#capture-records [data-resolve-chat="${captured().id}"]').disabled`));
    await wc.executeJavaScript(`document.querySelector('#capture-records [data-resolve-chat="${captured().id}"]').click()`);
    await until(() => captured().chatVerified);
    assert.equal(captured().chatError, ''); assert.equal(resolveCalls, 2);
    assert.equal(captured().status, 'collected'); assert.equal(captured().message, '');
    assert.equal(workbench.engine.getTask().sent, 0);
    await clickSavedLink('capture-records', captured(), 'factory');
    await clickSavedLink('capture-records', captured(), 'chat');
    assert.equal(resolveCalls, 2, 'Direct-open buttons reuse the stored chat URL');
    assert.equal(await wc.executeJavaScript('document.querySelectorAll("#capture-records [data-copy-record]").length'), 0);
    await wc.executeJavaScript(`document.querySelector('#capture-records .record-row-actions [data-record="${captured().id}"]').click()`);
    await until(() => wc.executeJavaScript('document.querySelector("#record-dialog").open'));
    assert.equal(await wc.executeJavaScript('document.querySelectorAll("#record-detail [data-copy-record].secondary-link").length'), 2);
    let copied; const realClipboard = clipboard.writeText;
    clipboard.writeText = value => { copied = value; };
    try {
      await wc.executeJavaScript(`document.querySelector('#record-detail [data-link-kind="chat"]').click()`);
      await until(() => !!copied); assert.equal(copied, captured().chatUrl);
    } finally { clipboard.writeText = realClipboard; }
    await wc.executeJavaScript(`document.querySelector('[data-close="record-dialog"]').click()`);
    await until(() => wc.executeJavaScript('!document.querySelector("#record-dialog").open'));
    const exportPath = path.join(tempDir, 'current-page.csv');
    const realSaveDialog = dialog.showSaveDialog;
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: exportPath });
    await until(() => wc.executeJavaScript(`!document.querySelector('#export-capture').disabled`));
    await wc.executeJavaScript(`document.querySelector('#export-capture').click()`);
    await until(() => fs.existsSync(exportPath)); dialog.showSaveDialog = realSaveDialog;
    const csv = fs.readFileSync(exportPath, 'utf8');
    assert.ok(csv.includes(captured().chatUrl)); assert.ok(csv.includes('未核对'));
    assert.equal(csv.trim().split('\r\n').length, 11, 'Export current 10 rows only');
    await wait(4400);
    await wc.executeJavaScript(`document.querySelector('#capture-records > .table-wrap').scrollTop = 0`);
    await wait(150);
    const discoveryWidth = await wc.executeJavaScript('({scroll:document.documentElement.scrollWidth,inner:innerWidth})');
    assert.ok(discoveryWidth.scroll <= discoveryWidth.inner);
    fs.writeFileSync(path.join(artifacts, 'discovery-local-test.png'), (await wc.capturePage()).toPNG());
    // Exercise actual CDP input and a LOCAL send button only, confirming DOM signal.
    const before = await cdp.dom(fixture.webContents, 'outgoing', { message: '本地 CDP 输入测试' });
    const document = await cdp.command(fixture.webContents, 'DOM.getDocument', { depth: 0 });
    const node = await cdp.command(fixture.webContents, 'DOM.querySelector', { nodeId: document.root.nodeId, selector: 'textarea' });
    await cdp.command(fixture.webContents, 'DOM.focus', { nodeId: node.nodeId });
    await cdp.command(fixture.webContents, 'Input.insertText', { text: '本地 CDP 输入测试' });
    const point = await cdp.dom(fixture.webContents, 'sendButton');
    await cdp.click(fixture.webContents, point);
    const after = await cdp.dom(fixture.webContents, 'outgoing', { message: '本地 CDP 输入测试' });
    assert.equal(after.count, before.count + 1);
    assert.equal(after.composerValue, '');
    // Validate the actual browser shell/WebContentsView with a local fixture.
    const embedded = workbench.browser.create();
    await embedded.view.webContents.loadFile(path.join(__dirname, 'fixture.html'));
    await until(() => embedded.window.webContents.executeJavaScript('!!window.browserControls'));
    assert.equal(typeof await embedded.view.webContents.executeJavaScript('typeof window.inquiry'), 'string');
    assert.equal(await embedded.view.webContents.executeJavaScript('typeof window.inquiry'), 'undefined');
    assert.equal(await embedded.view.webContents.executeJavaScript('typeof require'), 'undefined');
    assert.equal(embedded.view.webContents.session, workbench.browser.session);
    assert.equal((await cdp.dom(embedded.view.webContents, 'collect')).merchants.length, 10);
    assert.equal(workbench.browser.pages().length, 1);
    const beforeShellReads = loginReads;
    const shell = embedded.window.webContents;
    await shell.executeJavaScript(`document.querySelector('[data-action="check-login"]').click()`);
    await until(() => loginReads > beforeShellReads);
    assert.equal(embedded.view.webContents.getURL().startsWith('file:'), true);
    assert.equal(await shell.executeJavaScript(`document.querySelector('[data-action="check-login"]').textContent`), '检测登录');
    fs.writeFileSync(path.join(artifacts, 'embedded-browser-local-test.png'), (await embedded.window.capturePage()).toPNG());
    workbench.browser.closePage(embedded.view.webContents);
    await until(() => workbench.browser.pages().length === 0);
    assert.deepEqual(errors, []);
    assert.equal(blockedRemoteRequests, 0, 'No test path should even attempt an HTTP(S) navigation');
    assert.equal(directOpenCalls.length, 6);
    const report = { result: 'passed', timestamp: new Date().toISOString(), environment: 'isolated local HTML fixture; no real 1688 access or merchant messages', checked: ['bundled Electron runtime launch', 'sandboxed UI preload and IPC', 'detect login reads state without refreshing', 'error page shows login failure badge', '12 merchants across two pages', 'CDP Runtime DOM extraction', 'CDP mouse next-page', 'CDP focus + input + local outgoing message signal', 'preview never opens chat or sends', 'current-page discovery IPC and 10 rows', 'chat resolution failure then success clears error', 'task/history/current-page factory and chat buttons pass saved URLs and visible:true through real IPC', 'copy observed chat URL from details without changing clipboard', 'UI errors preserve business reason without Electron IPC prefix', 'all sessions block HTTP(S); zero remote requests attempted', 'CSV exports only current capture', 'send IPC blocked in read-only release', 'records and templates navigation', '1100px layout no horizontal overflow', 'embedded browser shell and WebContentsView creation/close', 'isolated persistent session and no Node/IPC in website view'], directOpenChecks: directOpenCalls.map(({ tableId, kind, options }) => ({ tableId, kind, visible: options.visible })), blockedRemoteRequests, taskRecords: state.records.length, currentPageRows: workbench.store.snapshot().latestCapture?.count, nextClicks, screenshots: ['dashboard-initial.png', 'dashboard-local-test.png', 'dashboard-1100.png', 'embedded-browser-local-test.png', 'discovery-local-test.png'] };
    fs.writeFileSync(path.join(artifacts, 'desktop-smoke.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    workbench.close(); fixture.close(); app.exit(0);
  } catch (error) {
    console.error(error);
    if (workbench?.dashboard && !workbench.dashboard.isDestroyed()) fs.writeFileSync(path.join(artifacts, 'desktop-failure.png'), (await workbench.dashboard.webContents.capturePage()).toPNG());
    workbench?.close(); if (fixture && !fixture.isDestroyed()) fixture.close(); app.exit(1);
  }
});
