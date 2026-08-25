const Database = require('better-sqlite3');
const path = require('node:path');
const fs = require('node:fs');
const { app } = require('electron');

let db;

function getDbPath() {
  return path.join(app.getPath('userData'), '1688-agent.db');
}

function getSchemaPath() {
  return path.join(__dirname, 'schema.sql');
}

function init() {
  db = new Database(getDbPath());
  db.pragma('journal_mode = WAL');

  const schema = fs.readFileSync(getSchemaPath(), 'utf8');
  db.exec(schema);

  const { runMigrations } = require('./migrations');
  runMigrations(db);

  // Default settings
  const defaults = {
    automation_delay_ms: '3000',
    headless: 'false',
    screenshot_on_fail: 'true',
    last_province: '浙江',
    last_city: '金华',
    auth_logged_in: 'false',
  };
  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
  );
  for (const [key, value] of Object.entries(defaults)) {
    insertSetting.run(key, value);
  }

  return db;
}

function getDb() {
  return db;
}

module.exports = { init, getDb, getDbPath };
