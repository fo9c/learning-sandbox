const { app } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { EmbeddedBrowser } = require('../src/browser.cjs');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'inquiry-background-')));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn) { const end = Date.now() + 10000; while (Date.now() < end) { if (await fn()) return; await pause(60); } throw new Error('Background fixture timed out'); }
let browser; let server;
app.whenReady().then(async () => {
  try {
    server = http.createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'background_fixture=local-only; SameSite=Lax; Path=/' });
      response.end('<!doctype html><title>仅本地后台回归</title><textarea>保留的本地草稿</textarea><script>window.tick=0;setInterval(()=>window.tick++,30)</script>');
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    browser = new EmbeddedBrowser({ urlAllowed: url => url.startsWith(origin + '/') });
    browser.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^https?:/.test(details.url) && !details.url.startsWith(origin + '/') }));
    const page = await browser.navigateNew(origin + '/parent');
    const item = browser.windows.find(value => value.view.webContents === page);
    assert.equal(item.window.isVisible(), false);
    assert.equal(page.getBackgroundThrottling(), false);
    browser.focusPage(page);
    assert.equal(item.window.isVisible(), false);
    await until(async () => (await page.executeJavaScript('window.tick')) >= 2);
    await page.executeJavaScript(`window.child=window.open('about:blank','backgroundChild');window.child.location=${JSON.stringify(origin + '/child')}`);
    await until(() => browser.pages().some(value => value.getURL() === origin + '/child'));
    const child = browser.pages().find(value => value !== page);
    const childItem = browser.windows.find(value => value.view.webContents === child);
    assert.equal(childItem.window.isVisible(), false);
    assert.equal(child.getBackgroundThrottling(), false);
    assert.equal(await child.executeJavaScript('!!window.opener'), true);
    assert.equal(child.session, page.session);
    browser.focusPage(page, { force: true });
    assert.equal(item.window.isVisible(), true);
    browser.hideAll();
    assert.equal(browser.snapshot().visible, false);
    assert.equal(browser.pages().length, 2);
    assert.equal(page.isDestroyed(), false);
    assert.equal(await page.executeJavaScript('document.querySelector("textarea").value'), '保留的本地草稿');
    assert.equal(await page.executeJavaScript('document.cookie.includes("background_fixture=local-only")'), true);
    browser.showForAttention(page);
    assert.equal(item.window.isVisible(), true);
    browser.hideAll();
    browser.showForAttention(page);
    assert.equal(item.window.isVisible(), false);
    browser.setBackgroundMode(true);
    browser.showForAttention(page);
    assert.equal(item.window.isVisible(), true);
    await page.executeJavaScript('window.child.close()');
    await until(() => browser.pages().length === 1);
    browser.hideAll();
    await browser.show();
    assert.equal(item.window.isVisible(), true);
    const report = { passed: true, environment: 'local HTTP fixtures only; no 1688 network, real login, or real messaging', checks: ['automatic page stays hidden', 'hidden page timers execute', 'backgroundThrottling disabled for pages and native popups', 'native popup hidden with opener preserved', 'manual show brings page forward', 'hide retains session, DOM, draft and page references', 'attention notification is idempotent until resumed', 'native window.close still works'] };
    fs.writeFileSync(path.join(__dirname, '../artifacts/background-regression.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    browser.close(); server.close(); app.exit(0);
  } catch (error) { console.error(error); browser?.close(); server?.close(); app.exit(1); }
});
