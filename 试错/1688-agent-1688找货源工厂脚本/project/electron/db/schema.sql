CREATE TABLE IF NOT EXISTS tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  keyword     TEXT NOT NULL,
  province    TEXT NOT NULL,
  city        TEXT NOT NULL,
  max_count   INTEGER DEFAULT 10,
  status      TEXT DEFAULT 'pending',
  found_count INTEGER DEFAULT 0,
  error_msg   TEXT,
  created_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
  finished_at DATETIME
);

CREATE TABLE IF NOT EXISTS factories (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id       INTEGER NOT NULL,
  company_name  TEXT,
  phone         TEXT,
  address       TEXT,
  shop_name     TEXT,
  shop_url      TEXT,
  shop_url_key  TEXT,
  keyword       TEXT,
  province      TEXT,
  city          TEXT,
  tags          TEXT DEFAULT '["超级工厂"]',
  note          TEXT DEFAULT '',
  created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS factory_task_links (
  factory_id INTEGER NOT NULL,
  task_id    INTEGER NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (factory_id, task_id),
  FOREIGN KEY (factory_id) REFERENCES factories(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_factories_shop_url ON factories(shop_url) WHERE shop_url IS NOT NULL AND shop_url != '';

CREATE TABLE IF NOT EXISTS task_logs (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id         INTEGER NOT NULL,
  level           TEXT DEFAULT 'info',
  message         TEXT NOT NULL,
  screenshot_path TEXT,
  created_at      DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_task_logs_task_id ON task_logs(task_id);
CREATE INDEX IF NOT EXISTS idx_factories_task_id ON factories(task_id);
CREATE INDEX IF NOT EXISTS idx_factory_task_links_task_id ON factory_task_links(task_id);
