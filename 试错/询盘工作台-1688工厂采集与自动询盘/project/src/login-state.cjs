const LOGIN_HOME = 'https://www.1688.com/';

function isAllowedUrl(raw) {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password && ['1688.com', 'taobao.com', 'tmall.com', 'alibaba.com', 'alipay.com'].some(host => u.hostname === host || u.hostname.endsWith(`.${host}`));
  } catch { return false; }
}
function isAuthUrl(raw) {
  try { const u = new URL(raw); return isAllowedUrl(raw) && (/^(login|passport|auth)\./.test(u.hostname) || /\/(?:member\/signin|login|newlogin|oauth|authorize)(?:[/.]|$)/i.test(u.pathname)); } catch { return false; }
}
function is1688Page(raw) {
  try { const u = new URL(raw); return u.protocol === 'https:' && !u.username && !u.password && (u.hostname === '1688.com' || u.hostname.endsWith('.1688.com')) && !isAuthUrl(raw); } catch { return false; }
}
function isLoginErrorUrl(raw) {
  try { const u = new URL(raw); return u.protocol === 'https:' && !u.username && !u.password && u.hostname === 'error.taobao.com' && u.pathname === '/tbpc/error.html'; } catch { return false; }
}
const LOGIN_ERROR_DETAIL = '本次登录跳转到了淘宝错误页。淘宝昵称不能确认 1688 登录；请返回 1688 检测，或点击“官网登录”重试。';

module.exports = { LOGIN_HOME, LOGIN_ERROR_DETAIL, isAllowedUrl, isAuthUrl, is1688Page, isLoginErrorUrl };
