PRAGMA journal_mode=WAL;
BEGIN IMMEDIATE;
CREATE TABLE IF NOT EXISTS recovery_settings(id INTEGER PRIMARY KEY CHECK(id=1), settings TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS campaigns(
  user_id TEXT PRIMARY KEY NOT NULL, intent TEXT UNIQUE NOT NULL, email TEXT NOT NULL,
  consent_at TEXT NOT NULL, stopped INTEGER NOT NULL DEFAULT 0, unsubscribe_id TEXT UNIQUE NOT NULL,
  step INTEGER NOT NULL DEFAULT 0, next_at TEXT, pending TEXT, reward TEXT UNIQUE,
  percent INTEGER CHECK(percent BETWEEN 0 AND 99), claimed INTEGER NOT NULL DEFAULT 0, transaction_id TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS campaigns_due ON campaigns(stopped,claimed,next_at);
CREATE TABLE IF NOT EXISTS direct_offers(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, email TEXT NOT NULL, plan TEXT NOT NULL,
  percent INTEGER NOT NULL, created_at TEXT NOT NULL, actor TEXT NOT NULL, status TEXT NOT NULL, provider_id TEXT
);
CREATE INDEX IF NOT EXISTS direct_offers_time ON direct_offers(created_at);
COMMIT;
