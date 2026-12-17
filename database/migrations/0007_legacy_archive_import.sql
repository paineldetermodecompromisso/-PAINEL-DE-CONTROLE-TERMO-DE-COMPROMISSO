-- Preserve the exact separation and row provenance of the legacy GERAL / CONCLUIDOS tabs.
ALTER TABLE terms ADD COLUMN archive_bucket TEXT NOT NULL DEFAULT 'GERAL';
ALTER TABLE terms ADD COLUMN legacy_source_sheet TEXT;
ALTER TABLE terms ADD COLUMN legacy_source_row INTEGER;
ALTER TABLE terms ADD COLUMN legacy_source_key TEXT;
ALTER TABLE terms ADD COLUMN legacy_values_json TEXT;
ALTER TABLE terms ADD COLUMN legacy_status_locked INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX IF NOT EXISTS idx_terms_legacy_source_key
  ON terms(legacy_source_key) WHERE legacy_source_key IS NOT NULL;
INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0007_legacy_archive_import');
