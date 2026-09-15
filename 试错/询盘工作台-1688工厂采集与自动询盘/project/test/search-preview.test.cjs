'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { FactoryAdapter } = require('../src/adapter.cjs');

const SEARCH = 'https://s.1688.com/company/pc/factory_search.htm';
const config = patch => ({ keyword: '按动笔', province: '浙江', city: '', mode: 'preview', taskId: 'fixture-task-1', ...patch });
const card = (id = 'factory-1', name = '观察文具有限公司', region = '') => `<article><a class="company-name" href="https://sale.1688.com/factory/card.html?memberId=${id}">${name}</a>${region ? `<span class="location">${region}</span>` : ''}</article>`;
const html = ({ id = 'factory-1', selected = false, name, region } = {}) => `<input value="按动笔">${selected ? '<div class="filter-tag">浙江 ×</div>' : '<div>浙江</div>'}${card(id, name, region)}<button>下一页</button>`;

function fixture(t, initialHtml = html()) {
  const pages = [];
  const commands = [];
  const navigation = [];
  const attention = [];
  let active;
  let nextHtml = initialHtml;
  const create = (body, url = SEARCH) => {
    // No resource loading is enabled. All CDP evaluations target this local DOM.
    const dom = new JSDOM(body, { url, runScripts: 'outside-only', pretendToBeVisual: true });
    dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ x: 20, y: 20, top: 20, width: 120, height: 30 });
    dom.window.document.elementFromPoint = () => null;
    const page = {
      id: pages.length + 1, dom, loads: [], isDestroyed: () => false,
      getURL: () => dom.window.location.href,
      loadURL: async value => { page.loads.push(value); dom.reconfigure({ url: value }); },
      debugger: { isAttached: () => true, sendCommand: async (method, params) => {
        commands.push({ page: page.id, method });
        assert.equal(method, 'Runtime.evaluate', 'read-only adapter fixture must not issue input commands');
        return { result: { value: JSON.parse(JSON.stringify(dom.window.eval(params.expression))) } };
      } },
    };
    pages.push(page); active = page;
    return page;
  };
  const browser = {
    navigateNew: async url => { navigation.push(url); return create(nextHtml, url); },
    focusPage: page => { active = page; }, getPage: () => active, pages: () => pages,
    showForAttention: async page => { attention.push(page); },
  };
  const adapter = new FactoryAdapter(browser);
  const waits = [];
  adapter.waitUntil = async callback => { const result = await callback(); waits.push(result); return result; };
  t.after(() => pages.forEach(page => page.dom.window.close()));
  return { adapter, browser, pages, commands, navigation, attention, waits, create, setHtml: body => { nextHtml = body; } };
}

test('preview immediately accepts named candidates without claiming an unselected province', async t => {
  const { adapter, waits, attention, commands } = fixture(t);
  const result = await adapter.search(config());
  assert.equal(result.merchants.length, 1);
  assert.equal(result.merchants[0].region, '');
  assert.equal(result.filtersVerified, false);
  assert.deepEqual(result.missingFilters, [{ field: 'province', value: '浙江' }]);
  assert.equal(result.scope, 'search_results');
  assert.ok(waits[0]?.merchants?.length, 'preview should finish the first successful list read without waiting for unconfirmed filters');
  assert.equal(attention.length, 0);
  assert.ok(commands.every(command => command.method === 'Runtime.evaluate'));
});

test('send validates selected filters again on every collected page', async t => {
  const { adapter, pages, attention } = fixture(t, html({ selected: true }));
  assert.equal((await adapter.search(config({ mode: 'send' }))).filtersVerified, true);
  pages[0].dom.window.document.querySelector('.filter-tag').remove();
  await assert.rejects(adapter.collectPage(), error => error.code === 'SELECTOR_CHANGED' && /浙江/.test(error.message));
  assert.equal(attention.length, 0);
});

test('same task retry preserves manual URL and selected filters; a new task gets a fresh page', async t => {
  const { adapter, pages, navigation, setHtml } = fixture(t);
  await assert.rejects(adapter.search(config({ mode: 'send' })), { code: 'SELECTOR_CHANGED' });
  const original = pages[0];
  const manualUrl = original.getURL() + '&manual=observed';
  original.dom.reconfigure({ url: manualUrl });
  original.dom.window.document.body.innerHTML = html({ selected: true });
  assert.equal((await adapter.search(config({ mode: 'send' }))).filtersVerified, true);
  assert.equal(navigation.length, 1);
  assert.equal(original.getURL(), manualUrl);
  assert.equal(original.loads.length, 0);
  adapter.pendingPage = { beforeSignature: 'stale-page', pageIndex: 9 };
  setHtml(html({ id: 'new-task-factory', selected: true }));
  const next = await adapter.search(config({ taskId: 'fixture-task-2' }));
  assert.equal(navigation.length, 2);
  assert.notEqual(adapter.searchPage, original);
  assert.equal(next.merchants[0].memberId, 'new-task-factory');
  assert.equal(original.getURL(), manualUrl);
  assert.equal(adapter.pendingPage, null);
});

test('empty-list diagnostics distinguish absent factory links from unnamed factories', async t => {
  const absent = fixture(t, '<input value="按动笔"><p>页面正在加载</p>');
  const unnamed = fixture(t, `<input value="按动笔">${card('unnamed', '商品图片')}`);
  await assert.rejects(absent.adapter.search(config()), error => {
    assert.equal(error.code, 'SELECTOR_CHANGED');
    assert.equal(error.diagnostics.validFactoryLinks, 0);
    assert.equal(error.diagnostics.uniqueFactories, 0);
    assert.match(error.message, /未识别到有效的工厂链接/);
    assert.match(error.message, /不能据此判断没有商家/);
    return true;
  });
  await assert.rejects(unnamed.adapter.search(config()), error => {
    assert.equal(error.code, 'SELECTOR_CHANGED');
    assert.equal(error.diagnostics.validFactoryLinks, 1);
    assert.equal(error.diagnostics.uniqueFactories, 1);
    assert.equal(error.diagnostics.extractedMerchants, 0);
    assert.equal(error.diagnostics.unnamedFactories, 1);
    assert.match(error.message, /未提取到完整商家名称/);
    return true;
  });
});

test('a failed new-task navigation cannot reuse a previous task page on retry', async t => {
  const { adapter, browser, pages, setHtml } = fixture(t, html({ selected: true }));
  await adapter.search(config());
  const previous = pages[0];
  const navigate = browser.navigateNew;
  let attempts = 0;
  browser.navigateNew = async url => {
    attempts++;
    if (attempts === 1) throw Object.assign(new Error('navigation interrupted'), { code: 'SELECTOR_CHANGED' });
    return navigate(url);
  };
  const nextTask = config({ taskId: 'new-task-after-failure' });
  await assert.rejects(adapter.search(nextTask), /navigation interrupted/);
  assert.equal(adapter.searchPage, null);
  setHtml(html({ selected: true, id: 'fresh-after-retry' }));
  const result = await adapter.search(nextTask);
  assert.equal(attempts, 2);
  assert.notEqual(adapter.searchPage, previous);
  assert.equal(result.merchants[0].memberId, 'fresh-after-retry');
  assert.equal(previous.loads.length, 0);
});

test('gate attention targets the blocked page and preserves the gate error if showing fails', async t => {
  const { adapter, browser, create, attention } = fixture(t);
  const gated = create('<div id="nc_1_wrapper">请拖动滑块</div>');
  const unrelated = create(html({ selected: true }));
  assert.equal(browser.getPage(), unrelated);
  browser.showForAttention = async page => { attention.push(page); throw new Error('window showing failed'); };
  await assert.rejects(adapter.assertGate(gated), error => {
    assert.equal(error.code, 'VERIFICATION');
    assert.match(error.message, /人工验证/);
    assert.equal(error.page, gated);
    return true;
  });
  assert.deepEqual(attention, [gated]);
  await adapter.showForAttention({ code: 'SELECTOR_CHANGED', page: unrelated });
  assert.equal(attention.length, 1);
});

test('current-page capture stays explicitly unverified even when filter chips are visible', async t => {
  const { adapter, create, navigation } = fixture(t);
  const page = create(html({ selected: true, region: '实际地区原文' }));
  const capture = await adapter.collectCurrentPage();
  assert.equal(capture.sourceUrl, page.getURL());
  assert.equal(capture.scope, 'current_page');
  assert.equal(capture.filtersVerified, false);
  assert.equal(capture.merchants[0].region, '实际地区原文');
  assert.equal(navigation.length, 0);
});

test('search source evidence drops credentials while retaining raw GBK query bytes', async t => {
  const { adapter, create } = fixture(t);
  const source = SEARCH + '?keywords=%B0%B4%B6%AF%B1%CA&province=%E6%B5%99%E6%B1%9F&access_token=PRIVATE&password=PRIVATE#PRIVATE';
  adapter.searchPage = create(html({ selected: true }), source);
  adapter.searchConfig = config();
  const result = await adapter.collectPage();
  assert.equal(result.sourceUrl, SEARCH + '?keywords=%B0%B4%B6%AF%B1%CA&province=%E6%B5%99%E6%B1%9F');
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});

test('pagination resumes an already advanced page after verification without another click', async t => {
  const { adapter, create, attention } = fixture(t);
  const page = create(html({ id: 'page-1', selected: true }));
  adapter.searchPage = page; adapter.searchConfig = config();
  await adapter.collectPage();
  let clicks = 0;
  adapter.click = async () => { clicks++; page.dom.window.document.body.innerHTML = '<div id="nc_1_wrapper">请拖动滑块</div>'; };
  await assert.rejects(adapter.nextPage(), { code: 'VERIFICATION' });
  assert.equal(clicks, 1);
  assert.equal(attention[0], page);
  page.dom.window.document.body.innerHTML = html({ id: 'page-2', selected: true });
  assert.equal(await adapter.nextPage(), true);
  assert.equal(clicks, 1);
  assert.equal(adapter.pageIndex, 2);
  assert.equal(adapter.pendingPage, null);
  assert.equal((await adapter.collectPage()).merchants[0].memberId, 'page-2');
});

test('pagination timeout never repeats an uncertain click and accepts later manual advancement', async t => {
  const { adapter, create } = fixture(t);
  const page = create(html({ id: 'page-1', selected: true }));
  adapter.searchPage = page; adapter.searchConfig = config();
  await adapter.collectPage();
  let clicks = 0;
  adapter.click = async () => { clicks++; };
  await assert.rejects(adapter.nextPage(), { code: 'SELECTOR_CHANGED' });
  await assert.rejects(adapter.nextPage(), error => error.code === 'SELECTOR_CHANGED' && /不会重复点击/.test(error.message));
  assert.equal(clicks, 1);
  assert.equal(adapter.pageIndex, 1);
  page.dom.window.document.body.innerHTML = html({ id: 'page-2', selected: true });
  assert.equal(await adapter.nextPage(), true);
  assert.equal(clicks, 1);
});

test('pagination on an auth redirect emits NEEDS_LOGIN for that page before URL rejection', async t => {
  const { adapter, create, attention } = fixture(t);
  const page = create('<p>官网账号登录</p>', 'https://login.1688.com/member/signin.htm');
  adapter.searchPage = page;
  await assert.rejects(adapter.nextPage(), error => error.code === 'NEEDS_LOGIN' && error.page === page);
  assert.deepEqual(attention, [page]);
});

test('pagination transport failure remains pending and cannot issue another click on resume', async t => {
  const { adapter, create } = fixture(t);
  const page = create(html({ id: 'page-1', selected: true }));
  adapter.searchPage = page; adapter.searchConfig = config();
  await adapter.collectPage();
  let clicks = 0;
  adapter.click = async () => { clicks++; throw Object.assign(new Error('transport lost'), { code: 'SELECTOR_CHANGED' }); };
  await assert.rejects(adapter.nextPage(), /transport lost/);
  assert.ok(adapter.pendingPage);
  await assert.rejects(adapter.nextPage(), /不会重复点击/);
  assert.equal(clicks, 1);
  page.dom.window.document.body.innerHTML = html({ id: 'page-2', selected: true });
  assert.equal(await adapter.nextPage(), true);
  assert.equal(clicks, 1);
});
