-- Persist no-reply completion against the exact last message.
-- A later unit message invalidates this completion automatically.
CREATE TABLE IF NOT EXISTS chat_admin_conversation_resolutions (
  conversation_id TEXT PRIMARY KEY REFERENCES chat_conversations(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  resolved_by TEXT NOT NULL,
  resolved_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_admin_resolutions_message ON chat_admin_conversation_resolutions(message_id);
INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0017_chat_admin_read_resolution');
