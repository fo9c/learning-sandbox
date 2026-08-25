const path = require('node:path');
const fs = require('node:fs');
const { getScreenshotsDir } = require('../browser');
const settingsRepo = require('../db/repositories/settings');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function execInView(win, js) {
  return win.webContents.executeJavaScript(js, true);
}

async function randomDelay() {
  const base = Number(settingsRepo.getSetting('automation_delay_ms', '3000'));
  const jitter = Math.floor(Math.random() * (base * 0.7));
  await sleep(base + jitter);
}

/** 每个厂家采集完成后的较长停顿，降低触发验证码概率 */
async function collectPause() {
  const base = Number(settingsRepo.getSetting('automation_delay_ms', '3000'));
  const min = Math.round(base * 1.5);
  const jitter = Math.floor(Math.random() * (base * 1.0));
  await sleep(min + jitter);
}

/** 进店后随机浏览，模拟真人阅读 */
async function humanBrowse(win) {
  const scrolls = 1 + Math.floor(Math.random() * 3);
  for (let i = 0; i < scrolls; i++) {
    const delta = 120 + Math.floor(Math.random() * 380);
    await execInView(win, `window.scrollBy({ top: ${delta}, behavior: 'smooth' })`);
    await sleep(900 + Math.floor(Math.random() * 1600));
  }
  if (Math.random() > 0.45) {
    const up = 60 + Math.floor(Math.random() * 160);
    await execInView(win, `window.scrollBy({ top: -${up}, behavior: 'smooth' })`);
    await sleep(500 + Math.floor(Math.random() * 900));
  }
}

async function waitForPageReady(win, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const ready = await execInView(win, `
        document.readyState === 'complete' && document.body && document.body.innerHTML.length > 100
      `);
      if (ready) return;
    } catch {
      // page navigating
    }
    await sleep(500);
  }
  throw new Error('页面未就绪，超时');
}

function waitForNavigation(win, timeout = 30000) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeout);
    const onStop = () => {
      clearTimeout(timer);
      resolve();
    };
    win.webContents.once('did-stop-loading', onStop);
    win.webContents.once('did-finish-load', () => setTimeout(onStop, 1000));
  });
}

/** 1688 筛选多为局部刷新，不必等整页导航 */
async function waitAfterFilterClick(win, timeout = 4000) {
  const wc = win.webContents;
  let settled = false;

  const finish = async () => {
    if (settled) return;
    settled = true;
    await sleep(500);
  };

  const timer = setTimeout(() => { void finish(); }, timeout);
  const onStop = () => {
    clearTimeout(timer);
    void finish();
  };

  wc.once('did-stop-loading', onStop);

  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const ready = await execInView(win, `
        document.readyState === 'complete' &&
        !!document.querySelector('.filt-item-dropdown, .area-filter, .search-filt-item')
      `);
      if (ready && Date.now() - start > 600) {
        clearTimeout(timer);
        wc.removeListener('did-stop-loading', onStop);
        await finish();
        return;
      }
    } catch {
      // navigating
    }
    await sleep(250);
  }
}

async function waitForFilterBar(win, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const ready = await execInView(win, `
        document.readyState === 'complete' &&
        !!document.querySelector('.filt-item-dropdown, .area-filter')
      `);
      if (ready) {
        await sleep(300);
        return;
      }
    } catch {
      // ignore
    }
    await sleep(200);
  }
}

/** 加载 URL 并等待页面就绪（必须 await，否则窗口会一直空白） */
async function loadUrl(win, url, timeout = 45000) {
  if (win.isDestroyed()) throw new Error('采集窗口已关闭');

  const wc = win.webContents;
  try {
    await wc.loadURL(url);
  } catch (err) {
    throw new Error(`页面加载失败: ${err.message}`);
  }

  const start = Date.now();
  while (Date.now() - start < timeout) {
    const current = wc.getURL();
    if (current !== 'about:blank' && !current.startsWith('data:')) {
      await waitForPageReady(win, Math.min(15000, timeout));
      return;
    }
    await sleep(300);
  }
  throw new Error(`页面加载超时: ${url}`);
}

function waitAndClick(win, description, finderCode, timeout = 10000) {
  return execInView(win, `
    new Promise((resolve, reject) => {
      const timeout = ${timeout};
      const start = Date.now();
      const desc = ${JSON.stringify(description)};

      function attempt() {
        try {
          const el = (function() { ${finderCode} })();
          if (el) {
            el.scrollIntoView({ block: 'center' });
            el.click();
            resolve(desc + ' - 点击成功');
            return;
          }
        } catch (e) {}
        if (Date.now() - start > timeout) {
          reject(new Error(desc + ' - 未找到元素，超时'));
          return;
        }
        setTimeout(attempt, 500);
      }
      attempt();
    })
  `);
}

async function findElementPoint(win, finderCode, timeout = 10000) {
  return execInView(win, `
    new Promise((resolve, reject) => {
      const timeoutMs = ${timeout};
      const start = Date.now();

      function attempt() {
        try {
          const el = (function() { ${finderCode} })();
          if (el) {
            el.scrollIntoView({ block: 'center', inline: 'nearest' });
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              resolve({
                x: rect.left + rect.width / 2,
                y: rect.top + rect.height / 2,
              });
              return;
            }
          }
        } catch (e) {}
        if (Date.now() - start > timeoutMs) {
          reject(new Error('未找到可悬停元素，超时'));
          return;
        }
        setTimeout(attempt, 300);
      }
      attempt();
    })
  `);
}

async function hoverElement(win, finderCode, timeout = 10000) {
  const point = await findElementPoint(win, finderCode, timeout);
  const x = Math.round(point.x);
  const y = Math.round(point.y);

  win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
  await execInView(win, `
    (function() {
      const x = ${x};
      const y = ${y};
      const el = document.elementFromPoint(x, y);
      if (!el) return;
      let node = el;
      while (node) {
        ['mouseover', 'mouseenter', 'mousemove'].forEach((type) => {
          node.dispatchEvent(new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            view: window,
            clientX: x,
            clientY: y,
          }));
        });
        node = node.parentElement;
      }
    })()
  `);
  await sleep(450 + Math.floor(Math.random() * 400));
  return { x, y };
}

async function clickElement(win, finderCode, timeout = 10000) {
  const { x, y } = await hoverElement(win, finderCode, timeout);
  win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
  await sleep(80 + Math.floor(Math.random() * 120));
  win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
  await execInView(win, `
    (function() {
      const el = (function() { ${finderCode} })();
      if (el) el.click();
    })()
  `);
  await sleep(300);
}

/** 在页面内直接 click，不移动鼠标（避免悬停菜单收起） */
async function clickInPage(win, finderCode, timeout = 10000) {
  return execInView(win, `
    new Promise((resolve, reject) => {
      const timeoutMs = ${timeout};
      const start = Date.now();

      function attempt() {
        try {
          const el = (function() { ${finderCode} })();
          if (el) {
            el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
            el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
            el.click();
            resolve(true);
            return;
          }
        } catch (e) {}
        if (Date.now() - start > timeoutMs) {
          reject(new Error('点击失败，未找到元素'));
          return;
        }
        setTimeout(attempt, 200);
      }
      attempt();
    })
  `);
}

async function safeScroll(win, times = 10, distance = 600, interval = 600) {
  for (let i = 0; i < times; i++) {
    await execInView(win, `(function(d){ window.scrollBy(0, d); })(${distance})`);
    await sleep(interval);
  }
  await execInView(win, 'window.scrollTo(0, 0)');
  await sleep(1000);
}

async function takeScreenshot(win, taskId, label) {
  if (settingsRepo.getSetting('screenshot_on_fail', 'true') !== 'true') return null;
  try {
    const dir = getScreenshotsDir();
    fs.mkdirSync(dir, { recursive: true });
    const filename = `task${taskId}_${label}_${Date.now()}.png`;
    const filepath = path.join(dir, filename);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(filepath, image.toPNG());
    return filepath;
  } catch {
    return null;
  }
}

module.exports = {
  sleep,
  randomDelay,
  collectPause,
  humanBrowse,
  execInView,
  waitForPageReady,
  waitForNavigation,
  waitAfterFilterClick,
  waitForFilterBar,
  waitAndClick,
  hoverElement,
  clickElement,
  clickInPage,
  safeScroll,
  takeScreenshot,
  loadUrl,
};
