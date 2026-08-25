const { getDb } = require('../index');

function getSettings() {
  const rows = getDb().prepare('SELECT key, value FROM settings').all();
  const settings = {};
  for (const row of rows) {
    settings[row.key] = row.value;
  }
  return settings;
}

function getSetting(key, defaultValue = null) {
  const row = getDb().prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : defaultValue;
}

function updateSettings(updates) {
  const allowed = [
    'automation_delay_ms',
    'headless',
    'screenshot_on_fail',
    'last_province',
    'last_city',
    'auth_logged_in',
  ];
  const stmt = getDb().prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  for (const [key, val] of Object.entries(updates)) {
    if (allowed.includes(key)) {
      stmt.run(key, String(val));
    }
  }
  return getSettings();
}

module.exports = { getSettings, getSetting, updateSettings };
