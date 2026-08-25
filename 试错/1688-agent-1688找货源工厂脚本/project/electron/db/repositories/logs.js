const { getDb } = require('../index');

function addLog({ task_id, level = 'info', message, screenshot_path = null }) {
  const result = getDb().prepare(
    'INSERT INTO task_logs (task_id, level, message, screenshot_path) VALUES (?, ?, ?, ?)'
  ).run(task_id, level, message, screenshot_path);
  return result.lastInsertRowid;
}

function getLogsByTask(taskId) {
  return getDb().prepare(
    'SELECT * FROM task_logs WHERE task_id = ? ORDER BY created_at ASC'
  ).all(taskId);
}

module.exports = { addLog, getLogsByTask };
