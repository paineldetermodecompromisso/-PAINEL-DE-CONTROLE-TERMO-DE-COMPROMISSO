-- Master-in-unit sessions retain the real super_admin identity and a scoped unit context.
ALTER TABLE web_sessions ADD COLUMN session_mode TEXT;
ALTER TABLE web_sessions ADD COLUMN unit_context_code TEXT;
INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0016_master_unit_session_scope');
