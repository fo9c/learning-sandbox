'use strict';

// This is a Chromium/CDP regression against local HTML only. Business URLs
// below are fixture metadata: they are never passed to loadURL or a network API.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { FactoryAdapter } = require('../src/adapter.cjs');
const { buildScript } = require('../src/dom-scripts.cjs');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inquiry-contact-local-'));
app.setPath('userData', path.join(tempDir, 'user-data'));
const artifacts = path.resolve(__dirname, '../artifacts');
fs.mkdirSync(artifacts, { recursive: true });
let blockedRemoteRequests = 0;
const blockRemote = (details, callback) => {
  const cancel = /^https?:/i.test(details.url);
  if (cancel) blockedRemoteRequests++;
  callback({ cancel });
};
app.on('session-created', session => session.webRequest.onBeforeRequest(blockRemote));

const NAME = '本地泽生文具有限公司';
const ID = 'local-contact-fixture';
const FACTORY = `https://sale.1688.com/factory/card.html?memberId=${ID}`;
const CHAT = 'https://air.1688.com/app/ocms-fusion-components-1688/def_cbu_web_im/index.html?touid=local-fixture-only&siteid=cnalichn';
const OTHER_CHAT = CHAT.replace('local-fixture-only', 'local-other-fixture');
const FACTORY_DRAFT = '本地工厂页已有草稿，必须保留';
const CHAT_DRAFT = '本地聊天页已有草稿，必须保留';
const merchant = { merchantName: NAME, memberId: ID, factoryUrl: FACTORY };
const files = new Map([[FACTORY, path.join(tempDir, 'factory.html')], [CHAT, path.join(tempDir, 'chat.html')]]);
const windows = new Map();
const checked = [];
const commandCounts = {};
const scrollInputs = [];
const adapter = new FactoryAdapter({});
const nativeCommand = adapter.command.bind(adapter);
adapter.command = async (page, method, params) => {
  commandCounts[method] = (commandCounts[method] || 0) + 1;
  if (method === 'DOM.scrollIntoViewIfNeeded') scrollInputs.push({ objectId: !!params?.objectId, nodeId: !!params?.nodeId });
  return nativeCommand(page, method, params);
};

function factoryHTML(body, script = '') {
  return `<!doctype html><html lang="zh-CN"><meta charset="UTF-8">
    <title>${NAME}-本地回归夹具</title>
    <style>body{margin:32px;font:18px sans-serif;color:#172025}button{padding:18px 32px;font:inherit}textarea{display:block;width:500px;height:70px;margin:24px 0}h1{font-size:28px}.box{padding:16px;border:1px solid #aaa;margin:16px 0}img{width:140px;height:32px}</style>
    <main><h1>本地<strong>泽生</strong>文具有限公司</h1>
    <p>纯本地 HTML；没有访问 1688，没有消息发送。</p>
    <textarea id="factory-draft">${FACTORY_DRAFT}</textarea>${body}</main>
    <script>window.localContactClicks=0;window.localSendClicks=0;${script}</script></html>`;
}

// Explicit test boundary: production business navigation is replaced by this
// map. The returned WebContents retains its genuine file: URL at all times.
async function managedPage(slot, businessUrl) {
  assert.ok(files.has(businessUrl), 'Only predefined local fixture mappings may load');
  let window = windows.get(slot);
  if (!window) {
    window = new BrowserWindow({ width: 1000, height: 760, show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false } });
    window.webContents.session.webRequest.onBeforeRequest(blockRemote);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    windows.set(slot, window);
  }
  await window.loadFile(files.get(businessUrl));
  assert.ok(window.webContents.getURL().startsWith('file:'));
  return window.webContents;
}

async function evaluate(page, expression) {
  const response = await adapter.command(page, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  assert.equal(response.exceptionDetails, undefined, response.exceptionDetails?.text);
  return response.result?.value;
}

// Explicit test boundary: only this function evaluation receives a lexical
// location object. window.location, WebContents.getURL and navigation stay file:.
async function readFixture(page, operation, businessUrl) {
  const actualUrl = page.getURL();
  assert.ok(actualUrl.startsWith('file:'));
  const result = await evaluate(page, `((location) => (${buildScript(operation, merchant)}))(${JSON.stringify({ href: businessUrl })})`);
  assert.equal(page.getURL(), actualUrl);
  assert.equal(await evaluate(page, 'window.location.protocol'), 'file:');
  return result;
}

async function state(page) {
  return evaluate(page, `(() => {
    const hosts = [...document.querySelectorAll('*')].filter(el => el.shadowRoot);
    return { html: document.documentElement.outerHTML, shadow: hosts.map(el => el.shadowRoot.innerHTML),
      drafts: [...document.querySelectorAll('textarea,[contenteditable="true"]')].map(el => 'value' in el ? el.value : el.textContent),
      active: document.activeElement?.id || document.activeElement?.tagName,
      scrollX, scrollY, contactClicks: window.localContactClicks, sendClicks: window.localSendClicks };
  })()`);
}

async function loadFactory(body, script) {
  fs.writeFileSync(files.get(FACTORY), factoryHTML(body, script));
  return managedPage('factory', FACTORY);
}

async function pureContactRead(page) {
  const before = await state(page);
  const result = await readFixture(page, 'contact', FACTORY);
  assert.deepEqual(await state(page), before, 'Contact discovery must not mutate HTML, drafts, focus, scroll or click counts');
  return result;
}

async function run() {
  // A real offscreen shadow button: no mocked geometry or hit-testing.
  const factory = await loadFactory('<div id="contact-host" style="display:block;margin-top:1600px"></div>', `
    const host=document.querySelector('#contact-host');
    const root=host.attachShadow({mode:'open'});
    root.innerHTML='<style>button{padding:24px 40px;font:20px sans-serif}</style><button><i>💬</i><span>在线沟通</span></button>';
    root.querySelector('button').addEventListener('click',()=>window.localContactClicks++);
  `);
  const offscreen = await pureContactRead(factory);
  assert.equal(offscreen.verified, true);
  assert.equal(offscreen.available, false);
  assert.equal(offscreen.diagnostics.code, 'CONTACT_OUTSIDE_VIEW');
  assert.equal(offscreen.point, null);
  assert.equal(offscreen.targetSelector, '');
  assert.equal(offscreen.targetSelectorPath.length, 2);
  assert.equal(offscreen.diagnostics.openShadowRootCount, 1);
  checked.push('real Chromium geometry identifies an offscreen open-shadow contact; reader changes no DOM, draft, focus or scroll');

  // Exercise the production openChat preparation loop, including its objectId
  // branch. The only navigation/read mocks are the explicit local-file mapping
  // and lexical contact URL above. Stop with a sentinel after its real CDP click
  // so no fake remote URL or remote popup discovery is needed.
  const nativeDom = adapter.dom.bind(adapter);
  const nativeClick = adapter.click.bind(adapter);
  const nativeManagedPage = adapter.managedPage.bind(adapter);
  const clickDone = new Error('TEST_CLICK_DONE');
  const contactReads = [];
  adapter.browser = { pages: () => [...windows.values()].map(window => window.webContents), focusPage: () => {} };
  adapter.managedPage = (slot, url) => managedPage(slot === 'factoryPage' ? 'factory' : 'chat', url);
  adapter.dom = async (page, operation, args) => {
    if (operation !== 'contact') return nativeDom(page, operation, args);
    const result = await pureContactRead(page);
    contactReads.push({ code: result.diagnostics.code, point: result.point });
    return result;
  };
  adapter.click = async (page, point) => {
    await nativeClick(page, point);
    assert.equal((await state(page)).contactClicks, 1);
    throw clickDone;
  };
  try { await assert.rejects(adapter.openChat(merchant), error => error === clickDone); }
  finally { adapter.dom = nativeDom; adapter.click = nativeClick; adapter.managedPage = nativeManagedPage; }
  assert.deepEqual(scrollInputs, [{ objectId: true, nodeId: false }], 'Production openChat must use the real shadow objectId scroll branch once');
  assert.ok(commandCounts['Runtime.releaseObject'] >= 1, 'Production openChat releases the shadow object ID');
  assert.equal(contactReads[0].code, 'CONTACT_OUTSIDE_VIEW');
  assert.equal(contactReads.at(-1).code, 'READY');
  assert.ok(contactReads.length >= 2, 'Production openChat must re-read geometry after scrolling');
  const prepared = await pureContactRead(factory);
  assert.equal(prepared.diagnostics.code, 'READY');
  assert.equal(prepared.available, true);
  assert.ok(prepared.point && prepared.point.y >= 0 && prepared.point.y <= 760);
  assert.ok((await state(factory)).scrollY > 0);
  assert.equal((await state(factory)).drafts[0], FACTORY_DRAFT);
  checked.push('production openChat resolves the shadow objectId, calls real DOM.scrollIntoViewIfNeeded, releases the object and re-reads geometry');

  const afterClick = await state(factory);
  assert.equal(afterClick.contactClicks, 1, 'Exactly one real CDP click reaches the local shadow contact button');
  assert.equal(afterClick.sendClicks, 0);
  assert.deepEqual(afterClick.drafts, [FACTORY_DRAFT]);
  fs.writeFileSync(path.join(artifacts, 'contact-shadow-local-test.png'), (await factory.capturePage()).toPNG());
  checked.push('production openChat dispatches one real CDP mouse click, then a test sentinel stops before remote popup discovery; factory draft preserved');

  // The local contact button only counted a click. This explicit mapping opens
  // a second local file; it does not simulate a successful remote popup.
  fs.writeFileSync(files.get(CHAT), `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><title>本地聊天夹具</title>
    <style>body{margin:32px;font:18px sans-serif}textarea{width:560px;height:130px}</style>
    <h1>本地聊天读取回归</h1><section><p>您正在沟通的商家</p><h2>${NAME}</h2></section>
    <textarea id="chat-draft" placeholder="请输入消息">${CHAT_DRAFT}</textarea>
    <div contenteditable="true" id="second-draft">另一份本地草稿</div>
    <button id="send">发送</button><script>window.localSendClicks=0;window.localContactClicks=0;document.querySelector('#send').addEventListener('click',()=>window.localSendClicks++);</script></html>`);
  const chat = await managedPage('chat', CHAT);
  const chatBefore = await state(chat);
  const context = await readFixture(chat, 'chatContext', CHAT);
  assert.equal(context.verified, true);
  assert.equal(context.merchantName, NAME);
  assert.equal(context.recipient, 'local-fixture-only');
  assert.equal(context.chatUrl, CHAT);
  assert.deepEqual(await state(chat), chatBefore, 'Chat identity reading must preserve both drafts and all DOM state');
  assert.equal((await state(factory)).contactClicks, 1);
  assert.equal((await state(factory)).drafts[0], FACTORY_DRAFT);
  fs.writeFileSync(path.join(artifacts, 'contact-chat-local-test.png'), (await chat.capturePage()).toPNG());
  checked.push('mapped local chat identity is read without touching either existing draft or the send button');

  let page = await loadFactory('<button><span id="inline-host"></span></button>', `document.querySelector('#inline-host').attachShadow({mode:'open'}).innerHTML='<span>在线沟通</span>';`);
  let result = await pureContactRead(page);
  assert.equal(result.available, true);
  assert.equal(result.diagnostics.code, 'READY');
  assert.ok(result.point, 'Composed shadow hit belongs to its outer button');
  checked.push('an outer button with a shadow label passes real composed hit-testing');

  page = await loadFactory('<button><img alt="在线沟通" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22140%22 height=%2232%22%3E%3Crect width=%22140%22 height=%2232%22 fill=%22%23fa6b38%22/%3E%3C/svg%3E"></button>');
  result = await pureContactRead(page);
  assert.equal(result.available, true);
  assert.equal(result.diagnostics.visibleActionLabels['在线沟通'], 1);
  checked.push('image alt contact label is detected with real visible geometry');

  page = await loadFactory(`<div class="box"><button><i>💬</i><span> 在线沟通 </span></button></div><p>为你推荐相似工厂</p><div><a href="${OTHER_CHAT}">在线沟通</a></div>`);
  result = await pureContactRead(page);
  assert.equal(result.available, true);
  assert.equal(result.href, '');
  assert.equal(result.diagnostics.contactCount, 1);
  assert.equal(result.diagnostics.recommendedContactCount, 1);
  checked.push('ordinary text with an icon is detected and a plain sibling recommendation heading excludes the other merchant link');

  page = await loadFactory(`<div role="button" aria-label="在线沟通" class="box">在线沟通<div hidden><a href="${OTHER_CHAT}">其他入口</a></div></div>`);
  result = await pureContactRead(page);
  assert.equal(result.diagnostics.code, 'CONTACT_AMBIGUOUS');
  assert.equal(result.available, false);
  assert.equal(result.href, '');
  assert.equal(result.point, null);
  checked.push('a broad contact control cannot reuse a hidden descendant merchant href or fall back to clicking it');

  assert.equal(blockedRemoteRequests, 0, 'Every session blocks HTTP(S), and this regression must attempt none');
  assert.equal(commandCounts['DOM.scrollIntoViewIfNeeded'], 1);
  assert.equal(commandCounts['Input.dispatchMouseEvent'], 3, 'One mouse move/press/release sequence only');
  assert.equal(commandCounts['Input.insertText'] || 0, 0);
  assert.equal(commandCounts['DOM.focus'] || 0, 0);
  assert.equal((await state(chat)).sendClicks, 0);
  assert.deepEqual((await state(chat)).drafts, [CHAT_DRAFT, '另一份本地草稿']);
  checked.push('isolated temporary userData, all HTTP(S) blocked, zero remote attempts, zero text insertions and zero send clicks');

  return {
    result: 'passed', timestamp: new Date().toISOString(),
    environment: 'Bundled Electron/Chromium with genuine CDP and local loadFile HTML fixtures only.',
    boundaries: [
      'Factory and chat business URLs are predefined local fixture metadata, never actual navigations.',
      'managedPage is a test-only business-URL-to-local-file map; WebContents.getURL and window.location remain file:.',
      'Only DOM-reader evaluations receive a lexical fixture location.href; real Chromium geometry, hit-testing, scrolling and CDP mouse input are used.',
      'Production openChat runs through its real shadow scroll loop and CDP contact click. A test sentinel then stops before remote popup discovery.',
      'The local button only increments a counter. A separate explicit local mapping loads chat; production remote popup discovery is not validated here.',
      'No real 1688 access, account login, online merchant-link correctness or message delivery was tested.',
    ],
    checked, blockedRemoteRequests, commandCounts, scrollInputs, contactReads,
    contactClicks: 1, sendClicks: 0,
    screenshots: ['contact-shadow-local-test.png', 'contact-chat-local-test.png'],
  };
}

app.whenReady().then(async () => {
  let exitCode = 0;
  try {
    const report = await run();
    fs.writeFileSync(path.join(artifacts, 'contact-regression.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } catch (error) {
    exitCode = 1;
    console.error(error);
  } finally {
    for (const window of windows.values()) if (!window.isDestroyed()) window.destroy();
    app.once('quit', () => { try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* Temporary files are isolated even if Chromium is still releasing them. */ } });
    app.exit(exitCode);
  }
});
