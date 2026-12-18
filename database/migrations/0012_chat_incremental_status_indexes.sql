-- Indexes for bounded incremental delivery/read receipt polling.
-- These partial indexes contain only messages whose receipt timestamp exists.
CREATE INDEX IF NOT EXISTS idx_chat_messages_sender_delivered
  ON chat_messages(conversation_id,sender_role,delivered_at)
  WHERE delivered_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_chat_messages_sender_read
  ON chat_messages(conversation_id,sender_role,read_at)
  WHERE read_at IS NOT NULL;

INSERT OR IGNORE INTO schema_migrations(version)
VALUES ('0012_chat_incremental_status_indexes');
