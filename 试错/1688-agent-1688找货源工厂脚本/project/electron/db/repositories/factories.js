const { getDb } = require('../index');
const {
  normalizeShopUrl,
  normalizePhone,
  normalizeCompanyName,
  mergeKeywords,
  pickBetterValue,
} = require('../factory-utils');

function linkFactoryToTask(db, factoryId, taskId) {
  db.prepare(`
    INSERT OR IGNORE INTO factory_task_links (factory_id, task_id)
    VALUES (?, ?)
  `).run(factoryId, taskId);
}

function findExistingFactory(db, data) {
  const shopUrlKey = normalizeShopUrl(data.shop_url);
  if (shopUrlKey) {
    const byKey = db.prepare(`
      SELECT * FROM factories
      WHERE shop_url_key = ? OR shop_url = ? OR shop_url = ?
      LIMIT 1
    `).get(shopUrlKey, shopUrlKey, data.shop_url);
    if (byKey) return byKey;
  }

  const phoneKey = normalizePhone(data.phone);
  if (phoneKey) {
    const candidates = db.prepare(`
      SELECT * FROM factories
      WHERE phone IS NOT NULL AND phone != ''
    `).all();
    const matched = candidates.find((row) => normalizePhone(row.phone) === phoneKey);
    if (matched) return matched;
  }

  const nameKey = normalizeCompanyName(data.company_name);
  if (nameKey) {
    const byName = db.prepare(`
      SELECT * FROM factories
      WHERE TRIM(company_name) = ?
      LIMIT 1
    `).get(nameKey);
    if (byName) return byName;
  }

  return null;
}

function upsertFactory(data) {
  const db = getDb();
  const shopUrlKey = normalizeShopUrl(data.shop_url);
  const normalizedShopUrl = shopUrlKey || (data.shop_url || '').trim();
  const existing = findExistingFactory(db, data);

  if (existing) {
    const mergedKeyword = mergeKeywords(existing.keyword, data.keyword);
    db.prepare(`
      UPDATE factories SET
        company_name = ?,
        phone = ?,
        address = ?,
        shop_name = ?,
        shop_url = ?,
        shop_url_key = ?,
        keyword = ?,
        province = ?,
        city = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(
      pickBetterValue(existing.company_name, data.company_name),
      pickBetterValue(existing.phone, data.phone),
      pickBetterValue(existing.address, data.address),
      pickBetterValue(existing.shop_name, data.shop_name),
      pickBetterValue(existing.shop_url, normalizedShopUrl),
      pickBetterValue(existing.shop_url_key, shopUrlKey),
      mergedKeyword,
      pickBetterValue(existing.province, data.province),
      pickBetterValue(existing.city, data.city),
      existing.id
    );
    linkFactoryToTask(db, existing.id, data.task_id);
    return existing.id;
  }

  const result = db.prepare(`
    INSERT INTO factories (
      task_id, company_name, phone, address, shop_name, shop_url, shop_url_key,
      keyword, province, city, tags
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.task_id,
    data.company_name,
    data.phone,
    data.address,
    data.shop_name || '',
    normalizedShopUrl,
    shopUrlKey || null,
    data.keyword || '',
    data.province || '',
    data.city || '',
    data.tags || '["超级工厂"]'
  );

  const factoryId = result.lastInsertRowid;
  linkFactoryToTask(db, factoryId, data.task_id);
  return factoryId;
}

function listFactories({ task_id, search, page = 1, pageSize = 50 } = {}) {
  const db = getDb();
  let where = 'WHERE 1=1';
  const params = [];

  if (task_id) {
    where += ' AND EXISTS (SELECT 1 FROM factory_task_links l WHERE l.factory_id = f.id AND l.task_id = ?)';
    params.push(task_id);
  }
  if (search) {
    where += ' AND (f.company_name LIKE ? OR f.phone LIKE ? OR f.address LIKE ? OR f.shop_name LIKE ? OR f.keyword LIKE ?)';
    const like = `%${search}%`;
    params.push(like, like, like, like, like);
  }

  const countRow = db.prepare(
    `SELECT COUNT(*) as total FROM factories f ${where}`
  ).get(...params);

  const offset = (page - 1) * pageSize;
  const rows = db.prepare(
    `SELECT f.* FROM factories f ${where} ORDER BY f.updated_at DESC, f.created_at DESC LIMIT ? OFFSET ?`
  ).all(...params, pageSize, offset);

  return { total: countRow.total, data: rows, page, pageSize };
}

function updateFactory(id, fields) {
  const allowed = ['tags', 'note'];
  const updates = [];
  const values = [];
  for (const [key, val] of Object.entries(fields)) {
    if (allowed.includes(key)) {
      updates.push(`${key} = ?`);
      values.push(val);
    }
  }
  if (updates.length === 0) return;
  values.push(id);
  getDb().prepare(`UPDATE factories SET ${updates.join(', ')} WHERE id = ?`).run(...values);
}

function getFactoriesByTask(taskId) {
  return getDb().prepare(`
    SELECT f.*
    FROM factories f
    INNER JOIN factory_task_links l ON l.factory_id = f.id
    WHERE l.task_id = ?
    ORDER BY l.created_at ASC, f.created_at ASC
  `).all(taskId);
}

function getAllForExport({ task_id, search } = {}) {
  const result = listFactories({ task_id, search, page: 1, pageSize: 100000 });
  return result.data;
}

module.exports = {
  upsertFactory,
  listFactories,
  updateFactory,
  getFactoriesByTask,
  getAllForExport,
  normalizeShopUrl,
};
