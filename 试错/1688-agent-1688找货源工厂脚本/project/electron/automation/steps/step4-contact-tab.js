module.exports = async function step4ContactTab(win, {
  sleep,
  clickInPage,
  clickElement,
  execInView,
  waitForPageReady,
  loadUrl,
  randomDelay,
}) {
  await waitForPageReady(win);

  const currentUrl = win.webContents.getURL();
  const contactUrl = buildContactUrl(currentUrl);

  await execInView(win, `
    (function() {
      const nav = document.querySelector('#pcTopNav');
      if (nav) nav.scrollIntoView({ block: 'center', inline: 'nearest' });
    })()
  `);
  if (randomDelay) await randomDelay();
  else await sleep(500);

  const contactTabFinder = `
    const tab = document.querySelector('#pcTopNav li.contactinfo > a')
      || document.querySelector('#pcTopNav li.contactinfo a')
      || document.querySelector('li.contactinfo a');
    if (tab && tab.offsetParent !== null) return tab;

    for (const el of document.querySelectorAll('#pcTopNav a, .nav-list a, ul li a')) {
      const text = (el.textContent || '').replace(/\\s+/g, '');
      if (text === '联系方式' && el.offsetParent !== null) return el;
    }
    return null;
  `;

  try {
    if (clickElement) {
      await clickElement(win, contactTabFinder, 10000);
    } else {
      await clickInPage(win, contactTabFinder, 10000);
    }
  } catch {
    if (contactUrl) {
      await loadUrl(win, contactUrl);
    } else {
      throw new Error('未找到「联系方式」Tab');
    }
  }

  await waitForContactPanel(win, execInView, sleep);
  await waitForPageReady(win);
};

async function waitForContactPanel(win, execInView, sleep, timeout = 12000) {
  await execInView(win, `
    new Promise((resolve, reject) => {
      const timeoutMs = ${timeout};
      const start = Date.now();

      function ready() {
        const module = document.querySelector('[data-modulename="wp_pc_contactsmall"]');
        const wrapper = document.querySelector('.module-wrapper');
        const bodyText = document.body.innerText || '';
        const hasPhone = /手机[：:]\\s*\\d/.test(bodyText);
        const hasCompany = wrapper && wrapper.innerText.includes('联系方式');
        return !!(module || (wrapper && hasPhone) || hasCompany);
      }

      function attempt() {
        if (ready()) {
          resolve(true);
          return;
        }
        if (Date.now() - start > timeoutMs) {
          reject(new Error('联系方式内容未加载'));
          return;
        }
        setTimeout(attempt, 300);
      }
      attempt();
    })
  `);
  await sleep(1200);
}

function buildContactUrl(url) {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes('1688.com')) return null;
    if (parsed.pathname.includes('contactinfo')) return url;
    const base = `${parsed.protocol}//${parsed.hostname}`;
    return `${base}/page/contactinfo.htm`;
  } catch {
    return null;
  }
}
