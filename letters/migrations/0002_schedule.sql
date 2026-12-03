-- Scheduled sending: when a letter should go out (UTC). Status can now also be 'scheduled'.
ALTER TABLE issues ADD COLUMN scheduled_at TEXT;
CREATE INDEX IF NOT EXISTS idx_issues_scheduled ON issues(status, scheduled_at);
