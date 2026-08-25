const { getDb } = require('../index');

function createTask({ keyword, province, city, max_count = 10 }) {
  const db = getDb();
  const stmt = db.prepare(
    'INSERT INTO tasks (keyword, province, city, max_count) VALUES (?, ?, ?, ?)'
  );
  const result = stmt.run(keyword, province, city, max_count);
  return getTask(result.lastInsertRowid);
}

function listTasks() {
  return getDb().prepare('SELECT * FROM tasks ORDER BY created_at DESC').all();
}

function getTask(id) {
  return getDb().prepare('SELECT * FROM tasks WHERE id = ?').get(id);
}

function updateTask(id, fields) {
  const allowed = ['status', 'found_count', 'error_msg', 'finished_at'];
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
  getDb().prepare(`UPDATE tasks SET ${updates.join(', ')} WHERE id = ?`).run(...values);
}

function deleteTask(id) {
  const db = getDb();
  db.prepare('DELETE FROM task_logs WHERE task_id = ?').run(id);
  db.prepare('DELETE FROM factory_task_links WHERE task_id = ?').run(id);
  db.prepare(`
    DELETE FROM factories
    WHERE id NOT IN (SELECT DISTINCT factory_id FROM factory_task_links)
  `).run();
  db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
}

module.exports = {
  createTask,
  listTasks,
  getTask,
  updateTask,
  deleteTask,
};
