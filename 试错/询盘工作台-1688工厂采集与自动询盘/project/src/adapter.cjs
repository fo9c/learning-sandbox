const iconv = require('iconv-lite');
const { buildScript } = require('./dom-scripts.cjs');
const { isLoginErrorUrl, isAuthUrl, is1688Page } = require('./login-state.cjs');
const { searchSourceUrl } = require('./store.cjs');

const SEARCH_URL = 'https://s.1688.com/company/pc/factory_search.htm';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function fault(code, message) { const error = new Error(message); error.code = code; return error; }
function isFactoryUrl(raw) {
  try { const u = new URL(raw); return u.protocol === 'https:' && !u.username && !u.password && u.hostname === 'sale.1688.com' && u.pathname === '/factory/card.html' && !!u.searchParams.get('memberId'); } catch { return false; }
}
function isChatUrl(raw) {
  try { const u = new URL(raw); return u.protocol === 'https:' && !u.username && !u.password && u.hostname === 'air.1688.com' && /\/def_cbu_web_im\/index\.html$/.test(u.pathname) && !!u.searchParams.get('touid'); } catch { return false; }
}
function isSearchUrl(raw) {
  try { const u = new URL(raw); return u.protocol === 'https:' && !u.username && !u.password && u.hostname === 's.1688.com' && u.pathname === '/company/pc/factory_search.htm'; } catch { return false; }
}
function searchUrl(config) {
  const keyword = String(config.keyword || '').trim();
  if (!keyword || keyword.length > 100) throw fault('INVALID_CONFIG', '请输入 1–100 字的品类或搜索词。');
  if (iconv.decode(iconv.encode(keyword, 'gbk'), 'gbk') !== keyword) throw fault('INVALID_CONFIG', '搜索词包含 1688 当前搜索编码不支持的字符，请使用常用中文或英文。');
  const gbk = [...iconv.encode(keyword, 'gbk')].map(byte => `%${byte.toString(16).padStart(2, '0').toUpperCase()}`).join('');
  const fields = [`keywords=${gbk}`];
  for (const key of ['province', 'city']) if (config[key] && !['所有地区', '不限', '全国'].includes(config[key])) fields.push(`${key}=${encodeURIComponent(config[key])}`);
  return `${SEARCH_URL}?${fields.join('&')}`;
}
function regionKey(value) { return String(value || '').replace(/[×✕✖\s]/g, '').replace(/(?:维吾尔自治区|壮族自治区|回族自治区|特别行政区|自治区|省|市)$/, ''); }
function selectionMatches(selection, config) {
  const selected = (selection?.selected || []).map(regionKey);
  const missing = ['province', 'city'].filter(key => config[key] && !['所有地区', '不限', '全国'].includes(config[key]) && !selected.includes(regionKey(config[key])));
  if (config.keyword && !selection?.keywords?.some(value => String(value).trim() === String(config.keyword).trim())) missing.push('keyword');
  return { valid: missing.length === 0, missing };
}
function pageSignature(page) { return page.merchants.map(item => item.memberId).join('|'); }
function emptyListError(data) {
  const d = data?.diagnostics || {};
  const detail = d.uniqueFactories > 0
    ? `已识别 ${d.validFactoryLinks} 个工厂链接、${d.uniqueFactories} 家去重工厂，但未提取到完整商家名称。`
    : '当前页未识别到有效的工厂链接。';
  const missing = data?.missingFilters?.map(item => item.value).join('、');
  return Object.assign(fault('SELECTOR_CHANGED', `${detail}暂未取得带完整商家名称和真实工厂链接的列表，不能据此判断没有商家。${missing ? `尚未核对条件：${missing}。` : ''}可点击“查看浏览器”检查页面加载或手动筛选后继续。`), { diagnostics: d });
}

class FactoryAdapter {
  constructor(browser, options = {}) {
    this.browser = browser; this.timeout = options.timeout || 20000; this.sendTimeout = options.sendTimeout || 12000;
    this.searchPage = null; this.factoryPage = null; this.chatPage = null; this.recipient = null; this.pageIndex = 1; this.seenPages = new Set();
    this.pendingPage = null;
  }
  async show() { return this.browser.show(); }
  async showForAttention(error) {
    if (!error || ['NEEDS_LOGIN', 'VERIFICATION'].includes(error.code)) return this.browser.showForAttention?.(error?.page || this.attentionPage || this.searchPage || this.browser.getPage?.(), error?.code === 'NEEDS_LOGIN' ? 'login' : 'verification');
  }
  async rejectGate(page, gate) {
    const error = Object.assign(fault(gate.code === 'LOGIN_REDIRECT_FAILED' ? 'NEEDS_LOGIN' : gate.code, gate.detail), { page });
    this.attentionPage = page;
    try { await this.showForAttention(error); } catch { /* Preserve the original gate error. */ }
    throw error;
  }
  async command(page, method, params = {}) {
    if (!page || page.isDestroyed()) throw fault('SELECTOR_CHANGED', '浏览器页面已关闭，请重新开始任务。');
    try { if (!page.debugger.isAttached()) page.debugger.attach('1.3'); return await page.debugger.sendCommand(method, params); }
    catch (error) { if (error.code) throw error; throw fault('SELECTOR_CHANGED', `无法通过 CDP 操作页面：${error.message}`); }
  }
  async dom(page, operation, args) {
    const result = await this.command(page, 'Runtime.evaluate', { expression: buildScript(operation, args), returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw fault('SELECTOR_CHANGED', '页面结构读取失败，请打开浏览器查看当前页面。');
    return result.result?.value;
  }
  async assertGate(page) { const gate = await this.dom(page, 'gate'); if (gate) await this.rejectGate(page, gate); }
  async waitUntil(fn, timeout = this.timeout) {
    const deadline = Date.now() + timeout;
    do { const result = await fn(); if (result) return result; await delay(250); } while (Date.now() < deadline);
    return null;
  }
  async click(page, point) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) throw fault('SELECTOR_CHANGED', '操作按钮不可见或被遮挡，请在浏览器处理后继续。');
    await this.command(page, 'Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
    await this.command(page, 'Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await this.command(page, 'Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  }
  async checkLogin() {
    const revision = this.browser.loginRevision;
    const active = this.browser.getPage?.();
    const context = this.browser.getLoginContext?.();
    const listed = this.browser.loginPages ? this.browser.loginPages() : [...(this.browser.pages?.() || []), active];
    const allPages = [...new Set(listed.filter(Boolean))].filter(page => !page.isDestroyed());
    if (context && !context.pageIds.length) return { status: 'unknown', loggedIn: false, detail: '本次登录窗口已关闭，请重新点击“官网登录”。' };
    const pages = context?.pageIds.length ? allPages.filter(page => context.pageIds.includes(page.id)) : allPages;
    if (!pages.length) return { status: 'unknown', loggedIn: false, detail: '请点击“官网登录”，在官网完成登录后检测。' };
    const auth = await this.browser.getAuthStatus?.();
    const entries = pages.map(page => {
      try {
        const rawUrl = page.getURL(); const url = new URL(rawUrl);
        const is1688 = url.protocol === 'https:' && !url.username && !url.password && (url.hostname === '1688.com' || url.hostname.endsWith('.1688.com'));
        const isTaobao = url.hostname === 'taobao.com' || url.hostname.endsWith('.taobao.com');
        const rank = !is1688Page(rawUrl) || isAuthUrl(rawUrl) ? 5 : page.id === context?.rootId || page.id === this.browser.loginReferencePageId ? -1 : page === this.searchPage ? 0 : isSearchUrl(rawUrl) ? 1 : ['1688.com', 'www.1688.com'].includes(url.hostname) ? 2 : 3;
        return { page, rawUrl, is1688, isTaobao, rank, loginError: isLoginErrorUrl(rawUrl) };
      } catch { return null; }
    }).filter(Boolean).sort((a, b) => a.rank - b.rank || Number(b.page === active) - Number(a.page === active));
    const states = []; let observedFailure = false;
    if (context && pages.some(page => page.isLoadingMainFrame?.())) return { status: 'unknown', loggedIn: false, detail: '登录页面正在更新，完成后自动检测。' };
    for (const entry of entries) {
      if (!entry.is1688 && !entry.isTaobao) continue;
      try {
        const state = await this.dom(entry.page, 'login');
        // Navigation may finish while evaluating; never reuse positive account
        // evidence from a different document or a Taobao popup.
        if (entry.page.isDestroyed() || entry.page.isLoadingMainFrame?.() || entry.page.getURL() !== entry.rawUrl || !state) continue;
        if (state.status === 'verification') {
          this.attentionPage = entry.page;
          try { await this.browser.showForAttention?.(entry.page); } catch { /* Keep verification status even if display fails. */ }
          return { ...state, loggedIn: false };
        }
        if (entry.loginError || state.status === 'login_failed') observedFailure = true;
        if (context && (isAuthUrl(entry.rawUrl) || ['logged_out', 'login_failed'].includes(state.status) && state.gate)) return { ...state, loggedIn: false };
        if (entry.is1688) states.push({ ...entry, state });
      } catch { /* A closing or redirecting popup must not break other pages. */ }
    }
    // An observed terminal error must not leave the global pending flag stuck.
    // It describes this login attempt, not the validity of another 1688 page.
    observedFailure ||= entries.some(entry => entry.loginError && !entry.page.isDestroyed() && entry.page.getURL() === entry.rawUrl);
    if (revision !== this.browser.loginRevision || context && (this.browser.getLoginContext?.()?.id !== context.id || pages.some(page => page.isLoadingMainFrame?.()))) return { status: 'unknown', loggedIn: false, detail: '登录页面正在更新，完成后自动检测。' };
    const failed = observedFailure || auth?.failed;
    const failure = { status: 'login_failed', loggedIn: false, code: observedFailure ? 'LOGIN_REDIRECT_FAILED' : auth?.code || 'LOGIN_REDIRECT_FAILED', detail: !observedFailure && auth?.failed && auth.detail || '登录跳转到了淘宝错误页，1688 登录尚未确认。请点击“官网登录”返回官网，从页面上的登录入口重试。' };
    if (!context && auth?.inProgress && !failed) return { status: 'unknown', loggedIn: false, detail: auth.detail || '账号登录仍在进行。淘宝窗口显示账号后，还需要完成返回 1688 的登录回调，请稍候再检测。' };
    // Prefer the task's search page, then the main 1688 pages. A foreign popup
    // must never hide an explicit signed-out state in the actual task page.
    const result = states.find(entry => entry.rank < 5 && ['logged_in', 'logged_out', 'login_failed'].includes(entry.state.status)) || states.find(entry => entry.rank < 5) || states[0];
    if (result?.rank < 5 && result.state.status === 'logged_in') return { ...result.state, loggedIn: true, verifiedPageId: result.page.id, verifiedLoginRevision: revision, ...(context ? { loginAttemptId: context.id } : {}) };
    if (result?.rank < 5 && result.state.status === 'logged_out') return { ...result.state, loggedIn: false, ...(failed ? { detail: `${result.state.detail} 本次登录跳转失败，淘宝错误页上的账号不代表 1688 已登录。`, loginErrorCode: failure.code } : {}) };
    if (result?.state.status === 'login_failed') return { ...result.state, loggedIn: false };
    if (failed) return failure;
    if (result) return { ...result.state, loggedIn: false };
    // Cookies alone never prove that a server session is still valid.
    return { status: 'unknown', loggedIn: false, detail: entries.some(entry => entry.isTaobao) ? '当前只有淘宝登录或回调窗口；淘宝显示账号不代表 1688 已登录。请点击“官网登录”返回官网，完成登录后检测。' : '未找到可检测的 1688 主页面，请点击“官网登录”打开官网。' };
  }
  async search(config) {
    const target = searchUrl(config);
    const retry = config.taskId && this.searchTaskId === config.taskId && this.searchTarget === target && this.searchPage && !this.searchPage.isDestroyed();
    this.searchConfig = { ...config };
    if (!retry) {
      this.searchTaskId = config.taskId; this.searchTarget = target;
      this.pageIndex = 1; this.seenPages.clear(); this.recipient = null; this.pendingPage = null;
      // A new task owns a new page, preserving manually opened pages/drafts.
      this.searchPage = null;
      this.searchPage = await this.browser.navigateNew(target);
    } else {
      await this.assertGate(this.searchPage);
      // An SSO callback may finish at the home page. Retain manual corrections
      // when already on the search document; only return from a foreign page.
      if (!isSearchUrl(this.searchPage.getURL())) await this.searchPage.loadURL(target);
    }
    this.browser.focusPage?.(this.searchPage);
    const loaded = await this.waitUntil(async () => {
      const data = await this.readSearchPage();
      return data.merchants.length && (data.filtersVerified || config.mode === 'preview') ? data : null;
    });
    if (!loaded) {
      const data = await this.readSearchPage();
      const state = await this.dom(this.searchPage, 'login');
      if (state.status === 'logged_out' && !data.merchants.length) await this.rejectGate(this.searchPage, { code: 'NEEDS_LOGIN', detail: state.detail });
      this.validateSearchPage(data);
    }
    return this.collectPage();
  }
  async readSearchPage() {
    const page = this.searchPage;
    if (!page || page.isDestroyed()) throw fault('SELECTOR_CHANGED', '找工厂列表页已被关闭。');
    const sourceUrl = page.getURL();
    const data = await this.dom(page, 'captureCurrentPage');
    if (page.isDestroyed() || page.getURL() !== sourceUrl || data?.sourceUrl !== sourceUrl) throw fault('SELECTOR_CHANGED', '读取列表时页面发生跳转，本次结果未保存，请稍候继续。');
    if (data.gate) await this.rejectGate(page, data.gate);
    if (!isSearchUrl(sourceUrl)) throw fault('SELECTOR_CHANGED', '当前页面尚未返回找工厂列表，请在浏览器检查后继续。');
    const match = selectionMatches(data.selection, this.searchConfig || {});
    return { ...data, sourceUrl: searchSourceUrl(sourceUrl), filtersVerified: match.valid, missingFilters: match.missing.map(field => ({ field, value: this.searchConfig[field] })), scope: 'search_results' };
  }
  validateSearchPage(data) {
    if (!data.merchants?.length) throw emptyListError(data);
    if (!data.filtersVerified && this.searchConfig?.mode !== 'preview') throw fault('SELECTOR_CHANGED', `尚未核对筛选条件：${data.missingFilters.map(item => item.value).join('、')}。请检查后继续；未打开聊天或发送消息。`);
  }
  async collectPage() {
    const data = await this.readSearchPage();
    this.validateSearchPage(data);
    data.page ||= this.pageIndex;
    const signature = pageSignature(data);
    if (data.merchants.length) this.seenPages.add(signature);
    return data;
  }
  async collectCurrentPage() {
    const page = this.browser.getPage?.();
    if (!page || page.isDestroyed()) throw fault('SELECTOR_CHANGED', '请先打开内置浏览器，在找工厂页面手动选择品类和地区，再点击“采集当前页”。');
    const sourceUrl = page.getURL();
    if (!isSearchUrl(sourceUrl)) throw fault('SELECTOR_CHANGED', '当前浏览器窗口不是 1688 找工厂列表页。请切换到已手动筛选的找工厂页面，再点击“采集当前页”。');
    // Deliberately use only the window the user selected. No navigation,
    // filtering, refresh, pagination, or fallback to an older search page.
    const data = await this.dom(page, 'captureCurrentPage');
    if (page.isDestroyed() || this.browser.getPage?.() !== page || page.getURL() !== sourceUrl || data?.sourceUrl !== sourceUrl) throw fault('SELECTOR_CHANGED', '采集期间浏览器切换了窗口或页面发生跳转，本次结果未保存。请停留在要采集的列表页后重试。');
    if (data.gate) await this.rejectGate(page, data.gate);
    if (!Array.isArray(data.merchants) || !data.merchants.length) throw emptyListError(data);
    return { sourceUrl, capturedAt: data.capturedAt, selection: { selected: data.selection?.selected || [], keywords: data.selection?.keywords || [] }, merchants: data.merchants.map(merchant => ({ ...merchant, chatVerified: false })), scope: 'current_page', filtersVerified: false };
  }
  async nextPage() {
    if (!this.searchPage || this.searchPage.isDestroyed()) throw fault('SELECTOR_CHANGED', '找工厂列表页不可用。');
    await this.assertGate(this.searchPage);
    if (!isSearchUrl(this.searchPage.getURL())) throw fault('SELECTOR_CHANGED', '当前页面尚未返回找工厂列表，请检查后继续。');
    const finishPending = data => {
      const signature = data?.merchants?.length ? pageSignature(data) : '';
      if (!signature || signature === this.pendingPage.beforeSignature) return false;
      if (this.seenPages.has(signature)) throw fault('SELECTOR_CHANGED', '翻页返回已访问的列表，已停止以避免循环。');
      this.pageIndex = this.pendingPage.pageIndex + 1;
      this.pendingPage = null;
      return true;
    };
    if (this.pendingPage) {
      const data = await this.dom(this.searchPage, 'collect');
      if (finishPending(data)) return true;
      throw fault('SELECTOR_CHANGED', '上次翻页尚未确认成功。请在浏览器检查或手动翻到下一页后继续；不会重复点击下一页。');
    }
    const before = await this.dom(this.searchPage, 'collect');
    if (!before?.merchants?.length) throw emptyListError(before);
    const next = await this.dom(this.searchPage, 'next');
    if (!next.available) {
      if (next.missing && before.merchants.length >= 10) throw fault('SELECTOR_CHANGED', '当前页有完整列表但找不到下一页按钮，无法确认是否已到末页。');
      return false;
    }
    this.browser.focusPage?.(this.searchPage);
    // Persist the in-memory intent before dispatching any click event. A gate,
    // timeout or transport failure may occur after the page already advanced.
    this.pendingPage = { beforeSignature: pageSignature(before), pageIndex: this.pageIndex };
    await this.click(this.searchPage, next.point);
    const advanced = await this.waitUntil(async () => {
      await this.assertGate(this.searchPage);
      const data = await this.dom(this.searchPage, 'collect');
      return data.merchants.length && pageSignature(data) !== pageSignature(before) ? data : null;
    });
    if (!advanced) throw fault('SELECTOR_CHANGED', '点击下一页后尚未确认列表更新。请在浏览器检查后继续；不会重复点击下一页。');
    return finishPending(advanced);
  }
  async managedPage(slot, url) {
    if (!(isFactoryUrl(url) || isChatUrl(url))) throw fault('SELECTOR_CHANGED', '拒绝打开无法验证的商家或聊天链接。');
    let page = this[slot];
    if (page && !page.isDestroyed()) await page.loadURL(url);
    else page = await this.browser.navigateNew(url);
    this[slot] = page; this.browser.focusPage?.(page); return page;
  }
  async verifyChat(page, merchant) {
    const sourceUrl = page.getURL();
    await this.assertGate(page);
    const context = await this.dom(page, 'chatContext', { merchantName: merchant.merchantName });
    if (page.isDestroyed() || page.getURL() !== sourceUrl || context?.verified && context.chatUrl !== sourceUrl) throw fault('SELECTOR_CHANGED', '核对聊天对象期间页面发生跳转，请重新获取该商家的聊天链接。');
    if (context?.mismatch) throw fault('RECIPIENT_UNVERIFIED', '聊天页显示了不同的商家，未保存为该商家的聊天入口。');
    return context.verified ? context : null;
  }
  async openChat(merchant, { allowUnverifiedLink = false } = {}) {
    this.recipient = null;
    if (!merchant?.merchantName || !merchant.memberId || !isFactoryUrl(merchant.factoryUrl) || new URL(merchant.factoryUrl).searchParams.get('memberId') !== merchant.memberId) throw fault('RECIPIENT_UNVERIFIED', '商家名称或工厂链接信息不完整。');
    let chat;
    if (merchant.chatUrl && isChatUrl(merchant.chatUrl)) chat = await this.managedPage('chatPage', merchant.chatUrl);
    else {
      const factory = await this.managedPage('factoryPage', merchant.factoryUrl);
      let lastContact; let preparedSelector;
      const contact = await this.waitUntil(async () => {
        await this.assertGate(factory); lastContact = await this.dom(factory, 'contact', merchant);
        const selectorPath = lastContact.targetSelectorPath || (lastContact.targetSelector ? [lastContact.targetSelector] : []);
        const selectorKey = JSON.stringify(selectorPath);
        if (lastContact.verified && lastContact.diagnostics?.code === 'CONTACT_OUTSIDE_VIEW' && selectorPath.length && preparedSelector !== selectorKey) {
          preparedSelector = selectorKey;
          if (selectorPath.length === 1) {
            const document = await this.command(factory, 'DOM.getDocument', { depth: 0 });
            const node = await this.command(factory, 'DOM.querySelector', { nodeId: document.root.nodeId, selector: selectorPath[0] });
            if (node.nodeId) await this.command(factory, 'DOM.scrollIntoViewIfNeeded', { nodeId: node.nodeId });
          } else {
            // Resolve the observed path through open components; this never
            // runs page handlers. Always discard the old point after scrolling.
            const resolved = await this.command(factory, 'Runtime.evaluate', { expression: `(() => { let root = document, target; const path = ${JSON.stringify(selectorPath)}; for (let i = 0; i < path.length; i++) { target = root?.querySelector(path[i]); if (!target) return null; if (i < path.length - 1) root = target.shadowRoot; } return target; })()`, returnByValue: false });
            const objectId = resolved.result?.objectId;
            if (objectId) {
              try { await this.command(factory, 'DOM.scrollIntoViewIfNeeded', { objectId }); }
              finally { await this.command(factory, 'Runtime.releaseObject', { objectId }).catch(() => {}); }
            }
          }
          return null;
        }
        return lastContact.verified && lastContact.available ? lastContact : null;
      });
      if (!contact) throw Object.assign(fault('RECIPIENT_UNVERIFIED', lastContact?.diagnostics?.detail || '工厂详情未能识别当前商家及在线沟通入口。'), { diagnostics: lastContact?.diagnostics });
      if (contact.href) chat = await this.managedPage('chatPage', contact.href);
      else {
        const before = new Map(this.browser.pages().map(page => [page.id, page.getURL()]));
        await this.click(factory, contact.point);
        chat = await this.waitUntil(async () => {
          await this.assertGate(factory);
          const changed = this.browser.pages().filter(page => !before.has(page.id) || before.get(page.id) !== page.getURL());
          // A contact popup may first land on a verification document rather
          // than the IM URL. Surface that document before waiting for chat.
          for (const page of changed) await this.assertGate(page);
          return changed.find(page => isChatUrl(page.getURL()));
        });
        if (!chat) throw fault('SELECTOR_CHANGED', '点击在线沟通后未找到新的旺旺聊天页，请检查浏览器。');
        if (this.chatPage && this.chatPage !== chat && this.chatPage !== this.searchPage && !this.chatPage.isDestroyed()) this.browser.closePage?.(this.chatPage);
        this.chatPage = chat;
      }
    }
    const context = await this.waitUntil(() => this.verifyChat(chat, merchant));
    if (!context) {
      await this.assertGate(chat);
      if (allowUnverifiedLink && isChatUrl(chat.getURL())) return { chatUrl: chat.getURL(), verified: false, detail: '已取得网页实际聊天入口；聊天页尚未识别到完整商家名称，可打开链接人工核对。' };
      throw fault('RECIPIENT_UNVERIFIED', '聊天页未能核对“您正在沟通的商家”的完整名称，请在浏览器确认后重试。');
    }
    this.recipient = { memberId: merchant.memberId, merchantName: merchant.merchantName, recipient: context.recipient, chatUrl: context.chatUrl };
    this.browser.focusPage?.(chat);
    return { chatUrl: context.chatUrl };
  }
  async resolveChatLink(merchant) {
    // openChat only follows observed links/contact controls and reads the
    // recipient card. A fresh navigation context preserves all previous windows
    // and any drafts the user entered after an earlier link verification.
    const reader = new FactoryAdapter(this.browser, { timeout: this.timeout, sendTimeout: this.sendTimeout });
    const result = await reader.openChat(merchant, { allowUnverifiedLink: true });
    return result.verified === false ? result : { chatUrl: result.chatUrl, verified: true };
  }
  async sendMessage(merchant, message) {
    const content = String(message || '').trim();
    if (!content || Array.from(content).length > 500) throw fault('INVALID_CONFIG', '消息必须为 1–500 字符。');
    const page = this.chatPage;
    if (!page || !this.recipient || this.recipient.memberId !== merchant.memberId || this.recipient.merchantName !== merchant.merchantName) throw fault('RECIPIENT_UNVERIFIED', '请先核对该商家的聊天窗口。');
    const verify = async () => {
      const context = await this.verifyChat(page, merchant);
      if (!context || context.recipient !== this.recipient.recipient) throw fault('RECIPIENT_UNVERIFIED', '聊天收件人已改变或无法核对，已停止发送。');
    };
    await verify();
    const editor = await this.dom(page, 'composer');
    if (!editor) throw fault('SELECTOR_CHANGED', '未找到明确的聊天消息输入框。');
    if (editor.value) throw fault('SELECTOR_CHANGED', '聊天输入框已有未发送内容，请先在浏览器处理这段草稿。');
    const baseline = await this.dom(page, 'outgoing', { message: content });
    const document = await this.command(page, 'DOM.getDocument', { depth: 0 });
    const node = await this.command(page, 'DOM.querySelector', { nodeId: document.root.nodeId, selector: editor.selector });
    if (!node.nodeId) throw fault('SELECTOR_CHANGED', '消息输入框已变化。');
    await this.command(page, 'DOM.focus', { nodeId: node.nodeId });
    await this.command(page, 'Input.insertText', { text: content });
    const filled = await this.dom(page, 'composer');
    if (filled?.value !== content.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ')) throw fault('SELECTOR_CHANGED', '消息内容未能完整写入输入框，已停止。');
    await verify();
    const point = await this.dom(page, 'sendButton');
    if (!point) throw fault('SELECTOR_CHANGED', '发送按钮不可用，请检查聊天页面。');
    // From the first send mouse event onward, any failure is ambiguous. Never
    // throw a retriable failure or send again automatically after this point.
    const chatUrl = page.getURL();
    try {
      await this.click(page, point);
      let firstSeen = 0;
      const confirmed = await this.waitUntil(async () => {
        await verify();
        const after = await this.dom(page, 'outgoing', { message: content });
        if (after.warnings.length || after.failed > baseline.failed) throw new Error('页面提示发送失败或受到限制，请人工核对。');
        if (after.count > baseline.count && after.pending === 0 && after.composerValue === '') {
          firstSeen ||= Date.now();
          return Date.now() - firstSeen >= 1200 ? after : null;
        }
        firstSeen = 0; return null;
      }, this.sendTimeout);
      return confirmed ? { status: 'sent', detail: '页面显示新增的发出消息，输入框已清空；不代表商家已读。', chatUrl } : { status: 'unconfirmed', detail: '已点击发送，但未确认到新增的发出消息。请人工核对，不会自动重发。', chatUrl };
    } catch (error) { return { status: 'unconfirmed', detail: `发送后状态待核对：${error.message} 不会自动重发。`, chatUrl }; }
  }
}

module.exports = { FactoryAdapter, searchUrl, isFactoryUrl, isChatUrl, isSearchUrl, selectionMatches, pageSignature, fault };
