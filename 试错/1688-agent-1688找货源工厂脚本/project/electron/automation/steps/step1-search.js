module.exports = async function step1Search(win, keyword, { sleep, execInView, waitForNavigation, waitForPageReady, loadUrl }) {
  const current = win.webContents.getURL();
  if (!current.includes('1688.com')) {
    await loadUrl(win, 'https://www.1688.com');
  }
  await waitForPageReady(win);
  await sleep(2000);

  await execInView(win, `
    new Promise((resolve, reject) => {
      const keyword = ${JSON.stringify(keyword)};
      const start = Date.now();

      function attempt() {
        const selectors = [
          '#home-header-searchbox', '#alisearch-keywords', '#alisearch-input',
          'input.search-bar-input', 'input[placeholder*="搜索"]', 'input[placeholder*="找货源"]',
        ];
        let input = null;
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (el && el.offsetParent !== null) { input = el; break; }
        }
        if (!input) {
          for (const inp of document.querySelectorAll('input')) {
            if ((inp.type === 'text' || inp.type === 'search' || !inp.type) && inp.offsetParent) {
              input = inp; break;
            }
          }
        }
        if (input) {
          input.focus();
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(input, keyword);
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          resolve('OK');
          return;
        }
        if (Date.now() - start > 15000) { reject(new Error('找不到搜索框')); return; }
        setTimeout(attempt, 500);
      }
      attempt();
    })
  `);

  await sleep(800);

  await execInView(win, `
    new Promise((resolve, reject) => {
      const start = Date.now();
      function attempt() {
        const btnSelectors = ['#alisearch-submit', '.alisearch-submit', '.search-bar-btn', 'button.ali-search-btn'];
        for (const sel of btnSelectors) {
          const btn = document.querySelector(sel);
          if (btn && btn.offsetParent !== null) { btn.click(); resolve('OK'); return; }
        }
        const candidates = document.querySelectorAll('button, input[type="submit"], a, span, div');
        let best = null, bestArea = Infinity;
        for (const el of candidates) {
          const text = (el.textContent || el.value || '').replace(/\\s/g, '');
          if (text === '搜索' && el.offsetParent) {
            const rect = el.getBoundingClientRect();
            const area = rect.width * rect.height;
            if (area > 0 && area < 20000 && area < bestArea) { best = el; bestArea = area; }
          }
        }
        if (best) { best.click(); resolve('OK'); return; }
        if (Date.now() - start > 10000) {
          const input = document.querySelector('#alisearch-input, #home-header-searchbox, input[type="text"]');
          if (input) {
            input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
            resolve('OK'); return;
          }
          reject(new Error('找不到搜索按钮')); return;
        }
        setTimeout(attempt, 500);
      }
      attempt();
    })
  `);

  await waitForNavigation(win);
  await waitForPageReady(win);
  await sleep(3000);
};
