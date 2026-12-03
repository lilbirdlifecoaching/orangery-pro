-- Analytics: which letter each unsubscribe came from, and every link click.
ALTER TABLE deliveries ADD COLUMN unsubscribed_at TEXT;
ALTER TABLE subscribers ADD COLUMN unsubscribed_issue_id INTEGER;

CREATE TABLE IF NOT EXISTS clicks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  delivery_id TEXT NOT NULL,
  issue_id INTEGER NOT NULL,
  link_index INTEGER NOT NULL,
  clicked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_clicks_issue ON clicks(issue_id, link_index);
