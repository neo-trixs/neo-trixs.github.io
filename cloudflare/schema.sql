CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  path TEXT NOT NULL DEFAULT '/',
  referer TEXT,
  country TEXT,
  ua TEXT
);
CREATE INDEX IF NOT EXISTS idx_visits_ts ON visits(ts);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts TEXT NOT NULL,
  name TEXT,
  email TEXT,
  body TEXT NOT NULL,
  path TEXT,
  ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_ts ON messages(ts);
