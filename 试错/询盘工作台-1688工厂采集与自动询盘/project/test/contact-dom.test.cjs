'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { readFactoryContact } = require('../src/contact-dom.cjs');

const NAME = '杭州泽生文具有限公司';
const ID = 'b2b-contact-fixture';
const FACTORY = `https://sale.1688.com/factory/card.html?memberId=${ID}`;
const CHAT = 'https://air.1688.com/app/ocms-fusion-components-1688/def_cbu_web_im/index.html?touid=cnalichnobserved&siteid=cnalichn';

function fixture(t, body, { title = `${NAME}-企业介绍-1688`, url = FACTORY } = {}) {
  const dom = new JSDOM(`<!doctype html><title>${title}</title>${body}`, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ x: 30, y: 40, left: 30, top: 40, width: 160, height: 35 });
  dom.window.document.elementFromPoint = () => null;
  dom.window.HTMLElement.prototype.click = () => { throw new Error('must not click'); };
  dom.window.HTMLElement.prototype.focus = () => { throw new Error('must not focus'); };
  dom.window.HTMLElement.prototype.scrollIntoView = () => { throw new Error('must not scroll'); };
  t.after(() => dom.window.close());
  const read = patch => JSON.parse(JSON.stringify(dom.window.eval(`(${readFactoryContact.toString()})(${JSON.stringify({ merchantName: NAME, memberId: ID, ...patch })})`)));
  return { dom, read };
}

test('page title plus a plain name span identifies the factory independently of the contact card', t => {
  const { read } = fixture(t, `<section><div class="hero"><img><span>${NAME}</span></div></section><aside><div>厂长</div><button><i>\ue001</i><span> 在 线 沟 通 </span></button></aside>`);
  const result = read();
  assert.equal(result.verified, true);
  assert.equal(result.available, true);
  assert.equal(result.href, '');
  assert.ok(result.point);
  assert.equal(result.diagnostics.code, 'READY');
  assert.ok(result.diagnostics.identityEvidence.some(item => item.kind === 'document_title'));
  assert.ok(result.diagnostics.identityEvidence.some(item => item.kind === 'visible_text'));
});

test('plain title and aria-label attributes can provide exact visible name evidence', t => {
  for (const attribute of ['title', 'aria-label']) {
    const { read } = fixture(t, `<div ${attribute}="${NAME}"><img alt="工厂"></div><a href="${CHAT}"><span>在线沟通</span></a>`);
    const result = read();
    assert.equal(result.verified, true);
    assert.equal(result.href, CHAT);
    assert.ok(result.diagnostics.identityEvidence.some(item => item.kind === (attribute === 'title' ? 'title_attribute' : 'aria_label')));
  }
});

test('a full main-area name can establish identity when the document title is generic', t => {
  const { read } = fixture(t, `<main><span>${NAME}</span></main><button>在线沟通</button>`, { title: '1688 找工厂' });
  assert.equal(read().verified, true);
});

test('matching memberId alone cannot substitute for a complete factory name', t => {
  const { read } = fixture(t, '<main><span>泽生文具</span></main><button>在线沟通</button>', { title: '1688 找工厂' });
  const result = read();
  assert.equal(result.verified, false);
  assert.equal(result.available, false);
  assert.equal(result.diagnostics.code, 'FACTORY_NAME_NOT_FOUND');
});

test('recommended merchant names cannot establish current factory identity', t => {
  const { read } = fixture(t, `<main><h1>另一家用品有限公司</h1></main><section class="recommend-list"><span>${NAME}</span><button>在线沟通</button></section>`, { title: '1688 找工厂' });
  const result = read();
  assert.equal(result.verified, false);
  assert.equal(result.diagnostics.code, 'FACTORY_NAME_NOT_FOUND');
  assert.ok(result.diagnostics.observedNames.includes('另一家用品有限公司'));
});

test('page title conflict is reported even when a main section contains the expected name', t => {
  const { read } = fixture(t, `<main><span>${NAME}</span></main><button>在线沟通</button>`, { title: '另一家用品有限公司-企业介绍' });
  const result = read();
  assert.equal(result.verified, false);
  assert.equal(result.diagnostics.code, 'FACTORY_NAME_CONFLICT');
  assert.equal(result.foundName, '另一家用品有限公司');
});

test('a generic page title and unscoped name do not establish a current-factory area', t => {
  const { read } = fixture(t, `<div><span>${NAME}</span></div><button>在线沟通</button>`, { title: '1688 找工厂' });
  assert.equal(read().diagnostics.code, 'FACTORY_REGION_UNCONFIRMED');
});

test('mismatched or duplicated URL merchant IDs stop identity verification', t => {
  for (const url of [FACTORY.replace(ID, 'other'), `${FACTORY}&memberId=${ID}`, FACTORY.replace('sale.1688.com', 'sale.1688.com.evil.test')]) {
    const { read } = fixture(t, `<main>${NAME}</main><button>在线沟通</button>`, { url });
    assert.equal(read().diagnostics.code, 'FACTORY_URL_MISMATCH');
  }
});

test('contact absence has a different diagnostic from missing identity', t => {
  const { read } = fixture(t, `<span>${NAME}</span><button>电话联系</button>`);
  const result = read();
  assert.equal(result.verified, true);
  assert.equal(result.available, false);
  assert.equal(result.diagnostics.code, 'CONTACT_NOT_FOUND');
});

test('recommended chat links are ignored while the current-factory button remains selectable', t => {
  const { read } = fixture(t, `<span>${NAME}</span><aside><div role="button"><img><span>在线沟通</span></div></aside><section class="related"><a href="${CHAT.replace('observed', 'other')}">在线沟通</a></section>`);
  const result = read();
  assert.equal(result.available, true);
  assert.equal(result.href, '');
  assert.equal(result.diagnostics.contactCount, 1);
});

test('observed protocol-relative official chat href is resolved without guessing a recipient', t => {
  const { read } = fixture(t, `<span>${NAME}</span><a href="${CHAT.replace('https:', '')}"><i>💬</i>在线沟通</a>`);
  assert.equal(read().href, CHAT);
});

test('foreign and recipient-free links never become chat URLs or clickable fallbacks', t => {
  for (const href of ['https://evil.test/chat', CHAT.replace('touid=cnalichnobserved', 'touid='), CHAT.replace('https:', 'http:'), CHAT.replace('https://', 'https://u:p@'), `${CHAT}&touid=other`]) {
    const { read } = fixture(t, `<span>${NAME}</span><a href="${href}">在线沟通</a>`);
    const result = read();
    assert.equal(result.available, false);
    assert.equal(result.href, '');
    assert.equal(result.diagnostics.code, 'CONTACT_LINK_UNSAFE');
  }
});

test('an occluded button reports the obstruction without clicking, scrolling or altering a draft', t => {
  const { dom, read } = fixture(t, `<span>${NAME}</span><button>在线沟通</button><div id="cover">覆盖层</div><textarea>保留手动草稿</textarea>`);
  dom.window.document.elementFromPoint = () => dom.window.document.querySelector('#cover');
  const result = read();
  assert.equal(result.verified, true);
  assert.equal(result.available, false);
  assert.equal(result.point, null);
  assert.equal(result.diagnostics.code, 'CONTACT_OCCLUDED');
  assert.equal(dom.window.document.querySelector('textarea').value, '保留手动草稿');
});

test('a directly observed chat href stays readable even when its button is occluded', t => {
  const { dom, read } = fixture(t, `<span>${NAME}</span><a href="${CHAT}">在线沟通</a><div id="cover"></div>`);
  dom.window.document.elementFromPoint = () => dom.window.document.querySelector('#cover');
  const result = read();
  assert.equal(result.available, true);
  assert.equal(result.href, CHAT);
  assert.equal(result.point, null);
  assert.equal(result.diagnostics.interactionIssue, 'CONTACT_OCCLUDED');
});

test('disabled and outside-viewport buttons have specific diagnostics', t => {
  const disabled = fixture(t, `<span>${NAME}</span><button disabled>在线沟通</button>`);
  assert.equal(disabled.read().diagnostics.code, 'CONTACT_DISABLED');
  const outside = fixture(t, `<span>${NAME}</span><button>在线沟通</button>`);
  outside.dom.window.document.querySelector('button').getBoundingClientRect = () => ({ left: 2000, top: 3000, width: 100, height: 30 });
  const result = outside.read();
  assert.equal(result.diagnostics.code, 'CONTACT_OUTSIDE_VIEW');
  assert.ok(result.targetSelector);
  assert.equal(outside.dom.window.document.querySelector(result.targetSelector), outside.dom.window.document.querySelector('button'));
});

test('multiple different chat recipients remain ambiguous', t => {
  const { read } = fixture(t, `<span>${NAME}</span><a href="${CHAT}">在线沟通</a><a href="${CHAT.replace('observed', 'second')}">在线沟通</a>`);
  assert.equal(read().diagnostics.code, 'CONTACT_AMBIGUOUS');
});

test('hidden names and hidden recommended controls cannot affect the result', t => {
  const { read } = fixture(t, `<div style="display:none"><span>${NAME}</span></div><button>在线沟通</button>`);
  assert.equal(read().diagnostics.code, 'FACTORY_NAME_NOT_FOUND');
});

test('exact title prefix supports a factory name ending in 厂 and does not accept a shorter suffix name', t => {
  const name = '汕头市澄海区示例玩具厂';
  const { read } = fixture(t, `<span>${name}</span><button>在线沟通</button>`, { title: `${name}-企业介绍` });
  assert.equal(read({ merchantName: name }).verified, true);
  assert.equal(read({ merchantName: '示例玩具厂' }).verified, false);
});

test('a different member section cannot provide identity even if the document title matches', t => {
  const { read } = fixture(t, `<section data-member-id="another-member"><h1>${NAME}</h1></section><button>在线沟通</button>`);
  assert.equal(read().diagnostics.code, 'FACTORY_NAME_NOT_FOUND');
});

test('hit-testing the button ancestor does not incorrectly confirm a clickable target', t => {
  const { dom, read } = fixture(t, `<span>${NAME}</span><button style="pointer-events:none">在线沟通</button>`);
  dom.window.document.elementFromPoint = () => dom.window.document.body;
  assert.equal(read().diagnostics.code, 'CONTACT_OCCLUDED');
});

test('targetSelector identifies the unique control without adding attributes or changing the DOM', t => {
  const { dom, read } = fixture(t, `<span>${NAME}</span><aside><button>电话联系</button><button><i>旺旺</i><span>在线沟通</span></button></aside>`);
  const before = dom.window.document.documentElement.outerHTML;
  const result = read();
  assert.equal(result.available, true);
  assert.equal(dom.window.document.querySelector(result.targetSelector), dom.window.document.querySelectorAll('button')[1]);
  assert.equal(dom.window.document.documentElement.outerHTML, before);
  assert.equal(dom.window.document.querySelectorAll('[data-contact-target]').length, 0);
});

test('observed JavaScript placeholder anchors remain button targets without exposing a made-up chat URL', t => {
  for (const href of ['javascript:;', 'javascript:void(0)', 'javascript: void(0);']) {
    const { dom, read } = fixture(t, `<span>${NAME}</span><a href="${href}"><span>在线沟通</span></a>`);
    const result = read();
    assert.equal(result.available, true);
    assert.equal(result.href, '');
    assert.equal(dom.window.document.querySelector(result.targetSelector), dom.window.document.querySelector('a'));
  }
});

test('standalone p, em and custom contact labels with inline icon text remain discoverable', t => {
  for (const tag of ['p', 'em', 'contact-button']) {
    const { dom, read } = fixture(t, `<span>${NAME}</span><${tag}><i>旺旺</i>在线沟通</${tag}>`);
    const result = read();
    assert.equal(result.available, true, tag);
    assert.equal(result.href, '');
    assert.equal(dom.window.document.querySelector(result.targetSelector).tagName.toLowerCase(), tag);
  }
});

test('image alternative labels and unlabeled observed official chat links remain specific evidence', t => {
  const image = fixture(t, `<span>${NAME}</span><button><img alt="在线沟通"></button>`);
  assert.equal(image.read().available, true);
  const literal = fixture(t, `<span>${NAME}</span><a href="${CHAT}"><img alt="旺旺"></a>`);
  assert.equal(literal.read().href, CHAT);
  assert.equal(literal.read().diagnostics.observedChatLinkCount, 1);
});

test('a plain recommendation title excludes only following cards and keeps the earlier own contact', t => {
  const { read } = fixture(t, `<div><section><span>${NAME}</span><button>在线沟通</button></section><p>为你推荐相似工厂</p><div><span>宁波其他用品有限公司</span><a href="${CHAT}">在线沟通</a></div></div>`);
  const result = read();
  assert.equal(result.available, true);
  assert.equal(result.href, '');
  assert.equal(result.diagnostics.contactCount, 1);
  assert.equal(result.diagnostics.recommendedContactCount, 1);
  assert.deepEqual(result.diagnostics.observedNames, [NAME]);
});

test('hidden contact controls and recommendation-only controls have distinct diagnostics', t => {
  const hidden = fixture(t, `<span>${NAME}</span><button hidden>在线沟通</button><button>电话联系</button>`);
  const first = hidden.read();
  assert.equal(first.diagnostics.code, 'CONTACT_HIDDEN');
  assert.equal(first.diagnostics.hiddenContactCount, 1);
  assert.equal(first.diagnostics.visibleActionLabels.电话联系, 1);
  const recommended = fixture(t, `<span>${NAME}</span><section><em>为您推荐类似工厂</em><p>其他示例用品有限公司</p><button>在线沟通</button></section>`);
  const second = recommended.read();
  assert.equal(second.diagnostics.code, 'CONTACT_ONLY_RECOMMENDED');
  assert.equal(second.diagnostics.recommendedContactCount, 1);
  assert.equal(second.diagnostics.contactCount, 0);
});

test('phone, message and generic customer service actions are diagnostic labels, not contact replacements', t => {
  const { read } = fixture(t, `<span>${NAME}</span><button>电话联系</button><button>联系客服</button><button>留言咨询</button><em>在线沟通时间 12345678901</em><textarea>cookie=PRIVATE</textarea>`);
  const result = read();
  assert.equal(result.available, false);
  assert.equal(result.diagnostics.contactCount, 0);
  assert.equal(result.diagnostics.visibleActionLabels.电话联系, 1);
  assert.equal(result.diagnostics.visibleActionLabels.联系客服, 1);
  assert.equal(result.diagnostics.visibleActionLabels.留言咨询, 1);
  assert.ok(result.diagnostics.unmatchedShortLabels.includes('在线沟通时间 [号码]'));
  assert.equal(JSON.stringify(result).includes('12345678901'), false);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});

test('open shadow contact controls return a root-by-root selector path and count frames without reading them', t => {
  const { dom, read } = fixture(t, `<span>${NAME}</span><contact-shell></contact-shell><iframe></iframe><iframe hidden></iframe>`);
  const host = dom.window.document.querySelector('contact-shell');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<button><i>旺旺</i><em>在线沟通</em></button>';
  dom.window.document.elementFromPoint = () => host;
  root.elementFromPoint = () => root.querySelector('em');
  const before = root.innerHTML;
  const result = read();
  assert.equal(result.available, true);
  assert.equal(result.targetSelector, '');
  assert.equal(result.targetSelectorPath.length, 2);
  assert.equal(dom.window.document.querySelector(result.targetSelectorPath[0]), host);
  assert.equal(root.querySelector(result.targetSelectorPath[1]), root.querySelector('button'));
  assert.equal(result.diagnostics.openShadowRootCount, 1);
  assert.equal(result.diagnostics.frameCount, 2);
  assert.equal(result.diagnostics.visibleFrameCount, 1);
  assert.equal(root.innerHTML, before);
});

test('a shadow overlay cannot be bypassed by accepting the host hit', t => {
  const { dom, read } = fixture(t, `<span>${NAME}</span><contact-shell></contact-shell>`);
  const host = dom.window.document.querySelector('contact-shell');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<button>在线沟通</button><div id="overlay"></div>';
  dom.window.document.elementFromPoint = () => host;
  root.elementFromPoint = () => root.querySelector('#overlay');
  assert.equal(read().diagnostics.code, 'CONTACT_OCCLUDED');
  root.elementFromPoint = () => null;
  assert.equal(read().diagnostics.code, 'CONTACT_OCCLUDED');
  delete root.elementFromPoint;
  assert.equal(read().available, true, 'host fallback is limited to runtimes without shadow hit-testing');
});

test('hidden and recommended shadow hosts exclude otherwise visible child contact controls', t => {
  const { dom, read } = fixture(t, `<span>${NAME}</span><contact-shell hidden></contact-shell><section class="recommend"><contact-shell></contact-shell></section>`);
  for (const host of dom.window.document.querySelectorAll('contact-shell')) host.attachShadow({ mode: 'open' }).innerHTML = '<button>在线沟通</button>';
  const result = read();
  assert.equal(result.available, false);
  assert.equal(result.diagnostics.hiddenContactCount, 1);
  assert.equal(result.diagnostics.recommendedContactCount, 1);
  assert.equal(result.diagnostics.openShadowRootCount, 2);
});

test('an observed link and a second distinct unlinked supplier control are still ambiguous', t => {
  const { read } = fixture(t, `<span>${NAME}</span><a href="${CHAT}">在线沟通</a><button>在线沟通</button>`);
  assert.equal(read().diagnostics.code, 'CONTACT_AMBIGUOUS');
});

test('a wide contact container cannot reuse recommended or hidden descendant links or fall back to clicking it', t => {
  for (const nested of [`<section data-member-id="other"><a href="${CHAT}">其他工厂</a></section>`, `<span hidden><a href="${CHAT}">隐藏入口</a></span>`]) {
    const { read } = fixture(t, `<h1>${NAME}</h1><div role="button"><span>在线沟通</span>${nested}</div>`);
    const result = read();
    assert.equal(result.available, false);
    assert.equal(result.href, '');
    assert.equal(result.point, null);
    assert.equal(result.diagnostics.code, 'CONTACT_AMBIGUOUS');
  }
});

test('a legitimate shadow label hit belongs to its outer button through the composed parent chain', t => {
  const { dom, read } = fixture(t, `<h1>${NAME}</h1><button id="outer"><contact-label></contact-label></button>`);
  const host = dom.window.document.querySelector('contact-label');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<span>在线沟通</span>';
  dom.window.document.elementFromPoint = () => host;
  root.elementFromPoint = () => root.querySelector('span');
  const result = read();
  assert.equal(result.available, true);
  assert.equal(dom.window.document.querySelector(result.targetSelector), dom.window.document.querySelector('#outer'));
});

test('a current-factory name split by inline markup remains complete without absorbing excluded names', t => {
  const split = fixture(t, '<main><h1>杭州<strong>泽生</strong>文具有限公司</h1><button>在线沟通</button></main><button>搜全部工厂</button>');
  const result = split.read();
  assert.equal(result.verified, true);
  assert.equal(result.available, true);
  assert.deepEqual(result.diagnostics.observedNames, [NAME]);
  const excluded = fixture(t, `<main><div class="recommend">${NAME}</div></main><button>在线沟通</button>`);
  assert.equal(excluded.read().verified, false);
});
