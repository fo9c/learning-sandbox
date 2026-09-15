/* DOM adapters are intentionally conservative. A changed page must stop the task,
 * never silently choose another recipient or count text in the editor as sent. */
const { isLoginErrorUrl } = require('./login-state.cjs');
const { readLoginIdentity } = require('./login-identity.cjs');
const { readFactoryContact } = require('./contact-dom.cjs');
function domRuntime(isLoginErrorUrl, readLoginIdentity, readFactoryContact) {
  const tidy = value => String(value || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const messageText = value => String(value || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim();
  const text = el => tidy(el?.innerText || el?.textContent);
  const shown = el => {
    if (!el || el.hidden) return false;
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hidden || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    }
    return true;
  };
  const elements = selector => [...document.querySelectorAll(selector)].filter(shown);
  const companyKey = value => tidy(value).normalize('NFKC').replace(/[\s·•]/g, '');
  const companyName = value => {
    const candidate = tidy(value);
    return candidate.length >= 4 && candidate.length <= 90 && /(?:公司|工厂|加工厂|制造厂|制品厂|文具厂|合作社|工作室|商行|经营部)$/.test(candidate) ? candidate : '';
  };
  const href = (raw, type) => {
    try {
      const u = new URL(raw, location.href);
      if (u.protocol !== 'https:' || u.username || u.password) return '';
      if (type === 'factory' && u.hostname === 'sale.1688.com' && u.pathname === '/factory/card.html' && u.searchParams.get('memberId')) return u.href;
      if (type === 'chat' && u.hostname === 'air.1688.com' && /\/def_cbu_web_im\/index\.html$/.test(u.pathname) && u.searchParams.get('touid')) return u.href;
    } catch { /* Reject malformed and non-web links. */ }
    return '';
  };
  const domainIs = (hostname, domain) => hostname === domain || hostname.endsWith(`.${domain}`);
  const isAuthUrl = raw => {
    try {
      const url = new URL(raw, location.href);
      if (!(domainIs(url.hostname, '1688.com') || domainIs(url.hostname, 'taobao.com'))) return false;
      return /^login\./.test(url.hostname) || /\/member\/(?:signin|login)|\/login(?:[/.]|$)/.test(url.pathname);
    } catch { return false; }
  };
  const loginFrame = () => elements('iframe').find(frame => {
    // SSO also uses invisible helper frames. Only an actual displayed login
    // surface blocks the parent, including an iframe redirected to an error.
    const rect = frame.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return false;
    if (isAuthUrl(frame.getAttribute('src') || '') || isLoginErrorUrl(frame.getAttribute('src') || '')) return true;
    const named = /login|signin/i.test(`${frame.id} ${frame.name} ${frame.className}`);
    if (named) return true;
    try {
      const url = new URL(frame.getAttribute('src') || '', location.href);
      return domainIs(url.hostname, 'taobao.com') && !!frame.closest('[role="dialog"], [class*="modal"], [class*="Modal"], [class*="login"], [class*="Login"]');
    } catch { return false; }
  });
  const gate = () => {
    const challenge = elements('iframe[src*="captcha"], iframe[src*="punish"], iframe[src*="verify"], #nocaptcha, #nc_1_wrapper, [id^="nc_"][id$="_wrapper"], [class*="captcha-container"], [class*="CaptchaContainer"]');
    const gateText = elements('[role="dialog"], [class*="captcha"], [class*="verify-dialog"], [class*="punish"]')
      .find(el => /滑动.*验证|拖动.*滑块|请.*完成验证|安全验证|访问.*频繁|操作.*频繁|访问被拒绝/.test(text(el)));
    const body = typeof document.body?.innerText === 'string' ? tidy(document.body.innerText) : elements('body *').filter(el => !el.children.length && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName)).map(el => text(el)).join(' ');
    const wholePageGate = body.length < 1800 && /请完成安全验证|请拖动滑块|访问过于频繁|访问被拒绝|系统检测到.*异常/.test(body);
    if (challenge.length || gateText || wholePageGate) return { code: 'VERIFICATION', detail: '页面需要人工验证，请在内置浏览器完成后继续。' };
    if (isLoginErrorUrl(location.href)) return { code: 'LOGIN_REDIRECT_FAILED', detail: '登录跳转到了淘宝错误页。页面上的淘宝账号不能证明 1688 登录成功，请点击“官网登录”返回官网重试。' };
    if (isAuthUrl(location.href)) return { code: 'NEEDS_LOGIN', detail: '1688 登录尚未完成，请在登录窗口完成验证并等待返回 1688。' };
    const frame = loginFrame();
    if (frame && isLoginErrorUrl(frame.getAttribute('src') || '')) return { code: 'LOGIN_REDIRECT_FAILED', detail: '1688 页面的登录弹层停在淘宝错误页，登录未完成。请点击“官网登录”返回官网重试。' };
    if (frame) return { code: 'NEEDS_LOGIN', detail: '1688 页面仍被登录弹层遮挡。弹层里的淘宝账号不代表 1688 已登录；请在官网完成登录后再检测。' };
    const loginDialog = elements('[role="dialog"], [class*="modal"], [class*="Modal"], [class*="login-dialog"], [class*="loginDialog"]')
      .find(el => /登录|登陆/.test(text(el)));
    if (loginDialog) return { code: 'NEEDS_LOGIN', detail: '当前页面仍有登录弹层，请在内置浏览器完成登录并关闭弹层后，再采集当前页。' };
    return null;
  };
  const login = () => {
    const blocked = gate();
    if (blocked) return { ...blocked, gate: true, status: blocked.code === 'VERIFICATION' ? 'verification' : blocked.code === 'LOGIN_REDIRECT_FAILED' ? 'login_failed' : 'logged_out', loggedIn: false };
    return readLoginIdentity();
  };
  const selection = () => {
    const selected = elements('[aria-selected="true"], [aria-checked="true"], [class*="selected"], [class*="Selected"], [class*="filter-tag"], [class*="filterTag"], [class*="condition-tag"], [class*="conditionTag"], [class*="active"]')
      .map(el => text(el)).filter(value => value.length && value.length < 60);
    for (const el of elements('span,div,a,button')) {
      const value = text(el);
      if (value.length < 28 && (/[×✕✖]$/.test(value) || el.querySelector('[class*="close"], [class*="Close"], [aria-label="删除"], [aria-label="移除"]'))) selected.push(value);
    }
    const keywords = elements('input:not([type="hidden"])').map(el => el.value).filter(Boolean);
    return { selected: [...new Set(selected)], keywords };
  };
  const collect = () => {
    const found = new Map(); const factoryIds = new Set(); let validFactoryLinks = 0;
    for (const anchor of elements('a[href]')) {
      const factoryUrl = href(anchor.getAttribute('href'), 'factory');
      if (!factoryUrl) continue;
      const memberId = new URL(factoryUrl).searchParams.get('memberId');
      validFactoryLinks++; factoryIds.add(memberId);
      let card = anchor;
      for (let parent = anchor.parentElement, depth = 0; parent && depth < 7; parent = parent.parentElement, depth++) {
        // Never absorb page-level filter regions or unrelated chat links when
        // a result page contains only one merchant.
        if (parent === document.body || parent === document.documentElement || parent.tagName === 'MAIN') break;
        const ids = new Set([...parent.querySelectorAll('a[href]')].map(el => href(el.getAttribute('href'), 'factory')).filter(Boolean).map(url => new URL(url).searchParams.get('memberId')));
        if (ids.size > 1 || text(parent).length > 2000) break;
        card = parent;
        if (parent.matches('article,li,[data-member-id],[data-memberid],[class*="factory-card"],[class*="factoryCard"],[class*="company-card"],[class*="companyCard"],[class*="company-item"],[class*="companyItem"]')) break;
      }
      const candidates = [anchor.getAttribute('title'), anchor.getAttribute('aria-label'), text(anchor), ...[...card.querySelectorAll('h1,h2,h3,h4,[class*="company-name"],[class*="companyName"],[class*="factory-name"],[class*="factoryName"],[class*="title"]')].map(el => text(el))];
      let merchantName = candidates.map(companyName).find(Boolean);
      if (!merchantName) merchantName = [...card.querySelectorAll('a,span,strong')].map(el => companyName(text(el))).find(Boolean);
      if (!merchantName) continue;
      const regionEl = [...card.querySelectorAll('[class*="location"],[class*="region"],[class*="address"],[class*="area"],[class*="city"]')].find(el => shown(el) && text(el).length < 70);
      const contact = [...card.querySelectorAll('a[href]')].map(el => href(el.getAttribute('href'), 'chat')).find(Boolean);
      if (!found.has(memberId)) found.set(memberId, { merchantName, memberId, region: regionEl ? text(regionEl) : '', factoryUrl, ...(contact ? { chatUrl: contact } : {}) });
    }
    const current = elements('[aria-current="page"], [class*="pagination"] [class*="active"], [class*="pagination"] [class*="current"], [class*="paging"] [class*="current"]')
      .map(el => text(el)).find(value => /^\d+$/.test(value));
    return { merchants: [...found.values()], page: current ? Number(current) : null,
      diagnostics: { validFactoryLinks, uniqueFactories: factoryIds.size, extractedMerchants: found.size, unnamedFactories: factoryIds.size - found.size } };
  };
  const captureCurrentPage = () => {
    // A single synchronous evaluation keeps gate, filters and merchants from
    // different renders from being mixed into one capture.
    const blocked = gate();
    if (blocked) return { sourceUrl: location.href, gate: blocked };
    return { sourceUrl: location.href, capturedAt: new Date().toISOString(), selection: selection(), ...collect() };
  };
  const geometry = el => {
    el.scrollIntoView?.({ block: 'center', inline: 'center' });
    const rect = el.getBoundingClientRect();
    if (!shown(el) || rect.width < 2 || rect.height < 2) return null;
    const x = Math.max(0, Math.min(innerWidth - 1, rect.x + rect.width / 2));
    const y = Math.max(0, Math.min(innerHeight - 1, rect.y + rect.height / 2));
    const hit = document.elementFromPoint(x, y);
    if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) return null;
    return { x, y };
  };
  const disabled = el => el.disabled || el.getAttribute('aria-disabled') === 'true' || /(?:^|[-_\s])disabled(?:$|[-_\s])/.test(el.className || '');
  const next = () => {
    const candidates = elements('a,button,[role="button"],[class*="next"]');
    const el = candidates.find(item => item.getAttribute('rel') === 'next' || /^(下一页|下一页\s*[>›»]|[>›»]\s*下一页)$/.test(text(item)) || /^(下一页|Next page)$/.test(item.getAttribute('aria-label') || ''));
    if (!el) return { available: false, missing: true };
    if (disabled(el) || disabled(el.parentElement || el)) return { available: false, missing: false };
    return { available: true, point: geometry(el) };
  };
  const contact = args => readFactoryContact(args);
  const chatContext = ({ merchantName }) => {
    const chatUrl = href(location.href, 'chat');
    if (!chatUrl) return { verified: false, detail: '当前页面不是带明确收件人标识的旺旺聊天页。' };
    const labels = elements('span,div,p,h1,h2,h3,h4,strong').filter(el => text(el) === '您正在沟通的商家');
    for (const label of labels) {
      for (let parent = label.parentElement, depth = 0; parent && depth < 5; parent = parent.parentElement, depth++) {
        if (parent === document.body || parent === document.documentElement || parent.tagName === 'MAIN') break;
        if (text(parent).length > 1800) break;
        const companies = [...parent.querySelectorAll('a,span,div,strong,h1,h2,h3,h4')].filter(shown).map(el => companyName(text(el))).filter(Boolean);
        // The first surrounding block containing company names defines the
        // current-merchant card. Never climb into the contact list/sidebar.
        if (companies.length) {
          const names = [...new Set(companies.map(companyKey))];
          if (names.length === 1 && names[0] === companyKey(merchantName)) return { verified: true, merchantName, chatUrl, recipient: new URL(chatUrl).searchParams.get('touid') };
          return { verified: false, mismatch: true, chatUrl };
          break;
        }
      }
    }
    return { verified: false, detail: '未在“您正在沟通的商家”区域核对到该商家的完整名称，已停止发送。', chatUrl };
  };
  const findComposer = () => {
    const candidates = elements('textarea,[contenteditable="true"],[role="textbox"]').filter(el => !el.disabled && el.getAttribute('aria-disabled') !== 'true');
    const matching = candidates.filter(el => /请输入消息|输入消息|发送消息/.test([el.getAttribute('placeholder'), el.getAttribute('data-placeholder'), el.getAttribute('aria-label')].join(' ')));
    if (matching.length === 1) return matching[0];
    const editors = candidates.filter(el => el.isContentEditable || el.getAttribute('contenteditable') === 'true');
    return editors.length === 1 ? editors[0] : null;
  };
  const composer = () => {
    const el = findComposer();
    if (!el) return null;
    el.setAttribute('data-factory-inquiry-composer', 'active');
    return { selector: '[data-factory-inquiry-composer="active"]', value: messageText('value' in el ? el.value : el.innerText || el.textContent) };
  };
  const sendButton = () => {
    const choices = elements('button,a,[role="button"],div,span').filter(el => /^发送(?:\s*[∨▾⌄])?$/.test(text(el)) && !disabled(el));
    const leaves = choices.filter(el => !choices.some(other => other !== el && el.contains(other)));
    const controls = [...new Set(leaves.map(el => el.closest('button,[role="button"]') || el))];
    if (controls.length !== 1) return null;
    const el = controls[0];
    return el && !disabled(el) ? geometry(el) : null;
  };
  const outgoing = ({ message }) => {
    const selector = '[data-direction="outgoing"], [data-is-self="true"], [data-self="true"], .message-item.outgoing, .message-item.self, .message-item.mine, .message-item.right, .im-message-item.is-me, .chat-message-right, [class*="messageItem"][class*="self"], [class*="message-item"][class*="self"], [class*="message-item"][class*="outgoing"]';
    const all = elements(selector);
    const roots = all.filter(el => !all.some(other => other !== el && other.contains(el)));
    let count = 0, failed = 0, pending = 0;
    for (const el of roots) {
      if (el.matches('textarea,[contenteditable="true"],[role="textbox"]') || el.closest('textarea,[contenteditable="true"]')) continue;
      const bodies = [...el.querySelectorAll('[class*="message-content"],[class*="messageContent"],[class*="bubble"],[data-message-text]')];
      const values = (bodies.length ? bodies : [el]).map(node => messageText(node.innerText || node.textContent));
      if (!values.includes(messageText(message))) continue;
      count++;
      const state = `${el.getAttribute('data-status') || ''} ${el.className || ''}`;
      if (/failed|error|失败/i.test(state) || el.querySelector('[class*="send-error"],[class*="send-fail"],[data-status="failed"],[aria-label*="发送失败"]')) failed++;
      if (/pending|sending/i.test(state) || el.querySelector('[class*="sending"],[data-status="pending"]')) pending++;
    }
    const warnings = elements('[role="alert"], [class*="toast"], [class*="Toast"]').map(el => text(el)).filter(value => /发送失败|消息.*失败|消息.*限制|禁止发送|操作.*频繁/.test(value));
    return { count, failed, pending, warnings, composerValue: composer()?.value ?? null };
  };
  return { gate, login, selection, collect, captureCurrentPage, next, contact, chatContext, composer, sendButton, outgoing };
}

function buildScript(operation, args = {}) {
  const operations = ['gate', 'login', 'selection', 'collect', 'captureCurrentPage', 'next', 'contact', 'chatContext', 'composer', 'sendButton', 'outgoing'];
  if (!operations.includes(operation)) throw new Error('Unknown DOM operation');
  return `(${domRuntime.toString()})(${isLoginErrorUrl.toString()}, ${readLoginIdentity.toString()}, ${readFactoryContact.toString()})[${JSON.stringify(operation)}](${JSON.stringify(args)})`;
}

module.exports = { domRuntime, buildScript };
