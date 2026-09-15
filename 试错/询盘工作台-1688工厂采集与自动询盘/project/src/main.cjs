const { app, BrowserWindow, ipcMain, dialog, shell, Menu, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { EmbeddedBrowser, isAllowedUrl, HOME } = require('./browser.cjs');
const { Store } = require('./store.cjs');
const { Engine } = require('./engine.cjs');
const { FactoryAdapter, isFactoryUrl, isChatUrl } = require('./adapter.cjs');
const { LoginMonitor } = require('./login-monitor.cjs');

async function createWorkbench(options = {}) {
  const dataDir = options.dataDir || path.join(app.getPath('userData'), 'data');
  const store = new Store(dataDir);
  let dashboard; let engine; let login = { status: 'unknown', account: '', detail: '点击“官网登录”，在 1688 官网完成登录；完成后自动检测，也可点击“检测登录”。' };
  let shuttingDown = false; let quitPromptPending = false; let loginMonitor; let discoveryBusy = '';
  const sendingEnabled = false;
  const snapshot = () => ({ ...store.snapshot(), task: engine?.getTask() || store.snapshot().task, login, browser: browser.snapshot(), discovery: { busy: discoveryBusy }, app: { sendingEnabled, version: require('../package.json').version, dataDir } });
  const publish = () => { if (dashboard && !dashboard.isDestroyed()) dashboard.webContents.send('inquiry:state', snapshot()); };
  const checkLogin = async () => { await loginMonitor.request(); return snapshot(); };
  const scheduleLoginCheck = () => { if (!shuttingDown) loginMonitor?.schedule(); };
  const browser = new EmbeddedBrowser({ onChange: publish, onLoginActivity: scheduleLoginCheck, beforeLoginSync: () => engine?.pause(), dashboard: () => { dashboard?.show(); dashboard?.focus(); scheduleLoginCheck(); } });
  const adapter = options.adapterFactory ? options.adapterFactory(browser) : new FactoryAdapter(browser);
  const readLogin = adapter.checkLogin.bind(adapter);
  loginMonitor = new LoginMonitor({
    read: async () => { try { return await readLogin(); } catch (error) { return { status: 'unknown', loggedIn: false, account: '', detail: error.message }; } },
    isActive: () => !shuttingDown && browser.pages().length > 0,
    getRevision: () => browser.loginRevision,
    intervalMs: 750,
    onResult: result => {
      if (shuttingDown || !result) return;
      login = result;
      if (browser.confirmLogin(result)) login = { ...result, detail: `登录已确认，登录窗口已自动隐藏。${['paused', 'waiting_user'].includes(engine?.getTask()?.status) ? '点击“继续”恢复任务。' : '可以开始采集。'}` };
      publish();
    },
  });
  adapter.checkLogin = () => loginMonitor.request();
  engine = new Engine({ store, adapter, onChange: publish });
  dashboard = new BrowserWindow({ width: 1440, height: 1000, minWidth: 1040, minHeight: 740, show: false, title: '询盘工作台', backgroundColor: '#f7f8f5', titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 20, y: 18 }, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  dashboard.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  dashboard.webContents.on('will-navigate', event => event.preventDefault());
  const handle = (name, fn) => {
    ipcMain.removeHandler(`inquiry:${name}`);
    ipcMain.handle(`inquiry:${name}`, async (event, ...args) => {
      if (event.sender !== dashboard.webContents || event.senderFrame !== dashboard.webContents.mainFrame) throw new Error('无效工作台请求');
      return await fn(...args);
    });
  };
  const ensureNoDiscovery = () => { if (discoveryBusy) throw new Error('正在采集页面或核对聊天入口，请等待完成。'); };
  const ensureDiscoveryAllowed = () => {
    ensureNoDiscovery();
    if (engine._runPromise || ['running', 'paused', 'waiting_user'].includes(engine.getTask()?.status)) throw new Error('请先结束当前任务，再采集当前页或核对聊天入口。');
  };
  const collectCurrentPage = async () => {
    ensureDiscoveryAllowed(); discoveryBusy = 'collecting'; publish();
    try {
      const capture = await adapter.collectCurrentPage();
      store.saveCapture(capture);
    } finally { discoveryBusy = ''; publish(); }
    return snapshot();
  };
  handle('collectCurrentPage', collectCurrentPage);
  handle('openFactorySearch', async () => {
    ensureDiscoveryAllowed(); await browser.navigateNew(HOME, { visible: true }); return snapshot();
  });
  handle('resolveChatLink', async id => {
    ensureDiscoveryAllowed();
    const record = store.snapshot().records.find(item => item.id === id);
    if (!record || !['current_page', 'search_results'].includes(record.scope) || record.status !== 'collected' || !isFactoryUrl(record.factoryUrl)) throw new Error('找不到可核对的商家记录，请先采集商家。');
    discoveryBusy = `chat:${id}`; publish();
    browser.setBackgroundMode(true);
    try {
      const result = await adapter.resolveChatLink(record);
      if (typeof result?.verified !== 'boolean' || !isChatUrl(result.chatUrl)) throw new Error('未取得有效的网页聊天入口。');
      store.updateCaptureChat(id, result);
    } catch (error) {
      try { store.updateRecord(id, { chatVerified: false, chatError: error.message, chatDiagnostics: error.diagnostics || null }); } catch { /* Preserve the original gate or link-resolution error. */ }
      throw error;
    } finally { discoveryBusy = ''; publish(); }
    return snapshot();
  });
  handle('copyRecordLink', (id, kind) => {
    const record = store.snapshot().records.find(item => item.id === id);
    const value = kind === 'factory' ? record?.factoryUrl : kind === 'chat' ? record?.chatUrl : '';
    if (!(kind === 'factory' ? isFactoryUrl(value) : isChatUrl(value))) throw new Error('该记录没有可复制的链接。');
    clipboard.writeText(value); return { copied: true };
  });
  handle('exportCapture', async () => {
    const state = store.snapshot(); const ids = new Set(state.latestCapture?.recordIds || []);
    const records = state.records.filter(record => ids.has(record.id));
    if (!records.length) throw new Error('请先采集当前页。');
    const result = await dialog.showSaveDialog(dashboard, { title: '导出当前页商家', defaultPath: `当前页商家-${new Date().toISOString().slice(0, 10)}.csv`, filters: [{ name: 'CSV 表格', extensions: ['csv'] }] });
    if (result.canceled || !result.filePath) return { canceled: true };
    fs.writeFileSync(result.filePath, store.exportCsv(records), { encoding: 'utf8', mode: 0o600 });
    return { canceled: false, path: result.filePath };
  });
  handle('getState', snapshot);
  handle('openBrowser', async () => { ensureNoDiscovery(); await browser.show(); publish(); return snapshot(); });
  handle('dashboardBrowserAction', action => {
    if (action !== 'hide') throw new Error('不支持的浏览器操作');
    browser.hideAll(); return snapshot();
  });
  handle('checkLogin', checkLogin);
  handle('login', async () => {
    ensureNoDiscovery(); engine.pause(); login = { status: 'unknown', account: '', detail: '请点击 1688 官网顶部的登录入口，完成后会自动检测。' };
    await browser.openLogin(); publish(); return snapshot();
  });
  handle('startTask', config => { ensureNoDiscovery(); if (!sendingEnabled && config?.mode !== 'preview') throw new Error('当前版本只采集商家和聊天入口，自动发送已关闭。'); const task = engine.start(config); browser.setBackgroundMode(true); publish(); return task; });
  handle('pauseTask', () => { engine.pause(); publish(); return snapshot(); });
  handle('resumeTask', () => { ensureNoDiscovery(); if (!sendingEnabled && engine.getTask()?.config?.mode === 'send') throw new Error('当前版本自动发送已关闭。'); browser.setBackgroundMode(true); engine.resume(); publish(); return snapshot(); });
  handle('stopTask', () => { engine.stop(); publish(); return snapshot(); });
  handle('saveTemplates', templates => { store.saveTemplates(templates); publish(); return snapshot(); });
  handle('exportRecords', async () => {
    const result = await dialog.showSaveDialog(dashboard, { title: '导出询盘记录', defaultPath: `询盘记录-${new Date().toISOString().slice(0, 10)}.csv`, filters: [{ name: 'CSV 表格', extensions: ['csv'] }] });
    if (result.canceled || !result.filePath) return { canceled: true };
    fs.writeFileSync(result.filePath, store.exportCsv(), { encoding: 'utf8', mode: 0o600 });
    return { canceled: false, path: result.filePath };
  });
  handle('revealData', async () => { const error = await shell.openPath(dataDir); if (error) throw new Error(error); return { path: dataDir }; });
  handle('openMerchant', async url => {
    ensureNoDiscovery();
    if (typeof url !== 'string' || !isAllowedUrl(url) || !new URL(url).hostname.endsWith('.1688.com')) throw new Error('仅能打开记录中的 1688 页面');
    if (['running'].includes(engine.getTask()?.status)) throw new Error('请先暂停任务，再手动查看商家');
    await browser.navigateNew(url, { visible: true }); return snapshot();
  });
  ipcMain.removeHandler('inquiry:browserAction');
  ipcMain.handle('inquiry:browserAction', async (event, action, url) => {
    if (!browser.ownsShell(event.sender) || event.senderFrame !== event.sender.mainFrame) throw new Error('无效浏览器操作');
    if (action === 'check-login') return (await checkLogin()).login;
    if (action === 'hide') { browser.hideAll(); return { detail: '浏览器已隐藏；页面与登录会话仍保留。' }; }
    if (action === 'collect-current') {
      ensureDiscoveryAllowed();
      browser.focusPage(browser.forShell(event.sender).view.webContents);
      await collectCurrentPage(); dashboard.show(); dashboard.focus(); return { detail: '当前页商家已保存在工作台，未发送消息。' };
    }
    if (action !== 'dashboard') ensureNoDiscovery();
    if (action !== 'dashboard' && engine.getTask()?.status === 'running') engine.pause();
    return browser.action(event.sender, action, url);
  });
  const quitCheck = async event => {
    const busy = ['running', 'paused', 'waiting_user'].includes(engine.getTask()?.status);
    if (busy && !shuttingDown) {
      event.preventDefault();
      if (quitPromptPending) return;
      quitPromptPending = true;
      const result = await dialog.showMessageBox(dashboard, { type: 'question', title: '结束当前任务？', message: '关闭工作台会停止当前任务。', detail: '已记录的商家和消息会保存在本机。尚未核实的发送不会自动重发。', buttons: ['继续任务', '停止并退出'], defaultId: 0, cancelId: 0 });
      quitPromptPending = false;
      if (result.response === 1) {
        shuttingDown = true; loginMonitor.stop(); engine.stop(); browser.close();
        let timer;
        await Promise.race([engine.waitForIdle(), new Promise(resolve => { timer = setTimeout(resolve, 3000); })]);
        clearTimeout(timer); dashboard.close(); app.quit();
      }
    } else { shuttingDown = true; loginMonitor.stop(); browser.close(); }
  };
  dashboard.on('close', quitCheck);
  dashboard.once('ready-to-show', () => { dashboard.show(); });
  await dashboard.loadFile(path.join(__dirname, '../renderer/index.html'));
  loginMonitor.start();
  publish();
  return { dashboard, browser, adapter, engine, store, snapshot, publish, loginMonitor, close: () => { shuttingDown = true; loginMonitor.stop(); engine.stop(); browser.close(); dashboard.close(); } };
}

if (require.main === module) {
  app.setName('询盘工作台');
  if (!app.requestSingleInstanceLock()) app.quit();
  else {
    let workbench;
    app.on('second-instance', () => { workbench?.dashboard.show(); workbench?.dashboard.focus(); });
    app.whenReady().then(async () => {
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        { label: '询盘工作台', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' }] },
        { label: '编辑', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
        { label: '窗口', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'front' }] }
      ]));
      workbench = await createWorkbench();
      app.on('activate', () => { if (workbench?.dashboard && !workbench.dashboard.isDestroyed()) workbench.dashboard.show(); });
    }).catch(error => { dialog.showErrorBox('询盘工作台启动失败', error.message); app.quit(); });
    app.on('window-all-closed', () => app.quit());
  }
}
module.exports = { createWorkbench };
