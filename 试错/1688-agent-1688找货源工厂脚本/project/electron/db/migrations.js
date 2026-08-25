const {
  normalizeShopUrl,
  normalizePhone,
  normalizeCompanyName,
  mergeKeywords,
  pickBetterValue,
  chooseKeeperRow,
} = require('./factory-utils');

function columnExists(db, table, column) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  return columns.some((col) => col.name === column);
}

function ensureFactorySchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS factory_task_links (
      factory_id INTEGER NOT NULL,
      task_id    INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (factory_id, task_id),
      FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE CASCADE,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_factory_task_links_task_id ON factory_task_links(task_id);
  `);

  if (!columnExists(db, 'factories', 'shop_url_key')) {
    db.exec('ALTER TABLE factories ADD COLUMN shop_url_key TEXT');
  }
}

function ensureUniqueIndexes(db) {
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_factories_shop_url_key
    ON factories(shop_url_key) WHERE shop_url_key IS NOT NULL AND shop_url_key != '';
  `);
}

function runMigrations(db) {
  ensureFactorySchema(db);
  backfillFactoryLinks(db);
  dedupeExistingFactories(db);
  backfillShopUrlKeys(db);
  ensureUniqueIndexes(db);
}

function backfillFactoryLinks(db) {
  db.exec(`
    INSERT OR IGNORE INTO factory_task_links (factory_id, task_id, created_at)
    SELECT id, task_id, created_at FROM factories;
  `);
}

function backfillShopUrlKeys(db) {
  const rows = db.prepare(`
    SELECT id, shop_url, shop_url_key FROM factories
    WHERE shop_url IS NOT NULL AND shop_url != ''
  `).all();

  const update = db.prepare('UPDATE factories SET shop_url_key = ? WHERE id = ?');
  for (const row of rows) {
    const key = normalizeShopUrl(row.shop_url);
    if (key && key !== row.shop_url_key) {
      update.run(key, row.id);
    }
  }
}

function mergeFactoryRows(db, keeper, duplicate) {
  const mergedKeyword = mergeKeywords(keeper.keyword, duplicate.keyword);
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
    pickBetterValue(keeper.company_name, duplicate.company_name),
    pickBetterValue(keeper.phone, duplicate.phone),
    pickBetterValue(keeper.address, duplicate.address),
    pickBetterValue(keeper.shop_name, duplicate.shop_name),
    pickBetterValue(keeper.shop_url, duplicate.shop_url),
    pickBetterValue(keeper.shop_url_key, duplicate.shop_url_key) || normalizeShopUrl(duplicate.shop_url),
    mergedKeyword,
    pickBetterValue(keeper.province, duplicate.province),
    pickBetterValue(keeper.city, duplicate.city),
    keeper.id
  );

  db.prepare(`
    INSERT OR IGNORE INTO factory_task_links (factory_id, task_id, created_at)
    SELECT ?, task_id, created_at FROM factory_task_links WHERE factory_id = ?
  `).run(keeper.id, duplicate.id);

  db.prepare(`
    INSERT OR IGNORE INTO factory_task_links (factory_id, task_id, created_at)
    VALUES (?, ?, ?)
  `).run(keeper.id, duplicate.task_id, duplicate.created_at);

  db.prepare('DELETE FROM factory_task_links WHERE factory_id = ?').run(duplicate.id);
  db.prepare('DELETE FROM factories WHERE id = ?').run(duplicate.id);
}

function dedupeExistingFactories(db) {
  const rows = db.prepare('SELECT * FROM factories ORDER BY id ASC').all();
  const groups = new Map();

  for (const row of rows) {
    const urlKey = normalizeShopUrl(row.shop_url);
    const phoneKey = normalizePhone(row.phone);
    const nameKey = normalizeCompanyName(row.company_name);

    let groupKey = null;
    if (urlKey) groupKey = `url:${urlKey}`;
    else if (phoneKey) groupKey = `phone:${phoneKey}`;
    else if (nameKey) groupKey = `name:${nameKey}`;

    if (!groupKey) continue;

    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push(row);
  }

  for (const group of groups.values()) {
    if (group.length <= 1) continue;

    const keeper = chooseKeeperRow(group);
    const duplicates = group.filter((row) => row.id !== keeper.id);
    for (const duplicate of duplicates) {
      mergeFactoryRows(db, keeper, duplicate);
    }
  }
}

function runMigrations(db) {
  ensureFactorySchema(db);
  backfillFactoryLinks(db);
  dedupeExistingFactories(db);
  backfillShopUrlKeys(db);
  ensureUniqueIndexes(db);
}

module.exports = { runMigrations };
