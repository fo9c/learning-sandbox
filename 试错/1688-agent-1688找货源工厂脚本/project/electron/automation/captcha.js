const { sleep, execInView } = require('./utils');
const browser = require('../browser');

let captchaResumeResolve = null;

function signalCaptchaResume() {
  if (captchaResumeResolve) {
    captchaResumeResolve();
    captchaResumeResolve = null;
  }
}

async function detectCaptcha(win) {
  try {
    const url = win.webContents.getURL();
    if (/punish|captcha|verify|slide/i.test(url)) return true;

    return execInView(win, `
      (function() {
        const text = document.body?.innerText || '';
        const keywords = ['请拖动下方滑块', '滑动验证', '请完成验证', '验证失败', '亲，请拖动'];
        if (keywords.some((k) => text.includes(k))) return true;
        const selectors = ['#nc_1_n1z', '.nc-container', '#baxia-dialog-content', '[class*="captcha"]'];
        return selectors.some((sel) => document.querySelector(sel));
      })()
    `);
  } catch {
    return false;
  }
}

async function guardCaptcha(win, mainWindow, taskId, sendProgress, options = {}) {
  const { isAborted } = options;
  const maxWaitMs = 5 * 60 * 1000;

  if (!(await detectCaptcha(win))) return;

  browser.bringAutomationToFront();

  sendProgress(
    mainWindow,
    taskId,
    'warning',
    '检测到验证码，请在采集浏览器窗口手动完成滑块验证，完成后点击「验证完成，继续」',
    { captchaPaused: true }
  );

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('captcha:required', { taskId });
  }

  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (isAborted?.()) throw new Error('任务已取消');

    if (!(await detectCaptcha(win))) {
      sendProgress(mainWindow, taskId, 'success', '验证码已通过，继续执行');
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('captcha:cleared', { taskId });
      }
      return;
    }

    await Promise.race([
      sleep(2000),
      new Promise((resolve) => {
        captchaResumeResolve = resolve;
      }),
    ]);
  }

  throw new Error('验证码等待超时（5分钟），请稍后重试');
}

module.exports = {
  detectCaptcha,
  guardCaptcha,
  signalCaptchaResume,
};
