const FACTORY_ARCHIVE_TAB_FINDER = `
  const tab = document.querySelector('#pcTopNav li.creditdetail > a')
    || document.querySelector('li.creditdetail a');
  if (tab && tab.offsetParent !== null) return tab;

  for (const el of document.querySelectorAll('#pcTopNav a, .nav-list a, ul li a')) {
    const text = (el.textContent || '').replace(/\\s+/g, '');
    if (text === '工厂档案' && el.offsetParent !== null) return el;
  }
  return null;
`;

const PHONE_CONTACT_BTN_FINDER = `
  const row3 = document.querySelector('.header-right-row3');
  if (row3) {
    for (const img of row3.querySelectorAll('img.row3-btn')) {
      if (img.closest('a[target="_blank"]')) continue;
      return img;
    }
    const first = row3.querySelector('img.row3-btn');
    if (first) return first;
  }

  for (const img of document.querySelectorAll('img.row3-btn, img[src*="O1CN01isYSPa"]')) {
    if (img.closest('a[target="_blank"]')) continue;
    return img;
  }
  return null;
`;

async function waitForFactoryArchive(win, execInView, sleep, timeout = 15000) {
  await execInView(win, `
    new Promise((resolve, reject) => {
      const timeoutMs = ${timeout};
      const start = Date.now();

      function ready() {
        return !!(
          document.querySelector('.header-right-row3 img.row3-btn') ||
          document.querySelector('.header-right-row1 .row1-name') ||
          /factory\\.1688\\.com/i.test(location.hostname)
        );
      }

      function attempt() {
        if (ready()) {
          resolve(true);
          return;
        }
        if (Date.now() - start > timeoutMs) {
          reject(new Error('工厂档案页未加载'));
          return;
        }
        setTimeout(attempt, 300);
      }
      attempt();
    })
  `);
  await sleep(1200);
}

async function waitForPhoneModal(win, execInView, timeout = 10000) {
  return execInView(win, `
    new Promise((resolve, reject) => {
      const start = Date.now();
      function attempt() {
        const el = document.querySelector('.tel-number, span.tel-number');
        const text = (el?.textContent || '').replace(/\\s+/g, '');
        if (/1[3-9]\\d{9}/.test(text)) {
          resolve(text.match(/(1[3-9]\\d{9})/)[1]);
          return;
        }
        if (Date.now() - start > ${timeout}) {
          reject(new Error('电话弹框未出现'));
          return;
        }
        setTimeout(attempt, 300);
      }
      attempt();
    })
  `);
}

function buildFactoryArchiveUrl(url) {
  try {
    const parsed = new URL(url);
    if (!parsed.hostname.includes('1688.com')) return null;
    if (parsed.pathname.includes('creditdetail') || parsed.hostname.includes('factory.1688.com')) {
      return url;
    }
    const base = `${parsed.protocol}//${parsed.hostname}`;
    return `${base}/page/creditdetail.htm`;
  } catch {
    return null;
  }
}

module.exports = async function step5bFactoryArchivePhone(win, {
  sleep,
  clickInPage,
  clickElement,
  execInView,
  waitForPageReady,
  loadUrl,
  randomDelay,
}) {
  await waitForPageReady(win);

  await execInView(win, `
    (function() {
      const nav = document.querySelector('#pcTopNav');
      if (nav) nav.scrollIntoView({ block: 'center', inline: 'nearest' });
    })()
  `);
  if (randomDelay) await randomDelay();
  else await sleep(500);

  try {
    if (clickElement) {
      await clickElement(win, FACTORY_ARCHIVE_TAB_FINDER, 10000);
    } else {
      await clickInPage(win, FACTORY_ARCHIVE_TAB_FINDER, 10000);
    }
  } catch {
    const archiveUrl = buildFactoryArchiveUrl(win.webContents.getURL());
    if (!archiveUrl) return null;
    await loadUrl(win, archiveUrl);
  }

  await waitForFactoryArchive(win, execInView, sleep);
  if (randomDelay) await randomDelay();

  try {
    if (clickElement) {
      await clickElement(win, PHONE_CONTACT_BTN_FINDER, 10000);
    } else {
      await clickInPage(win, PHONE_CONTACT_BTN_FINDER, 10000);
    }
  } catch {
    return null;
  }

  let phone = null;
  try {
    phone = await waitForPhoneModal(win, execInView);
  } catch {
    return null;
  }

  try {
    await clickInPage(win, `
      return document.querySelector('.tel-cancle, .tel-cancel');
    `, 3000);
  } catch {
    // ignore
  }

  await sleep(500);
  return phone;
};
