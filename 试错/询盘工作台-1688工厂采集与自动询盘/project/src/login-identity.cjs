'use strict';

// This function is serialized into the page. Keep all helpers inside it and
// read only visible identity UI; do not inspect cookies, storage or app state.
function readLoginIdentity() {
  const result = (status, account, detail, evidence) => ({ status, loggedIn: status === 'logged_in', account: account || '', detail, evidence, ...(status === 'logged_out' ? { code: 'NEEDS_LOGIN' } : {}) });
  const unknown = (detail, evidence = []) => result('unknown', '', detail, evidence);
  let current;
  try { current = new URL(location.href); } catch { return unknown('当前页面地址不可识别。'); }
  if (window.top !== window.self || current.protocol !== 'https:' || current.username || current.password || !(current.hostname === '1688.com' || current.hostname.endsWith('.1688.com'))) {
    return unknown('当前不是 1688 顶层页面，不能据此确认 1688 登录。', ['unsupported_context']);
  }
  if (/^(?:login|passport|auth)\./i.test(current.hostname) || /\/(?:member\/(?:signin|login)|login|newlogin|oauth|authorize)(?:[/.]|$)/i.test(current.pathname)) {
    return result('logged_out', '', '仍在登录页面，请完成登录并等待返回 1688。', ['auth_page']);
  }

  const tidy = value => String(value || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const excluded = '[role="dialog"],dialog,[class*="modal"],[class*="Modal"],article,[role="article"],[class*="review-list"],[class*="reviewList"],[class*="message-list"],[class*="messageList"],[class*="message-content"],[class*="messageContent"],textarea,[contenteditable="true"]';
  const visibility = new WeakMap(); const content = new WeakMap(); const navigation = new WeakMap();
  const shown = el => {
    if (!el || el.nodeType !== 1) return false;
    if (visibility.has(el)) return visibility.get(el);
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hidden || node.getAttribute('aria-hidden') === 'true' || style.display === 'none' || /^(hidden|collapse)$/.test(style.visibility) || style.opacity === '0') { visibility.set(el, false); return false; }
    }
    const rect = el.getBoundingClientRect();
    const visible = rect.width > 0 && rect.height > 0;
    visibility.set(el, visible); return visible;
  };
  const text = el => {
    if (!el) return '';
    const read = node => {
      if (node.nodeType === 3) return node.nodeValue || '';
      if (node.nodeType !== 1 || /^(SCRIPT|STYLE|NOSCRIPT|SVG)$/.test(node.tagName) || !shown(node)) return '';
      if (!content.has(node)) content.set(node, [...node.childNodes].map(read).join(''));
      return content.get(node);
    };
    return tidy(read(el));
  };
  const eligible = el => shown(el) && !el.closest(excluded);
  const elements = selector => [...document.querySelectorAll(selector)].filter(eligible);
  const topSelector = 'header,[role="banner"],#alibar,#ali-masthead,#J_AliBar,#ali-common-header,[class*="alibar"],[class*="site-nav"],[class*="siteNav"],[class*="top-nav"],[class*="topNav"],[class*="topbar"],[class*="topBar"]';
  const accountSelector = '[class*="login-info"],[class*="loginInfo"],#userinfo,[data-role="account"],[data-testid="account-info"]';
  const inKnownTop = el => !!el.closest(topSelector);
  const inAccount = el => !!el.closest(accountSelector);
  const topNavigation = el => {
    if (inKnownTop(el)) return true;
    if (navigation.has(el)) return navigation.get(el);
    const remember = value => { navigation.set(el, value); return value; };
    const rect = el.getBoundingClientRect();
    const top = Number.isFinite(rect.top) ? rect.top : rect.y;
    if (!Number.isFinite(top) || top < 0 || top > 240 || rect.height > 100) return remember(false);
    // Older factory headers have no stable class. Require a compact navigation
    // block with multiple recognizable 1688 navigation labels, not body text.
    for (let parent = el.parentElement, depth = 0; parent && depth < 5; parent = parent.parentElement, depth++) {
      if (/^(BODY|HTML|MAIN|ARTICLE)$/.test(parent.tagName)) break;
      const bounds = parent.getBoundingClientRect();
      if (bounds.height > 260 || !eligible(parent)) continue;
      const value = text(parent);
      if (value.length > 500) break;
      const markers = ['手机阿里', '1688首页', '我的阿里', '采购车', '网站导航'].filter(marker => value.includes(marker));
      if (markers.length >= 2) return remember(true);
    }
    return remember(false);
  };
  const cleanAccount = value => {
    const cleaned = tidy(value).replace(/[\s⌄▾▿▼∨⌃▴▲]+$/u, '').trim();
    if (!cleaned || [...cleaned].length > 80 || /[\r\n<>]/.test(cleaned)) return '';
    if (/登录|登陆|注册|退出|注销|欢迎|您好|你好|我的阿里|会员中心|账号管理|账户管理|个人中心|采购车|找工厂|网站导航|手机阿里/.test(cleaned)) return '';
    if (/^(?:1688|阿里巴巴|首页|消息|会员|账号|账户|用户|昵称|游客|访客|未登录|点击头像|头像|展开|收起|账户信息|账号信息|个人信息|我的账户|我的账号|undefined|null)$/i.test(cleaned)) return '';
    if (/^(?:亲|亲爱的用户|尊敬的用户|尊贵会员|会员朋友|(?:来到|回到|访问|使用|浏览)\s*(?:1688|阿里巴巴)(?:网站|官网)?)$/.test(cleaned)) return '';
    return cleaned;
  };
  const isControl = el => !!el.closest('a,button,[role="button"]');
  const loginWords = /^(?:登录|登陆|请登录|立即登录|账号登录|帐号登录|免费注册|登录\s*[/／]\s*注册)$/;
  const controls = elements('a,button,[role="button"],span,div,header,nav');
  const loginControl = controls.find(el => loginWords.test(text(el)) && (topNavigation(el) || inAccount(el) || isControl(el) && el.parentElement === document.body));
  if (loginControl) return result('logged_out', '', '1688 页面仍显示登录入口，请完成登录后再检测。', ['login_control']);

  const found = [];
  const add = (value, signal) => { const account = cleanAccount(value); if (account) found.push({ account, signal }); };
  const names = elements('[data-account-name],[data-user-name],[class*="user-nick"],[class*="userNick"],[class*="user-name"],[class*="userName"],[class*="nick-name"],[class*="nickname"],[class*="account-name"],[class*="accountName"],[class*="member-name"],[class*="memberName"],.site-nav-login-info-nick');
  for (const el of names) {
    if (!(inAccount(el) || topNavigation(el) || el.hasAttribute('data-account-name'))) continue;
    const value = el.getAttribute('data-account-name') || el.getAttribute('data-user-name') || text(el);
    add(value, 'account_container');
  }
  // A member/nick child inside an explicit login-info container can have a
  // generated class without matching one of the standalone name selectors.
  for (const el of elements(`${accountSelector.split(',').map(selector => `${selector} [class*="nick"],${selector} [class*="member"]`).join(',')}`)) add(text(el), 'account_container');

  for (const el of controls) {
    if (!topNavigation(el)) continue;
    const value = text(el);
    if (/^tb\d{6,}(?:(?:…|\.{3}))?[\s⌄▾▿▼∨⌃▴▲]*$/u.test(value)) add(value, 'top_navigation_account');
    if (value.length > 100) continue;
    const greeting = value.match(/^(?:您好|你好|欢迎您|欢迎回来|欢迎)[，,！!：:\s]+(.+?)[！!。]?$/u)
      || value.match(/^(.+?)[，,：:\s]+(?:您好|你好|欢迎回来)[！!。]?$/u);
    if (greeting) add(greeting[1], 'top_greeting');
    // Greeting and account are often separate inline elements; do not append
    // adjacent account-management links to the nickname.
    if (!isControl(el) && el.children.length) continue;
    let before = '';
    for (let sibling = el.previousSibling; sibling; sibling = sibling.previousSibling) {
      before = (sibling.nodeType === 3 ? sibling.nodeValue : text(sibling)) + before;
      if (before.length > 100) break;
    }
    if (/(?:您好|你好|欢迎您|欢迎回来|欢迎)[，,！!：:\s]*$/u.test(tidy(before))) add(value, 'top_greeting');
  }

  const logoutWords = /^(?:退出|退出登录|安全退出|注销登录)$/;
  const logout = controls.some(el => {
    if (!isControl(el) || !logoutWords.test(text(el))) return false;
    if (topNavigation(el) || inAccount(el)) return true;
    try {
      const link = new URL(el.closest('a')?.getAttribute('href') || '', location.href);
      return link.protocol === 'https:' && !link.username && !link.password && (link.hostname === '1688.com' || link.hostname.endsWith('.1688.com')) && /\/(?:member\/)?(?:logout|signout)(?:[/.]|$)/i.test(link.pathname);
    } catch { return false; }
  });
  const accounts = [...new Set(found.map(item => item.account))];
  const short = value => value.replace(/(?:…|\.{3})$/, '');
  const compatible = (a, b) => a === b || /(?:…|\.{3})$/.test(a) && b.startsWith(short(a)) || /(?:…|\.{3})$/.test(b) && a.startsWith(short(b));
  if (accounts.some(a => accounts.some(b => !compatible(a, b)))) return unknown('页面上的账号标识不一致，暂不确认登录，请检查官网当前账号。', ['conflicting_accounts']);
  if (accounts.length) {
    const account = accounts.find(value => !/(?:…|\.{3})$/.test(value)) || accounts.sort((a, b) => b.length - a.length)[0];
    return result('logged_in', account, '1688 顶层页面已识别到当前账号。', [...new Set(found.map(item => item.signal).concat(logout ? ['logout_control'] : []))]);
  }
  if (logout) return result('logged_in', '', '1688 页面显示可用的退出登录入口。', ['logout_control']);
  return unknown('1688 页面尚未出现可靠的当前账号或退出入口，暂不能确认登录。', ['identity_not_found']);
}

module.exports = { readLoginIdentity };
