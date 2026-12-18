-- Preserve the already-running isolated chat Worker (v4), which uses
-- chat_upload_tickets but writes chat_messages with the default attachment_mode='legacy'.
-- True legacy attachments have no ticket row and remain accepted by the original trigger.
CREATE TRIGGER IF NOT EXISTS trg_chat_attachments_consume_legacy_worker_tickets
AFTER INSERT ON chat_attachments
FOR EACH ROW
WHEN (
  SELECT attachment_mode FROM chat_messages WHERE id = NEW.message_id
) = 'legacy'
AND EXISTS (
  SELECT 1 FROM chat_upload_tickets WHERE object_key = NEW.object_key
)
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
    WHEN changes() <> 1
      THEN RAISE(ABORT, 'CHAT_LEGACY_WORKER_TICKET_ALREADY_CONSUMED_OR_INVALID')
  END;
END;

INSERT OR IGNORE INTO schema_migrations(version)
VALUES ('0010_chat_legacy_ticket_atomic_transition');
