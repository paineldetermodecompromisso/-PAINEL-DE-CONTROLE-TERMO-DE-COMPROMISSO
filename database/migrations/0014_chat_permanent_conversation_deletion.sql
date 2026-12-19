-- Durable R2 cleanup queue for permanently deleted chat conversations.
-- No foreign key by design: the queue must survive the conversation/message cascade.
CREATE TABLE IF NOT EXISTS chat_media_cleanup_jobs(id TEXT PRIMARY KEY,object_key TEXT NOT NULL UNIQUE,reason TEXT NOT NULL,created_at TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,last_error TEXT,last_attempt_at TEXT);
CREATE INDEX IF NOT EXISTS idx_chat_media_cleanup_jobs_created ON chat_media_cleanup_jobs(created_at,id);
INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0014_chat_permanent_conversation_deletion');
