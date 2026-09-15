const { app } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { EmbeddedBrowser, isAllowedUrl } = require('../src/browser.cjs');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'inquiry-native-login-')));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn) { const end = Date.now() + 10000; while (Date.now() < end) { if (await fn()) return; await pause(60); } throw new Error('Login fixture timed out'); }
const requests = [];
let origin; let browser; let server;
app.whenReady().then(async () => {
  try {
    server = http.createServer((request, response) => {
      let body = ''; request.on('data', chunk => { body += chunk; });
      request.on('end', () => {
        requests.push({ path: request.url, method: request.method, body, referer: request.headers.referer || '', cookie: request.headers.cookie || '' });
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        if (request.url === '/parent') {
          response.setHeader('Set-Cookie', 'fixture_session=shared; SameSite=Lax; Path=/');
          response.end(`<!doctype html><title>本地父窗口</title><h1>登录回传测试，仅本地</h1><form action="/callback" method="POST" target="_blank" rel="opener"><input name="fixture_token" value="test-only"><button>打开模拟登录</button></form><script>window.received=[];window.addEventListener('message',e=>{if(e.origin===location.origin)window.received.push(e.data)});</script>`);
        } else if (request.url === '/callback') {
          response.end(`<!doctype html><title>本地回调</title><script>if(window.opener)window.opener.postMessage({kind:'login-fixture',opener:!!window.opener,cookie:document.cookie},location.origin);setTimeout(()=>window.close(),200);</script>`);
        } else response.end('<title>本地空白窗口跳转</title><h1>本地测试</h1>');
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    // Dependency injection permits only this local fixture for this test instance.
    // Production instances continue to use the strict official HTTPS allowlist.
    browser = new EmbeddedBrowser({ urlAllowed: url => url.startsWith(origin + '/') });
    browser.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^https?:/.test(details.url) && !details.url.startsWith(origin + '/') }));
    const parent = await browser.navigateNew(origin + '/parent');
    const isolatedPreferences = parent.getLastWebPreferences();
    assert.equal(isolatedPreferences.sandbox, true); assert.equal(isolatedPreferences.nodeIntegration, false);
    await parent.executeJavaScript('document.querySelector("form").requestSubmit()');
    await until(async () => (await parent.executeJavaScript('window.received.length')) === 1);
    const received = await parent.executeJavaScript('window.received[0]');
    assert.equal(received.opener, true); assert.ok(received.cookie.includes('fixture_session=shared'));
    const post = requests.find(request => request.path === '/callback');
    assert.equal(post.method, 'POST'); assert.equal(post.body, 'fixture_token=test-only');
    assert.equal(post.referer, origin + '/parent'); assert.ok(post.cookie.includes('fixture_session=shared'));
    await until(() => browser.pages().length === 1);
    // about:blank then location assignment must retain the native window proxy.
    await parent.executeJavaScript(`window.fixturePopup=window.open('about:blank','fixtureBlank');window.fixturePopup.location=${JSON.stringify(origin + '/blank')}`);
    await until(() => browser.pages().some(page => page.getURL() === origin + '/blank'));
    const blank = browser.pages().find(page => page !== parent);
    assert.equal(await blank.executeJavaScript('!!window.opener'), true);
    assert.equal(await blank.executeJavaScript('typeof require'), 'undefined');
    assert.equal(await blank.executeJavaScript('typeof window.inquiry'), 'undefined');
    assert.equal(await blank.executeJavaScript('typeof window.browserControls'), 'undefined');
    assert.equal(blank.session, parent.session);
    await parent.executeJavaScript('window.fixturePopup.close()');
    await until(() => browser.pages().length === 1);
    // Default allowlist remains closed to external origins and unsafe protocols.
    for (const url of ['https://1688.com.evil.test/', 'javascript:alert(1)', 'file:///tmp/a', origin + '/parent']) assert.equal(isAllowedUrl(url), false);
    const report = { passed: true, environment: 'local HTTP fixtures only; no 1688 network or real login', checks: ['native opener preserved', 'POST method/body preserved', 'referrer preserved', 'shared session cookies', 'postMessage parent callback', 'window.close lifecycle', 'about:blank native popup', 'sandbox and no preload/Node in remote view', 'default HTTPS domain restrictions unchanged'] };
    fs.writeFileSync(path.join(__dirname, '../artifacts/login-regression.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2)); browser.close(); server.close(); app.exit(0);
  } catch (error) { console.error(error); console.error(JSON.stringify({ requests, pages: browser?.pages().map(page => ({ url: page.getURL(), id: page.id })) })); browser?.close(); server?.close(); app.exit(1); }
});
