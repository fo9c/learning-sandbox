'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { readFactoryContact } = require('../src/contact-dom.cjs');

// Synthetic markup only. These cases expose selector gaps; they do not assert
// that the live site currently uses any particular one of these structures.
const NAME = '杭州泽生文具有限公司';
const OTHER_NAME = '宁波示例用品有限公司';
const ID = 'b2b-discovery-regression-fixture';
const FACTORY = `https://sale.1688.com/factory/card.html?memberId=${ID}`;
const CHAT = 'https://air.1688.com/app/ocms-fusion-components-1688/def_cbu_web_im/index.html?touid=cnalichnlocalfixture&siteid=cnalichn';

function fixture(t, body) {
  const dom = new JSDOM(`<!doctype html><title>${NAME}-企业介绍-1688</title><main><h1>${NAME}</h1></main>${body}`, {
    url: FACTORY,
    runScripts: 'outside-only',
    pretendToBeVisual: true
  });
  dom.window.HTMLElement.prototype.getBoundingClientRect = () => ({ x: 30, y: 40, left: 30, top: 40, width: 160, height: 35 });
  dom.window.document.elementFromPoint = () => null;
  for (const action of ['click', 'focus', 'scrollIntoView']) {
    dom.window.HTMLElement.prototype[action] = () => { throw new Error(`read-only discovery must not ${action}`); };
  }
  t.after(() => dom.window.close());
  const read = () => JSON.parse(JSON.stringify(dom.window.eval(`(${readFactoryContact.toString()})(${JSON.stringify({ merchantName: NAME, memberId: ID })})`)));
  return { dom, read };
}

test('exact contact labels in ordinary or custom child elements remain discoverable beside an icon label', t => {
  for (const tag of ['p', 'label', 'strong', 'contact-label']) {
    const { dom, read } = fixture(t, `<aside><button id="own-contact"><i>旺旺</i><${tag}>在线沟通</${tag}></button></aside>`);
    const before = dom.window.document.documentElement.outerHTML;
    const result = read();
    assert.equal(result.verified, true, tag);
    assert.equal(result.available, true, `${tag}: ${result.diagnostics.code}`);
    assert.equal(result.diagnostics.contactCount, 1, tag);
    assert.equal(result.href, '', 'a button alone must not manufacture a recipient URL');
    assert.equal(dom.window.document.querySelector(result.targetSelector), dom.window.document.querySelector('#own-contact'), tag);
    assert.equal(dom.window.document.documentElement.outerHTML, before);
  }
});

test('an image alternative label can identify an observed official contact link', t => {
  const { dom, read } = fixture(t, `<aside><a id="own-contact" href="${CHAT}"><img alt="在线沟通"></a></aside>`);
  const result = read();
  assert.equal(result.verified, true);
  assert.equal(result.available, true, result.diagnostics.code);
  assert.equal(result.href, CHAT);
  assert.equal(result.diagnostics.contactCount, 1);
  assert.equal(dom.window.document.querySelector(result.targetSelector), dom.window.document.querySelector('#own-contact'));
});

test('a recommendation heading prefixed with 为你 cannot contribute factory identity diagnostics', t => {
  const { read } = fixture(t, `<button>在线沟通</button><section><h2>为你推荐相似工厂</h2><div>${OTHER_NAME}</div></section>`);
  const result = read();
  assert.equal(result.verified, true);
  assert.equal(result.available, true);
  assert.ok(result.diagnostics.observedNames.includes(NAME));
  assert.ok(result.diagnostics.observedNames.every(name => !name.includes('为你推荐') && !name.includes(OTHER_NAME)), JSON.stringify(result.diagnostics.observedNames));
});

test('a recommendation-only contact cannot replace a missing current-factory contact', t => {
  const { read } = fixture(t, `<section><h2>为你推荐相似工厂</h2><div>${OTHER_NAME}</div><a href="${CHAT}">在线沟通</a></section>`);
  const result = read();
  assert.equal(result.verified, true);
  assert.equal(result.available, false);
  assert.equal(result.href, '');
  assert.equal(result.diagnostics.contactCount, 0);
  assert.equal(result.diagnostics.code, 'CONTACT_ONLY_RECOMMENDED');
  assert.equal(result.diagnostics.recommendedContactCount, 1);
});
