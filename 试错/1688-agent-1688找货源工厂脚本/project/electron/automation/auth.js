const { sleep, loadUrl } = require('./utils');

async function validateLogin(win) {
  try {
    await loadUrl(win, 'https://www.1688.com');
    await sleep(2000);

    const url = win.webContents.getURL();
    if (/login|signin/i.test(url)) {
      return { valid: false, message: '登录已失效，页面跳转至登录页' };
    }

    const loggedIn = await win.webContents.executeJavaScript(`
      (function() {
        const text = document.body?.innerText || '';
        if (text.includes('请拖动下方滑块') || text.includes('滑动验证')) return false;
        const loginBtns = [...document.querySelectorAll('a, button, span')].filter((el) => {
          if (!el.offsetParent) return false;
          const t = el.textContent.trim();
          return t === '登录' || t === '立即登录';
        });
        const hints = text.includes('我的阿里') || text.includes('已买到') || text.includes('我的收藏');
        if (hints) return true;
        return loginBtns.length === 0;
      })()
    `);

    if (loggedIn) {
      return { valid: true, message: '登录状态有效' };
    }
    return { valid: false, message: '未检测到已登录状态，请重新扫码登录' };
  } catch (err) {
    return { valid: false, message: `验证失败: ${err.message}` };
  }
}

async function checkLoginOnPage(win) {
  const url = win.webContents.getURL();
  if (/login|signin/i.test(url)) return false;

  try {
    return await win.webContents.executeJavaScript(`
      (function() {
        const text = document.body?.innerText || '';
        if (text.includes('请拖动下方滑块')) return false;
        const loginBtns = [...document.querySelectorAll('a, button, span')].filter((el) => {
          if (!el.offsetParent) return false;
          return el.textContent.trim() === '登录';
        });
        return loginBtns.length === 0;
      })()
    `);
  } catch {
    return false;
  }
}

module.exports = { validateLogin, checkLoginOnPage };
