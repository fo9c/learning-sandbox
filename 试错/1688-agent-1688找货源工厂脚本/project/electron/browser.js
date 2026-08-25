const { BrowserWindow, screen } = require('electron');
const settingsRepo = require('./db/repositories/settings');
const programSession = require('./config/programSession');

const LOGIN_URL = 'https://login.1688.com/member/signin.htm';
const LOGIN_TIMEOUT_MS = 10 * 60 * 1000;
const POLL_INTERVAL_MS = 1500;

let loginWindow = null;
let automationWindow = null;
let loginCallback = null;
let runningTaskId = null;
let manualLoginInProgress = false;

function getScreenshotsDir() {
  const path = require('node:path');
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'screenshots');
}

function getWebPreferences() {
  return {
    nodeIntegration: false,
    contextIsolation: true,
    partition: programSession.PROGRAM_PARTITION,
  };
}

function getFullscreenWindowOptions(extra = {}) {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  return {
    width,
    height,
    show: false,
    ...extra,
  };
}

function showBrowserWindow(win) {
  if (!win || win.isDestroyed()) return;
  if (!win.isMaximized()) win.maximize();
  win.show();
  win.focus();
}

function setLoginCallback(cb) {
  loginCallback = cb;
}

function setRunningTaskId(id) {
  runningTaskId = id;
}

function getRunningTaskId() {
  return runningTaskId;
}

async function checkLoginStatus() {
  return programSession.checkLoginStatus();
}

function getCachedLoginStatus() {
  return programSession.hasProgramSession();
}

async function tryCaptureSession() {
  const cookies = await programSession.get1688CookiesFromSession();
  if (!programSession.hasLoginToken(cookies)) return false;
  programSession.saveProgramSession(cookies, 'manual_login');
  return true;
}

async function openLoginWindow() {
  if (manualLoginInProgress) {
    return { success: false, loggedIn: false, message: '登录窗口已打开' };
  }

  if (loginWindow && !loginWindow.isDestroyed()) {
    loginWindow.focus();
    const loggedIn = await checkLoginStatus();
    return { success: true, loggedIn, message: loggedIn ? '已登录' : '请完成扫码' };
  }

  manualLoginInProgress = true;
  await programSession.clearProgramBrowserCookies();

  return new Promise((resolve) => {
    let settled = false;
    let pollTimer = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      manualLoginInProgress = false;
      if (pollTimer) clearInterval(pollTimer);
      if (loginWindow && !loginWindow.isDestroyed()) {
        loginWindow.close();
      }
      if (loginCallback) loginCallback(result.loggedIn);
      resolve(result);
    };

    const tryCapture = async () => {
      const ok = await tryCaptureSession();
      if (!ok) return false;
      finish({ success: true, loggedIn: true, message: '1688 登录成功' });
      return true;
    };

    loginWindow = new BrowserWindow({
      ...getFullscreenWindowOptions(),
      title: '登录 1688',
      webPreferences: getWebPreferences(),
    });

    loginWindow.once('ready-to-show', () => {
      showBrowserWindow(loginWindow);
    });

    const deadline = Date.now() + LOGIN_TIMEOUT_MS;

    pollTimer = setInterval(() => {
      void (async () => {
        if (settled) return;
        if (Date.now() > deadline) {
          finish({ success: false, loggedIn: false, message: '登录超时，请重试' });
          return;
        }
        await tryCapture();
      })();
    }, POLL_INTERVAL_MS);

    loginWindow.on('closed', () => {
      loginWindow = null;
      void (async () => {
        if (settled) return;
        const captured = await tryCapture();
        if (!captured) {
          finish({ success: false, loggedIn: false, message: '登录窗口已关闭，未完成登录' });
        }
      })();
    });

    loginWindow.loadURL(LOGIN_URL);
  });
}

function createAutomationWindow() {
  const headless = settingsRepo.getSetting('headless', 'false') === 'true';

  if (automationWindow && !automationWindow.isDestroyed()) {
    if (!headless) {
      showBrowserWindow(automationWindow);
    }
    return automationWindow;
  }

  automationWindow = new BrowserWindow({
    ...getFullscreenWindowOptions({
      backgroundColor: '#f5f5f5',
      title: '1688 采集浏览器',
    }),
    webPreferences: getWebPreferences(),
  });

  automationWindow.once('ready-to-show', () => {
    if (!headless) showBrowserWindow(automationWindow);
  });

  automationWindow.loadURL(
    'data:text/html;charset=utf-8,' + encodeURIComponent(`
      <html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;
      font-family:system-ui;background:#f5f5f5;color:#666">
        <div style="text-align:center"><h2 style="color:#ff6600">1688 采集浏览器</h2><p>正在加载...</p></div>
      </body></html>
    `)
  );

  automationWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (automationWindow && !automationWindow.isDestroyed()) {
      const { loadUrl } = require('./automation/utils');
      loadUrl(automationWindow, url).catch(() => {});
    }
    return { action: 'deny' };
  });

  automationWindow.on('closed', () => {
    automationWindow = null;
  });

  return automationWindow;
}

async function prepareAutomationWindow() {
  await programSession.ensureProgramCookiesInPartition();
  const win = createAutomationWindow();
  const { loadUrl } = require('./automation/utils');
  await loadUrl(win, 'https://www.1688.com');
  return win;
}

async function validateLogin() {
  const loggedIn = await checkLoginStatus();
  if (!loggedIn) {
    return { valid: false, message: '未找到有效登录凭证，请先扫码登录' };
  }
  const win = createAutomationWindow();
  const { validateLogin: validate } = require('./automation/auth');
  const result = await validate(win);
  return result;
}

async function clearLogin() {
  await programSession.clearProgramBrowserCookies();
  closeAutomationWindow();
  if (loginCallback) loginCallback(false);
  return { success: true, message: '已清除 1688 登录态' };
}

function getAutomationWindow() {
  return automationWindow;
}

function bringAutomationToFront() {
  if (automationWindow && !automationWindow.isDestroyed()) {
    showBrowserWindow(automationWindow);
  }
}

function closeAutomationWindow() {
  if (automationWindow && !automationWindow.isDestroyed()) {
    automationWindow.close();
    automationWindow = null;
  }
}

module.exports = {
  getScreenshotsDir,
  checkLoginStatus,
  getCachedLoginStatus,
  setLoginCallback,
  setRunningTaskId,
  getRunningTaskId,
  openLoginWindow,
  validateLogin,
  clearLogin,
  createAutomationWindow,
  prepareAutomationWindow,
  getAutomationWindow,
  bringAutomationToFront,
  closeAutomationWindow,
};
