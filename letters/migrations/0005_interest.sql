-- People who ask to join the leaders' support circle from orangery.pro.
CREATE TABLE IF NOT EXISTS interest (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  note TEXT,
  source TEXT,
  created_at TEXT NOT NULL,
  emailed_at TEXT
);
