const { app, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

/** 1688 专用浏览器分区（与主窗口、系统浏览器隔离） */
const PROGRAM_PARTITION = 'persist:1688-agent-program';

function getProgramSessionDir() {
  const dir = path.join(app.getPath('userData'), 'program-session');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getProgramSessionFilePath() {
  return path.join(getProgramSessionDir(), 'session.json');
}

function getProgramElectronSession() {
  return session.fromPartition(PROGRAM_PARTITION);
}

function get1688CookiesFromSession() {
  return getProgramElectronSession().cookies.get({ url: 'https://www.1688.com' });
}

/**
 * 1688 真实登录需同时具备 cookie2 + sgcookie（单独 _tb_token_ 不算登录）
 */
function hasLoginToken(cookies) {
  const relevant = cookies.filter(
    (c) => c.value && (c.domain?.includes('1688.com') || c.domain?.includes('taobao.com'))
  );
  const cookie2 = relevant.find((c) => c.name === 'cookie2');
  const sgcookie = relevant.find((c) => c.name === 'sgcookie');
  return Boolean(
    cookie2 && cookie2.value.length > 20 &&
    sgcookie && sgcookie.value.length > 5
  );
}

function saveProgramSession(cookies, source = 'manual_login') {
  const siteCookies = cookies.filter(
    (c) => c.domain?.includes('1688.com') || c.domain?.includes('taobao.com')
  );
  const data = {
    savedAt: new Date().toISOString(),
    source,
    cookieString: siteCookies.map((c) => `${c.name}=${c.value}`).join('; '),
    cookies: siteCookies.map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      secure: c.secure,
      httpOnly: c.httpOnly,
      expirationDate: c.expirationDate,
      sameSite: c.sameSite,
    })),
  };
  fs.writeFileSync(getProgramSessionFilePath(), JSON.stringify(data, null, 2), 'utf-8');
  return data.cookieString;
}

function loadProgramSession() {
  const filePath = getProgramSessionFilePath();
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return null;
  }
}

function hasProgramSession() {
  const data = loadProgramSession();
  return Boolean(data?.cookies?.length && hasLoginToken(data.cookies));
}

async function clearElectronProgramSession() {
  const ses = getProgramElectronSession();
  const cookies = await ses.cookies.get({});
  await Promise.all(
    cookies.map((cookie) => {
      const base = cookie.secure ? 'https://' : 'http://';
      const host = (cookie.domain || '').replace(/^\./, '');
      const url = `${base}${host}${cookie.path || '/'}`;
      return ses.cookies.remove(url, cookie.name).catch(() => undefined);
    })
  );
  await ses.clearStorageData({
    storages: ['cookies', 'localstorage', 'indexdb', 'cachestorage', 'serviceworkers'],
  });
  await ses.clearCache();
}

function clearProgramSessionFile() {
  const filePath = getProgramSessionFilePath();
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
}

async function clearProgramBrowserCookies() {
  clearProgramSessionFile();
  await clearElectronProgramSession();
}

async function ensureProgramCookiesInPartition() {
  const ses = getProgramElectronSession();
  const existing = await ses.cookies.get({ url: 'https://www.1688.com' });
  if (hasLoginToken(existing)) return true;

  const data = loadProgramSession();
  if (!data?.cookies?.length) return false;

  for (const c of data.cookies) {
    await ses.cookies.set({
      url: 'https://www.1688.com',
      name: c.name,
      value: c.value,
      domain: c.domain || '.1688.com',
      path: c.path || '/',
      secure: c.secure,
      httpOnly: c.httpOnly,
      expirationDate: c.expirationDate,
      sameSite: c.sameSite,
    }).catch(() => undefined);
  }
  const after = await ses.cookies.get({ url: 'https://www.1688.com' });
  return hasLoginToken(after);
}

async function checkLoginStatus() {
  const cookies = await get1688CookiesFromSession();
  if (hasLoginToken(cookies)) return true;
  return ensureProgramCookiesInPartition();
}

module.exports = {
  PROGRAM_PARTITION,
  getProgramElectronSession,
  get1688CookiesFromSession,
  hasLoginToken,
  saveProgramSession,
  loadProgramSession,
  hasProgramSession,
  clearProgramBrowserCookies,
  clearProgramSession: clearProgramBrowserCookies,
  ensureProgramCookiesInPartition,
  checkLoginStatus,
  getProgramSessionFilePath,
};
