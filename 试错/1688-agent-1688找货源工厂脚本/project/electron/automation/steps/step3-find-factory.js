const LIST_SELECTORS = [
  'a.search-offer-item',
  'a.search-offer-wrapper',
  '.feeds-wrapper a[data-index][class*="search-offer"]',
].join(', ');

async function waitForOfferList(win, execInView, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const ready = await execInView(win, `
        document.querySelector('.feeds-wrapper, .space-common-offerlist, .page-offerlist') &&
        document.querySelectorAll(${JSON.stringify(LIST_SELECTORS)}).length > 0
      `);
      if (ready) {
        await new Promise((r) => setTimeout(r, 500));
        return;
      }
    } catch {
      // page navigating
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('搜索结果列表未加载');
}

async function getOfferCount(win, execInView) {
  return execInView(win, `
    Array.from(document.querySelectorAll(${JSON.stringify(LIST_SELECTORS)}))
      .filter((el) => el.offsetParent !== null).length
  `);
}

async function getPaginationInfo(win, execInView) {
  return execInView(win, `
    (function() {
      const root = document.querySelector('.space-common-pagination, .pagination-container');
      if (!root) return { current: 1, total: 1, hasNext: false };

      const currentEl = root.querySelector('.fui-current.fui-page-item');
      const totalEl = root.querySelector('.fui-paging-total .fui-paging-num');
      const nextBtn = root.querySelector('.fui-arrow.fui-next');

      const current = currentEl ? parseInt(currentEl.textContent, 10) || 1 : 1;
      const total = totalEl ? parseInt(totalEl.textContent, 10) || 1 : 1;
      const hasNext = !!(
        nextBtn &&
        !nextBtn.classList.contains('fui-next-disabled') &&
        current < total
      );

      return { current, total, hasNext };
    })()
  `);
}

async function waitForOfferListRefresh(win, execInView, prevPage, timeout = 12000) {
  await execInView(win, `
    new Promise((resolve, reject) => {
      const prev = ${prevPage};
      const start = Date.now();

      function attempt() {
        const root = document.querySelector('.space-common-pagination, .pagination-container');
        const currentEl = root && root.querySelector('.fui-current.fui-page-item');
        const current = currentEl ? parseInt(currentEl.textContent, 10) || 0 : 0;
        const count = Array.from(document.querySelectorAll(${JSON.stringify(LIST_SELECTORS)}))
          .filter((el) => el.offsetParent !== null).length;

        if (current > prev && count > 0) {
          resolve(true);
          return;
        }
        if (Date.now() - start > ${timeout}) {
          reject(new Error('翻页后列表未刷新'));
          return;
        }
        setTimeout(attempt, 300);
      }
      attempt();
    })
  `);
}

async function ensureOffersLoaded(win, index, { execInView, sleep }) {
  const need = index + 1;
  const maxScrolls = 30;

  for (let round = 0; round < maxScrolls; round++) {
    const count = await getOfferCount(win, execInView);
    if (count >= need) return count;

    await execInView(win, 'window.scrollBy(0, Math.max(window.innerHeight, 700))');
    await sleep(1200);
  }

  return getOfferCount(win, execInView);
}

async function goToSearchPage(win, targetPage, tools) {
  const { sleep, execInView, clickInPage, waitForPageReady } = tools;
  if (targetPage <= 1) return;

  await waitForOfferList(win, execInView);
  let info = await getPaginationInfo(win, execInView);
  if (info.current === targetPage) return;

  try {
    await clickInPage(win, `
      const root = document.querySelector('.space-common-pagination, .pagination-container');
      if (!root) return null;
      for (const el of root.querySelectorAll('.fui-page-item')) {
        if ((el.textContent || '').trim() === String(${targetPage})) return el;
      }
      return null;
    `, 5000);
    await waitForOfferListRefresh(win, execInView, info.current);
    await waitForPageReady(win);
    await sleep(1000);
    return;
  } catch {
    // 页码不在可见区域，逐页点击「下一页」
  }

  while (info.current < targetPage) {
    const turn = await goToNextSearchPage(win, tools);
    if (!turn.success) break;
    info = await getPaginationInfo(win, execInView);
  }
}

async function isSearchListPage(win, execInView) {
  try {
    return await execInView(win, `
      !!document.querySelector('.feeds-wrapper, .space-common-offerlist, .page-offerlist') &&
      document.querySelectorAll(${JSON.stringify(LIST_SELECTORS)}).length > 0
    `);
  } catch {
    return false;
  }
}

function shopLinkFinder(index) {
  return `
    const cards = Array.from(document.querySelectorAll(${JSON.stringify(LIST_SELECTORS)}))
      .filter((el) => el.offsetParent !== null);
    const item = cards[${index}];
    if (!item) return null;
    item.scrollIntoView({ block: 'center', inline: 'nearest' });
    return item.querySelector('.offer-shop-row a[href*="1688.com"]')
      || item.querySelector('a[href*="shop"][href*="1688.com"]')
      || item.querySelector('a[href*=".1688.com"]');
  `;
}

async function clickShopFromList(win, index, tools) {
  const {
    clickElement,
    waitForNavigation,
    waitForPageReady,
    sleep,
    randomDelay,
    loadUrl,
    execInView,
    collectPause,
  } = tools;

  await waitForOfferList(win, execInView);
  await randomDelay();

  try {
    await clickElement(win, shopLinkFinder(index));
    await waitForNavigation(win, 25000);
    await waitForPageReady(win);
    await sleep(1000 + Math.floor(Math.random() * 1200));
  } catch {
    const shopUrl = await execInView(win, `
      (function() {
        const el = (function() { ${shopLinkFinder(index)} })();
        return el ? el.href.split('?')[0] : null;
      })()
    `);
    if (!shopUrl) throw new Error('无法从列表进入店铺');
    await loadUrl(win, shopUrl);
    if (collectPause) await collectPause();
    else await sleep(2500);
  }
}

async function restoreSearchListPage(win, baseUrl, targetPage, tools) {
  const { loadUrl, waitForPageReady, sleep, execInView } = tools;

  for (let i = 0; i < 3; i++) {
    if (await isSearchListPage(win, execInView)) break;
    if (!win.webContents.canGoBack()) break;
    win.webContents.goBack();
    await waitForPageReady(win);
    await sleep(1200 + Math.floor(Math.random() * 1200));
  }

  if (await isSearchListPage(win, execInView)) {
    await sleep(800 + Math.floor(Math.random() * 700));
    await goToSearchPage(win, targetPage, tools);
    return;
  }

  await loadUrl(win, baseUrl);
  await waitForPageReady(win);
  await sleep(1500);
  await goToSearchPage(win, targetPage, tools);
}

async function goToNextSearchPage(win, { sleep, execInView, clickInPage, waitForPageReady }) {
  await waitForPageReady(win);
  await waitForOfferList(win, execInView);

  const pageInfo = await getPaginationInfo(win, execInView);
  if (!pageInfo.hasNext) return { success: false, page: pageInfo.current };

  await execInView(win, `
    (function() {
      const root = document.querySelector('.space-common-pagination, .pagination-container');
      if (root) root.scrollIntoView({ block: 'center', inline: 'nearest' });
    })()
  `);
  await sleep(500);

  await clickInPage(win, `
    const root = document.querySelector('.space-common-pagination, .pagination-container');
    if (!root) return null;
    const next = root.querySelector('.fui-arrow.fui-next');
    if (next && !next.classList.contains('fui-next-disabled')) return next;
    return null;
  `, 8000);

  await waitForOfferListRefresh(win, execInView, pageInfo.current);
  await waitForPageReady(win);
  await sleep(1500);

  const nextInfo = await getPaginationInfo(win, execInView);
  return { success: true, page: nextInfo.current, total: nextInfo.total };
}

module.exports = async function step3FindFactory(win, index, { sleep, execInView, waitForPageReady }) {
  await waitForPageReady(win);
  await waitForOfferList(win, execInView);

  const count = await ensureOffersLoaded(win, index, { execInView, sleep });
  if (index >= count) {
    return null;
  }

  const result = await execInView(win, `
    (function() {
      const idx = ${index};
      const cards = Array.from(document.querySelectorAll(${JSON.stringify(LIST_SELECTORS)}))
        .filter((el) => el.offsetParent !== null);

      const item = cards[idx];
      if (!item) return null;

      item.scrollIntoView({ block: 'center', inline: 'nearest' });

      const shopLink = item.querySelector('.offer-shop-row a[href*="1688.com"]')
        || item.querySelector('a[href*="shop"][href*="1688.com"]')
        || item.querySelector('a[href*=".1688.com"]');
      const shopNameEl = item.querySelector('.offer-shop-row .desc-text');

      const shopUrl = shopLink ? shopLink.href.split('?')[0] : null;
      const shopName = shopNameEl ? shopNameEl.textContent.trim() : '';
      const offerUrl = item.href || null;
      const offerId = item.getAttribute('data-index') || String(idx);

      return { shopUrl, shopName, offerUrl, offerId };
    })()
  `);

  if (!result || !result.shopUrl) {
    return null;
  }

  return result;
};

module.exports.goToNextSearchPage = goToNextSearchPage;
module.exports.restoreSearchListPage = restoreSearchListPage;
module.exports.clickShopFromList = clickShopFromList;
module.exports.getPaginationInfo = getPaginationInfo;
