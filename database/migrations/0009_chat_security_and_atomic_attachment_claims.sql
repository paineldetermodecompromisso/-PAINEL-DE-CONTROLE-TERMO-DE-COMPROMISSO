-- Preserve legacy inserts: the old Worker omits attachment_mode and receives 'legacy'.
-- The new Worker explicitly marks every message carrying uploads as 'ticketed'.
ALTER TABLE chat_messages
ADD COLUMN attachment_mode TEXT NOT NULL DEFAULT 'legacy'
CHECK (attachment_mode IN ('legacy','ticketed'));

-- Explicitly revoke independent chat sessions when account security identity changes.
-- This migration is separate from the earlier chat session migration and must be
-- applied before deploying the matching Worker code.

CREATE TRIGGER IF NOT EXISTS trg_users_revoke_chat_sessions_on_security_change
AFTER UPDATE OF
  username,
  display_name,
  role,
  unit_code,
  active,
  must_change_password,
  password_hash,
  password_salt,
  password_iterations
ON users
FOR EACH ROW
WHEN
  OLD.username IS NOT NEW.username
  OR OLD.display_name IS NOT NEW.display_name
  OR OLD.role IS NOT NEW.role
  OR OLD.unit_code IS NOT NEW.unit_code
  OR OLD.active IS NOT NEW.active
  OR OLD.must_change_password IS NOT NEW.must_change_password
  OR OLD.password_hash IS NOT NEW.password_hash
  OR OLD.password_salt IS NOT NEW.password_salt
  OR OLD.password_iterations IS NOT NEW.password_iterations
BEGIN
  DELETE FROM chat_sessions WHERE user_id = NEW.id;
END;

-- Any main-session revocation also revokes independent chat sessions.
-- Expiry/failure of a chat session never changes web_sessions.
CREATE TRIGGER IF NOT EXISTS trg_web_sessions_revoke_chat_sessions
AFTER DELETE ON web_sessions
FOR EACH ROW
BEGIN
  DELETE FROM chat_sessions WHERE user_id = OLD.user_id;
END;

-- Consume an upload ticket inside the same transaction as the attachment insert.
-- A reused/mismatched/expired ticket aborts the entire message batch.
CREATE TRIGGER IF NOT EXISTS trg_chat_attachments_consume_upload_ticket
AFTER INSERT ON chat_attachments
FOR EACH ROW
WHEN (
  SELECT attachment_mode FROM chat_messages WHERE id = NEW.message_id
) = 'ticketed'
BEGIN
  UPDATE chat_upload_tickets
  SET attached_at = NEW.created_at
  WHERE object_key = NEW.object_key
    AND conversation_id = NEW.conversation_id
    AND user_id = (
      SELECT sender_user_id FROM chat_messages WHERE id = NEW.message_id
    )
    AND mime_type = NEW.mime_type
    AND filename = NEW.filename
    AND size_bytes = NEW.size_bytes
    AND uploaded_at IS NOT NULL
    AND attached_at IS NULL
    AND expires_at > NEW.created_at;

  SELECT CASE
    -- The new Worker marks ticketed messages explicitly and must always consume one ticket.
    WHEN (SELECT attachment_mode FROM chat_messages WHERE id = NEW.message_id) = 'ticketed'
      AND changes() <> 1
      THEN RAISE(ABORT, 'CHAT_UPLOAD_TICKET_ALREADY_CONSUMED_OR_INVALID')

    -- During rolling deployment, the already-running isolated Worker still writes the
    -- legacy default. If its object has a ticket row, require the same atomic consumption.
    -- Truly legacy attachments have no ticket row and remain compatible.
    WHEN (SELECT attachment_mode FROM chat_messages WHERE id = NEW.message_id) = 'legacy'
      AND EXISTS (SELECT 1 FROM chat_upload_tickets WHERE object_key = NEW.object_key)
      AND changes() <> 1
      THEN RAISE(ABORT, 'CHAT_LEGACY_TICKET_ALREADY_CONSUMED_OR_INVALID')
  END;
END;

INSERT OR IGNORE INTO schema_migrations(version)
VALUES ('0009_chat_security_and_atomic_attachment_claims');
