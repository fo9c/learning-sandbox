const CHINA_TZ = 'Asia/Shanghai';

function parseDbDateTime(value) {
  if (!value) return null;
  const text = String(value).trim();
  if (!text) return null;

  if (text.includes('T')) {
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const date = new Date(`${text.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatChinaDateTime(value) {
  const date = parseDbDateTime(value);
  if (!date) return value || '';

  return date.toLocaleString('zh-CN', {
    timeZone: CHINA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

module.exports = { formatChinaDateTime };
