function normalizeShopUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  try {
    const u = new URL(trimmed);
    u.search = '';
    u.hash = '';
    const path = u.pathname.replace(/\/+$/, '') || '';
    return `${u.protocol}//${u.host.toLowerCase()}${path}`;
  } catch {
    return trimmed.split('?')[0].split('#')[0].replace(/\/+$/, '');
  }
}

function normalizePhone(phone) {
  if (!phone || typeof phone !== 'string') return '';
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 11 ? digits : '';
}

function normalizeCompanyName(name) {
  if (!name || typeof name !== 'string') return '';
  return name.trim().replace(/\s+/g, '');
}

function mergeKeywords(existing, incoming) {
  const set = new Set();
  for (const raw of [existing, incoming]) {
    if (!raw) continue;
    for (const part of String(raw).split(/[,，]/)) {
      const keyword = part.trim();
      if (keyword) set.add(keyword);
    }
  }
  return [...set].join(', ');
}

function pickBetterValue(existing, incoming) {
  const current = existing == null ? '' : String(existing).trim();
  const next = incoming == null ? '' : String(incoming).trim();
  return current || next;
}

function scoreFactoryRow(row) {
  let score = 0;
  if (row.phone) score += 4;
  if (row.company_name) score += 3;
  if (row.address) score += 2;
  if (row.shop_url) score += 2;
  if (row.shop_name) score += 1;
  return score;
}

function chooseKeeperRow(rows) {
  return rows.reduce((best, row) => {
    const bestScore = scoreFactoryRow(best);
    const rowScore = scoreFactoryRow(row);
    if (rowScore > bestScore) return row;
    if (rowScore < bestScore) return best;
    return row.id < best.id ? row : best;
  });
}

module.exports = {
  normalizeShopUrl,
  normalizePhone,
  normalizeCompanyName,
  mergeKeywords,
  pickBetterValue,
  chooseKeeperRow,
};
