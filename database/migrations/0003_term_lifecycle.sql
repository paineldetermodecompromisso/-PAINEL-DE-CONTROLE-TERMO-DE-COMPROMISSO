ALTER TABLE terms ADD COLUMN archived_for_unit INTEGER NOT NULL DEFAULT 0 CHECK (archived_for_unit IN (0,1));
ALTER TABLE terms ADD COLUMN deleted_at TEXT;
ALTER TABLE terms ADD COLUMN deleted_by TEXT REFERENCES users(id);
CREATE INDEX IF NOT EXISTS idx_terms_unit_visible ON terms(unit_code, active, archived_for_unit);
INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0003_term_lifecycle');