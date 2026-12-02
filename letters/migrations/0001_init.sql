-- Orangery Letters: subscribers, issues and delivery tracking.

CREATE TABLE IF NOT EXISTS subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  -- pending | active | unsubscribed | bounced | complained
  status TEXT NOT NULL DEFAULT 'pending',
  source TEXT,
  token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  confirm_sent_at TEXT,
  confirmed_at TEXT,
  unsubscribed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_subscribers_status ON subscribers(status);

CREATE TABLE IF NOT EXISTS issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  preheader TEXT NOT NULL DEFAULT '',
  body_md TEXT NOT NULL DEFAULT '',
  -- draft | sending | sent
  status TEXT NOT NULL DEFAULT 'draft',
  -- 1 = shown in the public archive once sent
  public INTEGER NOT NULL DEFAULT 1,
  -- links found in the body when sending, so click tracking can only
  -- ever redirect to a link that was really in the letter
  links_json TEXT NOT NULL DEFAULT '[]',
  recipient_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  sent_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_issues_status ON issues(status);

CREATE TABLE IF NOT EXISTS deliveries (
  -- random id, also used in open and click tracking links
  id TEXT PRIMARY KEY,
  issue_id INTEGER NOT NULL REFERENCES issues(id),
  subscriber_id INTEGER NOT NULL REFERENCES subscribers(id),
  -- queued | sending | sent | failed
  status TEXT NOT NULL DEFAULT 'queued',
  error TEXT,
  resend_id TEXT,
  queued_at TEXT NOT NULL,
  sent_at TEXT,
  opened_at TEXT,
  clicked_at TEXT,
  open_count INTEGER NOT NULL DEFAULT 0,
  click_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (issue_id, subscriber_id)
);

CREATE INDEX IF NOT EXISTS idx_deliveries_status ON deliveries(status);
CREATE INDEX IF NOT EXISTS idx_deliveries_issue ON deliveries(issue_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_resend ON deliveries(resend_id);

-- Small key/value store (e.g. the Worker's public URL, for the hourly run).
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- Emails sent per UTC day, to stay inside Resend's daily cap.
CREATE TABLE IF NOT EXISTS send_log (
  day TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0
);
