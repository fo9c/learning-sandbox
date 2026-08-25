const { hoverElement, clickInPage } = require('../utils');

const PROVINCE_FINDER = (province) => `
  const target = ${JSON.stringify(province)};
  const items = document.querySelectorAll('.area-filter .location-area ul.province li.prov, .location-area ul.province li.prov');
  for (const li of items) {
    let name = '';
    for (const node of li.childNodes) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
        name = node.textContent.trim();
        break;
      }
    }
    if (!name) {
      const clone = li.cloneNode(true);
      clone.querySelectorAll('.cities').forEach((el) => el.remove());
      name = clone.textContent.trim();
    }
    if (name === target) return li;
  }
  return null;
`;

const CITY_FINDER = (province, city) => `
  const province = ${JSON.stringify(province)};
  const city = ${JSON.stringify(city)};
  const items = document.querySelectorAll('.area-filter .location-area ul.province li.prov, .location-area ul.province li.prov');
  for (const li of items) {
    let name = '';
    for (const node of li.childNodes) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
        name = node.textContent.trim();
        break;
      }
    }
    if (!name) {
      const clone = li.cloneNode(true);
      clone.querySelectorAll('.cities').forEach((el) => el.remove());
      name = clone.textContent.trim();
    }
    if (name !== province) continue;
    const link = li.querySelector('a.crow-item[title="' + city + '"]')
      || [...li.querySelectorAll('a.crow-item')].find((a) => a.getAttribute('title') === city || a.textContent.trim() === city);
    if (link) return link;
  }
  return null;
`;

async function ensureLocationPanelVisible(win, execInView, sleep) {
  await execInView(win, `
    (function() {
      const filter = document.querySelector('.area-filter');
      if (filter) filter.scrollIntoView({ block: 'center', inline: 'nearest' });
    })()
  `);
  await sleep(500);

  await hoverElement(win, `
    const area = document.querySelector('.area-filter');
    const select = document.querySelector('.area-filter .location-select, .location-select');
    return select || area;
  `, 10000);

  let visible = false;
  for (let i = 0; i < 8; i++) {
    visible = await execInView(win, `
      (function() {
        const panel = document.querySelector('.area-filter .location-area, .location-area');
        if (!panel) return false;
        const style = window.getComputedStyle(panel);
        return style.display !== 'none' && style.visibility !== 'hidden' && panel.offsetParent !== null;
      })()
    `);
    if (visible) break;
    await hoverElement(win, `
      return document.querySelector('.area-filter') || document.querySelector('.location-select');
    `);
    await sleep(300);
  }

  if (!visible) {
    await execInView(win, `
      (function() {
        const panel = document.querySelector('.area-filter .location-area, .location-area');
        if (panel) panel.style.display = 'block';
      })()
    `);
    await sleep(300);
  }
}

async function selectAreaRegion(win, province, city, { sleep, execInView, waitAfterFilterClick }, onWarning) {
  await ensureLocationPanelVisible(win, execInView, sleep);

  await hoverElement(win, PROVINCE_FINDER(province), 10000);
  await sleep(600);

  await execInView(win, `
    (function() {
      const province = ${JSON.stringify(province)};
      const items = document.querySelectorAll('.area-filter .location-area ul.province li.prov, .location-area ul.province li.prov');
      for (const li of items) {
        let name = '';
        for (const node of li.childNodes) {
          if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
            name = node.textContent.trim();
            break;
          }
        }
        if (!name) {
          const clone = li.cloneNode(true);
          clone.querySelectorAll('.cities').forEach((el) => el.remove());
          name = clone.textContent.trim();
        }
        if (name === province) {
          const cities = li.querySelector('.cities');
          if (cities) cities.style.display = 'block';
          return;
        }
      }
    })()
  `);
  await sleep(400);

  const cityFound = await execInView(win, `
    Boolean((function() {
      ${CITY_FINDER(province, city)}
    })())
  `);
  if (!cityFound) {
    throw new Error(`未找到城市「${city}」（省份：${province}）`);
  }

  await clickInPage(win, CITY_FINDER(province, city), 10000);
  await waitAfterFilterClick(win, 4000);
}

const MERCHANT_FEATURE_TRIGGER = `
  const dropdowns = document.querySelectorAll('.filt-item-dropdown.search-filt-item, .filt-item-dropdown');
  for (const el of dropdowns) {
    const label = [...el.children].find(
      (node) => node.tagName === 'SPAN' && node.textContent.trim() === '商家特色'
    );
    if (label) return el;
  }
  for (const span of document.querySelectorAll('.filt-item-dropdown > span')) {
    if (span.textContent.trim() === '商家特色') {
      return span.closest('.filt-item-dropdown');
    }
  }
  return null;
`;

const MERCHANT_FEATURE_PANEL = `
  const trigger = (function() { ${MERCHANT_FEATURE_TRIGGER} })();
  if (!trigger) return null;
  return trigger.querySelector('.filt-item-dropdown-content');
`;

const SUPER_FACTORY_OPTION = `
  const panel = (function() { ${MERCHANT_FEATURE_PANEL} })();
  if (!panel) return null;
  const items = panel.querySelectorAll('.search-filt-item.type-config, .search-filt-item');
  for (const item of items) {
    const span = item.querySelector('span');
    const text = (span?.textContent || item.textContent || '').trim();
    if (text !== '超级工厂') continue;
    const rect = item.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return item;
  }
  return null;
`;

async function selectSuperFactory(win, { sleep, execInView, waitAfterFilterClick, waitForFilterBar }) {
  await waitForFilterBar(win, 5000);

  await execInView(win, 'window.scrollTo(0, 0)');
  await sleep(200);

  await execInView(win, `
    (function() {
      const trigger = (function() { ${MERCHANT_FEATURE_TRIGGER} })();
      if (trigger) trigger.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    })()
  `);
  await sleep(200);

  // 鼠标悬停在「商家特色」上展开下拉，期间不移动鼠标去点选项
  await hoverElement(win, MERCHANT_FEATURE_TRIGGER, 8000);
  await sleep(350);

  let clicked = false;
  try {
    await clickInPage(win, SUPER_FACTORY_OPTION, 3000);
    clicked = true;
  } catch {
    clicked = false;
  }

  if (!clicked) {
    clicked = await execInView(win, `
      (function() {
        const panel = (function() { ${MERCHANT_FEATURE_PANEL} })();
        if (panel) {
          panel.style.display = 'block';
          panel.style.visibility = 'visible';
          panel.style.opacity = '1';
        }
        const items = panel?.querySelectorAll('.search-filt-item.type-config, .search-filt-item') || [];
        for (const item of items) {
          const text = (item.querySelector('span')?.textContent || item.textContent || '').trim();
          if (text === '超级工厂') {
            item.click();
            return true;
          }
        }
        return false;
      })()
    `);
  }

  if (!clicked) {
    throw new Error('未找到「超级工厂」筛选项');
  }

  await waitAfterFilterClick(win, 4000);
}

const MERGE_COMPANY_OPTION = `
  const items = document.querySelectorAll(
    '.search-filt-item.type-merge_company, .sort-bar-right .search-filt-item.type-merge_company, .sort-bar-right .search-filt-item'
  );
  for (const item of items) {
    const text = (item.querySelector('span')?.textContent || item.textContent || '').trim();
    if (text !== '合并供应商') continue;
    const rect = item.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return item;
  }
  return null;
`;

async function selectMergeCompany(win, { sleep, execInView, waitAfterFilterClick, waitForFilterBar }) {
  await waitForFilterBar(win, 5000);

  await execInView(win, `
    (function() {
      const bar = document.querySelector('.sort-bar-right, .filter-items');
      if (bar) bar.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    })()
  `);
  await sleep(300);

  const alreadyActive = await execInView(win, `
    (function() {
      const el = (function() { ${MERGE_COMPANY_OPTION} })();
      if (!el) return false;
      const cls = el.className || '';
      return cls.includes('active') || cls.includes('selected') || cls.includes('checked')
        || el.getAttribute('aria-checked') === 'true';
    })()
  `);
  if (alreadyActive) return;

  let clicked = false;
  try {
    await clickInPage(win, MERGE_COMPANY_OPTION, 5000);
    clicked = true;
  } catch {
    clicked = false;
  }

  if (!clicked) {
    clicked = await execInView(win, `
      (function() {
        const el = (function() { ${MERGE_COMPANY_OPTION} })();
        if (!el) return false;
        el.click();
        return true;
      })()
    `);
  }

  if (!clicked) {
    throw new Error('未找到「合并供应商」筛选项');
  }

  await waitAfterFilterClick(win, 4000);
}

module.exports = async function step2Filter(
  win,
  province,
  city,
  { sleep, execInView, waitForPageReady, waitAfterFilterClick, waitForFilterBar },
  onWarning
) {
  await waitForPageReady(win);
  await sleep(800);

  try {
    await selectAreaRegion(win, province, city, { sleep, execInView, waitAfterFilterClick }, onWarning);
  } catch (e) {
    if (onWarning) onWarning(`地区筛选失败: ${e.message}`);
    throw e;
  }

  try {
    await selectSuperFactory(win, { sleep, execInView, waitAfterFilterClick, waitForFilterBar });
  } catch (e) {
    if (onWarning) onWarning(`超级工厂筛选失败: ${e.message}`);
    throw e;
  }

  try {
    await selectMergeCompany(win, { sleep, execInView, waitAfterFilterClick, waitForFilterBar });
  } catch (e) {
    if (onWarning) onWarning(`合并供应商筛选失败: ${e.message}`);
    throw e;
  }

  await sleep(500);
};
