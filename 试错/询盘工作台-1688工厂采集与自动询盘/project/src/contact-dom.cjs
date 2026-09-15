'use strict';

// Self-contained by design: the adapter can inject this function with toString().
// It only reads the current document; it never scrolls, focuses, clicks or types.
function readFactoryContact({ merchantName, memberId } = {}) {
  const normalize = value => String(value ?? '').normalize('NFKC').replace(/[\s\u200b-\u200d\ufeff·•]/gu, '').trim();
  const text = element => String(element?.innerText || element?.textContent || '').trim();
  const directText = element => [...element.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent).join(' ').trim();
  const parentOf = element => element?.parentElement || element?.getRootNode?.().host || null;
  const expected = normalize(merchantName);
  const diagnostics = { code: '', detail: '', expectedName: String(merchantName || ''), expectedMemberId: String(memberId || ''), urlMemberId: '', memberIdMatches: false, observedNames: [], identityEvidence: [], contactCount: 0, visibleActionLabels: {}, hiddenContactCount: 0, recommendedContactCount: 0, observedChatLinkCount: 0, frameCount: 0, visibleFrameCount: 0, openShadowRootCount: 0, unmatchedShortLabels: [], scannedElementCount: 0, traversalTruncated: false };
  const result = (code, detail, fields = {}) => ({ verified: false, available: false, href: '', point: null, targetSelector: '', targetSelectorPath: [], foundName: diagnostics.observedNames[0] || '', detail, diagnostics: { ...diagnostics, code, detail }, ...fields });
  if (!expected || !memberId || typeof memberId !== 'string') return result('INVALID_MERCHANT', '缺少待核对的完整工厂名称或商家 ID。');

  let pageUrl;
  try { pageUrl = new URL(location.href); } catch { return result('FACTORY_URL_MISMATCH', '当前页面地址无法核对。'); }
  const ids = pageUrl.searchParams.getAll('memberId');
  diagnostics.urlMemberId = ids.length === 1 ? ids[0] : '';
  diagnostics.memberIdMatches = ids.length === 1 && ids[0] === memberId;
  if (pageUrl.protocol !== 'https:' || pageUrl.hostname !== 'sale.1688.com' || pageUrl.port || pageUrl.username || pageUrl.password || pageUrl.pathname !== '/factory/card.html' || !diagnostics.memberIdMatches) return result('FACTORY_URL_MISMATCH', '当前工厂页面的商家 ID 与采集记录不一致，未核对在线沟通入口。');

  const allElements = [];
  const roots = [{ root: document, depth: 0 }];
  for (let index = 0; index < roots.length && allElements.length < 12000; index++) {
    const { root, depth } = roots[index];
    for (const element of root.querySelectorAll('*')) {
      if (allElements.length >= 12000) { diagnostics.traversalTruncated = true; break; }
      allElements.push(element);
      if (element.shadowRoot) {
        if (roots.length < 33 && depth < 5) { roots.push({ root: element.shadowRoot, depth: depth + 1 }); diagnostics.openShadowRootCount++; }
        else diagnostics.traversalTruncated = true;
      }
    }
  }
  diagnostics.scannedElementCount = allElements.length;
  const visibleCache = new WeakMap();
  const visible = element => {
    if (visibleCache.has(element)) return visibleCache.get(element);
    for (let node = element; node?.nodeType === 1; node = parentOf(node)) {
      const style = getComputedStyle(node);
      if (node.hidden || node.getAttribute('aria-hidden') === 'true' || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === '0') { visibleCache.set(element, false); return false; }
    }
    const rect = element.getBoundingClientRect();
    const shown = rect.width > 0 && rect.height > 0;
    visibleCache.set(element, shown); return shown;
  };
  const recommendationLabel = value => /^(?:(?:为你|为您|给你|给您)?推荐(?:相似|类似|相关)?(?:工厂|商家|供应商|企业)|猜你喜欢|相关推荐|更多(?:相似|类似|相关)(?:工厂|商家)|(?:其他|相似|类似)(?:工厂|商家|供应商))(?:换一批|查看更多)?$/u.test(normalize(value).replace(/[>›»→]+$/u, ''));
  const recommendationCache = new WeakMap();
  const recommended = element => {
    if (recommendationCache.has(element)) return recommendationCache.get(element);
    for (let node = element; node && node !== document.body; node = parentOf(node)) {
      const owner = node.getAttribute('data-member-id') || node.getAttribute('data-memberid');
      if (owner && owner !== memberId) { recommendationCache.set(element, true); return true; }
      const marker = `${node.id || ''} ${node.className || ''} ${node.getAttribute('aria-label') || ''} ${node.getAttribute('data-section') || ''}`;
      if (/recommend|related|similar|suggest|guess|猜你喜欢|相关推荐|推荐工厂|推荐商家|其他工厂|相似工厂/i.test(marker) || (text(node).length < 50 && recommendationLabel(text(node)))) { recommendationCache.set(element, true); return true; }
      // A plain p/span recommendation title may precede the cards in a shared
      // outer layout. Exclude only following branches, never the factory above.
      for (let sibling = node.previousElementSibling, steps = 0; sibling && steps < 12; sibling = sibling.previousElementSibling, steps++) {
        const label = text(sibling);
        if (label.length < 50 && recommendationLabel(label)) { recommendationCache.set(element, true); return true; }
        if (label.length < 40 && /^(?:本厂|当前工厂|工厂档案|厂长|联系信息|联系方式)/u.test(label)) break;
      }
    }
    recommendationCache.set(element, false);
    return false;
  };
  const companyNames = value => {
    const pieces = String(value || '').split(/[|｜\n\r_—\-【】\[\]]/u).map(part => part.trim());
    const names = [];
    for (const piece of pieces) {
      const match = piece.match(/^(.{4,100}?(?:有限责任公司|股份有限公司|有限公司|合作社|加工厂|制造厂|制品厂|文具厂|工厂|公司|工作室|商行|经营部|厂))(?:$|[\s（(:：]|企业|官网|网站|首页)/u);
      if (match && !recommendationLabel(piece) && !/^(?:1688|阿里巴巴)?(?:找|搜|找好|搜全部|查看全部|全部)?工厂$/u.test(normalize(match[1]))) names.push(match[1].trim());
    }
    return names;
  };
  const titleNames = companyNames(document.title);
  const normalizedTitle = normalize(document.title);
  const titleMatches = titleNames.some(name => normalize(name) === expected) || normalizedTitle === expected || (normalizedTitle.startsWith(expected) && /^[\-—_|｜:：]/u.test(normalizedTitle.slice(expected.length)));
  if (titleMatches && !titleNames.some(name => normalize(name) === expected)) titleNames.unshift(String(merchantName));
  const titleConflict = titleNames.length > 0 && !titleMatches;
  for (const name of titleNames) if (!diagnostics.observedNames.includes(name)) diagnostics.observedNames.push(name);
  if (titleMatches) diagnostics.identityEvidence.push({ kind: 'document_title', name: titleNames.find(name => normalize(name) === expected) });

  const primaryArea = element => {
    if (/^H[12]$/.test(element.tagName)) return 'main_heading';
    for (let node = element; node && node !== document.body; node = parentOf(node)) {
      const ownId = node.getAttribute('data-member-id') || node.getAttribute('data-memberid');
      if (ownId) return ownId === memberId ? 'matching_member_section' : '';
      if (node.matches('main,[role="main"],article,[class*="factory-detail"],[class*="factoryDetail"],[class*="company-detail"],[class*="companyDetail"],[class*="factory-profile"],[class*="factoryProfile"],[class*="company-profile"],[class*="companyProfile"],[class*="factory-name"],[class*="factoryName"],[class*="company-name"],[class*="companyName"]')) return 'primary_factory_section';
    }
    const parentText = text(element.parentElement);
    if (parentText.length < 180 && /(?:工厂名称|企业名称|公司名称)\s*[:：]?/.test(parentText)) return 'company_name_field';
    return '';
  };

  const identityMatches = [];
  for (const element of allElements) {
    if (/^(?:HTML|HEAD|BODY|SCRIPT|STYLE|NOSCRIPT|TEMPLATE|META|LINK|TITLE|TEXTAREA|INPUT|SELECT|OPTION)$/u.test(element.tagName)) continue;
    if (!visible(element) || recommended(element)) continue;
    const area = primaryArea(element);
    const combined = text(element);
    const safeCombinedName = element.children.length && normalize(combined) === expected && (area || titleMatches) && [...element.querySelectorAll('*')].every(child => !recommended(child) && (!text(child) || visible(child)));
    const values = [{ kind: 'visible_text', value: safeCombinedName ? combined : directText(element) }, { kind: 'title_attribute', value: element.getAttribute('title') }, { kind: 'aria_label', value: element.getAttribute('aria-label') }, { kind: 'image_alt', value: element.tagName === 'IMG' ? element.getAttribute('alt') : '' }].filter(item => item.value && item.value.length <= 200);
    for (const { kind, value } of values) {
      if (area || titleMatches) {
        for (const name of companyNames(value)) if (!diagnostics.observedNames.includes(name) && diagnostics.observedNames.length < 12) diagnostics.observedNames.push(name);
      }
      if (normalize(value) === expected) identityMatches.push({ kind, element, area });
    }
  }
  if (titleConflict) return result('FACTORY_NAME_CONFLICT', `当前页面标题显示“${titleNames[0]}”，与待核对工厂名称不一致。`);
  if (!identityMatches.length) return result('FACTORY_NAME_NOT_FOUND', '当前页面未找到可见的完整工厂名称；已检查普通文字、标题属性及无障碍标签。');
  const identity = identityMatches.find(match => match.area || titleMatches);
  if (!identity) return result('FACTORY_REGION_UNCONFIRMED', '找到了完整名称，但缺少当前工厂主区域或页面标题的交叉证据，暂不能确认它属于本厂。');
  diagnostics.identityEvidence.push({ kind: identity.kind, area: identity.area || 'title_cross_checked_page', name: String(merchantName) });
  if (!diagnostics.observedNames.some(name => normalize(name) === expected)) diagnostics.observedNames.unshift(String(merchantName));

  const contactLabel = value => normalize(value).replace(/[^\p{L}\p{N}]/gu, '') === '在线沟通';
  const parseChatLink = raw => {
    if (!raw) return null;
    try {
      const url = new URL(raw, location.href);
      const recipients = url.searchParams.getAll('touid');
      if (url.protocol === 'https:' && url.hostname === 'air.1688.com' && !url.port && !url.username && !url.password && /\/def_cbu_web_im\/index\.html$/.test(url.pathname) && recipients.length === 1 && recipients[0].trim()) return { href: url.href, recipient: recipients[0] };
    } catch { /* Only literal, observed official chat links qualify. */ }
    return null;
  };
  const targetFor = element => {
    for (let node = element; node && node !== document.body; node = parentOf(node)) {
      if (node.matches('a,button,[role="button"],[role="link"],input[type="button"],input[type="submit"],input[type="image"]')) return node;
    }
    const childControls = [...element.querySelectorAll('a,button,[role="button"],[role="link"],input[type="button"],input[type="submit"],input[type="image"]')].filter(node => [directText(node), text(node), node.getAttribute('aria-label'), node.getAttribute('title'), node.getAttribute('alt')].some(contactLabel) || parseChatLink(node.getAttribute('href')));
    if (childControls.length === 1) return childControls[0];
    let target = element;
    for (let parent = parentOf(element), depth = 0; parent && parent !== document.body && depth < 3; parent = parentOf(parent), depth++) {
      if (!contactLabel(text(parent)) || recommended(parent)) break;
      target = parent;
    }
    return target;
  };
  const targets = new Set();
  const hiddenTargets = new Set(), recommendedTargets = new Set();
  const actionTargets = new Map();
  for (const element of allElements) {
    if (element.tagName === 'IFRAME') { diagnostics.frameCount++; if (visible(element)) diagnostics.visibleFrameCount++; }
    if (/^(?:HTML|HEAD|BODY|SCRIPT|STYLE|NOSCRIPT|TEMPLATE|META|LINK|TITLE|TEXTAREA|SELECT|OPTION)$/u.test(element.tagName) || (element.tagName === 'INPUT' && !/^(button|submit|image)$/i.test(element.type))) continue;
    const labels = [...new Set([directText(element), text(element), element.getAttribute('aria-label'), element.getAttribute('title'), /^(IMG|INPUT)$/u.test(element.tagName) ? element.getAttribute('alt') : '', element.tagName === 'INPUT' ? element.value : ''].filter(value => value && value.length <= 60))];
    const explicitLabel = labels.some(contactLabel);
    const observedLink = parseChatLink(element.getAttribute('href'));
    const isVisible = visible(element);
    const isRecommended = recommended(element);
    for (const label of labels) {
      const normalized = normalize(label).replace(/[^\p{L}\p{N}]/gu, '');
      if (isVisible && !isRecommended && /^(在线沟通|电话联系|联系客服|在线客服|联系商家|留言咨询|立即询价|立即咨询|发送询盘|在线联系|在线洽谈)$/u.test(normalized)) {
        if (!actionTargets.has(normalized)) actionTargets.set(normalized, new Set());
        actionTargets.get(normalized).add(targetFor(element));
      } else if (isVisible && !isRecommended && !contactLabel(label) && label.length <= 36 && /在线|沟通|联系|咨询|客服|询价|询盘|留言/u.test(label) && !/https?:|@|token|cookie|password|secret/i.test(label)) {
        const snippet = label.replace(/\d{5,}/g, '[号码]').trim();
        if (diagnostics.unmatchedShortLabels.length < 12 && !diagnostics.unmatchedShortLabels.includes(snippet)) diagnostics.unmatchedShortLabels.push(snippet);
      }
    }
    if (!explicitLabel && !observedLink) continue;
    const target = targetFor(element);
    if (!isVisible || !visible(target)) { hiddenTargets.add(target); continue; }
    if (isRecommended || recommended(target)) { recommendedTargets.add(target); continue; }
    if (observedLink) diagnostics.observedChatLinkCount++;
    targets.add(target);
  }
  diagnostics.visibleActionLabels = Object.fromEntries([...actionTargets].map(([label, controls]) => [label, controls.size]));
  diagnostics.hiddenContactCount = hiddenTargets.size;
  diagnostics.recommendedContactCount = recommendedTargets.size;
  diagnostics.contactCount = targets.size;
  if (!targets.size) {
    const detail = hiddenTargets.size || recommendedTargets.size ? `已核对本厂完整名称；发现 ${hiddenTargets.size} 个隐藏入口、${recommendedTargets.size} 个其他或推荐商家入口，未取得本厂可用的在线沟通入口。` : `已核对本厂完整名称，但未找到明确“在线沟通”文字或已观察到的官方聊天链接。当前有 ${diagnostics.frameCount} 个子页面、${diagnostics.openShadowRootCount} 个开放组件区域。`;
    return result(hiddenTargets.size ? 'CONTACT_HIDDEN' : recommendedTargets.size ? 'CONTACT_ONLY_RECOMMENDED' : 'CONTACT_NOT_FOUND', detail, { verified: true });
  }

  const linkFor = target => {
    const placeholder = raw => !raw || raw.startsWith('#') || /^javascript:\s*(?:void\s*\(\s*0\s*\)|;?)\s*;?$/i.test(raw);
    const ownRaw = target.getAttribute('href');
    const ownLink = parseChatLink(ownRaw);
    if (ownLink) return { ...ownLink, unsafe: false };
    if (!placeholder(ownRaw)) return { href: '', unsafe: true };
    const descendants = [...target.querySelectorAll('[href]')].filter(node => !placeholder(node.getAttribute('href')));
    // A broad control containing another merchant's or a hidden link is not a
    // safe click fallback. Do not merely drop that URL and click the same box.
    if (descendants.some(node => !visible(node) || recommended(node))) return { href: '', unsafe: false, ambiguous: true };
    const links = descendants.map(node => parseChatLink(node.getAttribute('href'))).filter(Boolean);
    if (new Set(links.map(link => link.recipient)).size > 1) return { href: '', unsafe: false, ambiguous: true };
    if (links.length) return { ...links[0], unsafe: false };
    return { href: '', unsafe: descendants.length > 0 };
  };
  const entries = [...targets].map(target => ({ target, ...linkFor(target) }));
  if (entries.some(entry => entry.ambiguous)) return result('CONTACT_AMBIGUOUS', '在线沟通容器混有其他商家、隐藏链接或多个聊天对象，已停止，避免选错入口。', { verified: true });
  const safeEntries = entries.filter(entry => !entry.unsafe);
  if (!safeEntries.length) return result('CONTACT_LINK_UNSAFE', '找到了在线沟通文字，但其链接不是可核对的 1688 官方聊天入口。', { verified: true });
  const recipients = new Set(safeEntries.filter(entry => entry.href).map(entry => entry.recipient));
  if (recipients.size > 1 || (safeEntries.length > 1 && safeEntries.some(item => !item.href))) return result('CONTACT_AMBIGUOUS', '当前页面有多个不同的在线沟通入口，无法确定应使用哪一个。', { verified: true });
  const entry = safeEntries.find(item => item.href) || safeEntries[0];
  const target = entry.target;
  const targetSelectorPath = [];
  for (let segmentTarget = target; segmentTarget; segmentTarget = segmentTarget.getRootNode()?.host) {
    const selectorParts = [];
    for (let node = segmentTarget; node?.nodeType === 1; node = node.parentElement) {
      const parent = node.parentElement || node.getRootNode();
      const peers = parent?.children ? [...parent.children].filter(peer => peer.tagName === node.tagName) : [node];
      selectorParts.unshift(`${node.tagName.toLowerCase()}:nth-of-type(${peers.indexOf(node) + 1})`);
    }
    targetSelectorPath.unshift(selectorParts.join(' > '));
  }
  const targetSelector = targetSelectorPath.length === 1 ? targetSelectorPath[0] : '';
  const isDisabled = target.disabled || target.getAttribute('aria-disabled') === 'true' || /(?:^|[-_\s])disabled(?:$|[-_\s])/i.test(target.className || '');
  if (isDisabled) return result('CONTACT_DISABLED', '已找到在线沟通入口，但按钮当前处于不可用状态。', { verified: true, targetSelector, targetSelectorPath });
  const rect = target.getBoundingClientRect();
  const left = Math.max(0, rect.left ?? rect.x), top = Math.max(0, rect.top ?? rect.y);
  const right = Math.min(innerWidth, (rect.left ?? rect.x) + rect.width), bottom = Math.min(innerHeight, (rect.top ?? rect.y) + rect.height);
  let point = right > left && bottom > top ? { x: (left + right) / 2, y: (top + bottom) / 2 } : null;
  let issue = point ? '' : 'CONTACT_OUTSIDE_VIEW';
  if (point && typeof document.elementFromPoint === 'function') {
    let hit = document.elementFromPoint(point.x, point.y);
    for (let depth = 0; hit?.shadowRoot?.elementFromPoint && depth < 6; depth++) {
      const deeper = hit.shadowRoot.elementFromPoint(point.x, point.y);
      if (!deeper || deeper === hit) break;
      hit = deeper;
    }
    let shadowHostHit = false;
    for (let root = target.getRootNode(); root?.host; root = root.host.getRootNode()) if (root.host === hit) shadowHostHit = true;
    const unsupportedHostFallback = shadowHostHit && typeof hit?.shadowRoot?.elementFromPoint !== 'function';
    let composedTargetHit = false;
    for (let node = hit; node; node = parentOf(node)) if (node === target) composedTargetHit = true;
    if (hit && ((!composedTargetHit && !unsupportedHostFallback) || recommended(hit))) { point = null; issue = 'CONTACT_OCCLUDED'; }
  }
  if (!entry.href && !point) return result(issue, issue === 'CONTACT_OCCLUDED' ? '已找到在线沟通按钮，但点击位置被其他页面元素遮挡。' : '已找到在线沟通按钮，但它当前不在可操作的视口内。', { verified: true, targetSelector, targetSelectorPath });
  return result('READY', entry.href ? '已核对本厂完整名称，并观察到官方在线沟通链接。' : '已核对本厂完整名称和可操作的在线沟通按钮。', { verified: true, available: true, href: entry.href, point, targetSelector, targetSelectorPath, diagnostics: { ...diagnostics, code: 'READY', detail: entry.href ? '已观察到官方聊天链接。' : '已观察到在线沟通按钮，尚未得到聊天链接。', interactionIssue: issue } });
}

module.exports = { readFactoryContact };
