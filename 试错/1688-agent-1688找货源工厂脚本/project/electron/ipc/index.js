const tasksRepo = require('../db/repositories/tasks');
const factoriesRepo = require('../db/repositories/factories');
const logsRepo = require('../db/repositories/logs');
const settingsRepo = require('../db/repositories/settings');
const runner = require('../automation/runner');
const browser = require('../browser');
const { exportToCsv } = require('../export/csv');
const path = require('node:path');
const fs = require('node:fs');

function registerHandlers(ipcMain, getMainWindow) {
  ipcMain.handle('task:create', (_, data) => tasksRepo.createTask(data));

  ipcMain.handle('task:list', () => tasksRepo.listTasks());

  ipcMain.handle('task:detail', (_, id) => {
    const task = tasksRepo.getTask(id);
    if (!task) return null;
    const factories = factoriesRepo.getFactoriesByTask(id);
    const logs = logsRepo.getLogsByTask(id);
    return { ...task, factories, logs };
  });

  ipcMain.handle('task:delete', (_, id) => {
    tasksRepo.deleteTask(id);
    return { success: true };
  });

  ipcMain.handle('task:start', async (_, id) => {
    const task = tasksRepo.getTask(id);
    if (!task) return { success: false, error: '任务不存在' };
    if (task.status === 'running') return { success: false, error: '任务正在执行中' };
    if (browser.getRunningTaskId()) return { success: false, error: '已有任务在执行中' };

    const loggedIn = await browser.checkLoginStatus();
    if (!loggedIn) return { success: false, error: '请先登录 1688 账号' };

    tasksRepo.updateTask(id, { status: 'running', found_count: 0, error_msg: null });
    logsRepo.addLog({ task_id: id, level: 'info', message: '任务开始执行' });

    const mainWindow = getMainWindow();
    runner.run(task, mainWindow).catch(() => {});

    return { success: true };
  });

  ipcMain.handle('task:cancel', () => {
    runner.cancel();
    return { success: true };
  });

  ipcMain.handle('captcha:resume', () => {
    const { signalCaptchaResume } = require('../automation/captcha');
    signalCaptchaResume();
    return { success: true };
  });

  ipcMain.handle('factory:list', (_, params) => factoriesRepo.listFactories(params));

  ipcMain.handle('factory:update', (_, id, data) => {
    factoriesRepo.updateFactory(id, data);
    return { success: true };
  });

  ipcMain.handle('factory:export', async (_, params) => exportToCsv(params));

  ipcMain.handle('auth:login', async () => {
    browser.setLoginCallback((loggedIn) => {
      const mainWindow = getMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('auth:changed', { loggedIn });
      }
    });
    const result = await browser.openLoginWindow();
    return { success: result.success, loggedIn: result.loggedIn, message: result.message };
  });

  ipcMain.handle('auth:status', async () => {
    const loggedIn = await browser.checkLoginStatus();
    return { loggedIn };
  });

  ipcMain.handle('auth:validate', async () => browser.validateLogin());

  ipcMain.handle('auth:clear', async () => {
    const result = await browser.clearLogin();
    const mainWindow = getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('auth:changed', { loggedIn: false });
    }
    return result;
  });

  ipcMain.handle('settings:get', () => settingsRepo.getSettings());

  ipcMain.handle('settings:update', (_, data) => {
    const updated = settingsRepo.updateSettings(data);
    const win = browser.getAutomationWindow();
    if (win && !win.isDestroyed()) {
      const headless = updated.headless === 'true';
      if (headless) win.hide();
      else browser.bringAutomationToFront();
    }
    return updated;
  });

  ipcMain.handle('regions:list', () => {
    const regionsPath = path.join(__dirname, '..', '..', 'data', 'regions.json');
    const raw = fs.readFileSync(regionsPath, 'utf8');
    return JSON.parse(raw);
  });
}

module.exports = { registerHandlers };
