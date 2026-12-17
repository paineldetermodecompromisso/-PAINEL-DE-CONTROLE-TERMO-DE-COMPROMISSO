-- Independent chat sessions and short-lived file capabilities.
-- Existing conversations, messages and attachment rows are intentionally preserved.

CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  front TEXT NOT NULL CHECK (front IN ('units','chat_admin')),
  user_role TEXT NOT NULL,
  unit_code TEXT,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_expiry ON chat_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions(user_id,front);

CREATE TABLE IF NOT EXISTS chat_upload_tickets (
  ticket_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  filename TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  upload_expires_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  uploaded_at TEXT,
  attached_at TEXT,
  failed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_upload_tickets_expiry ON chat_upload_tickets(expires_at);
CREATE INDEX IF NOT EXISTS idx_chat_upload_tickets_conversation ON chat_upload_tickets(conversation_id,user_id);

CREATE TABLE IF NOT EXISTS chat_media_tickets (
  token_hash TEXT PRIMARY KEY,
  attachment_id TEXT NOT NULL REFERENCES chat_attachments(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_media_tickets_expiry ON chat_media_tickets(expires_at);

INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0008_chat_service_sessions_upload_tickets');
