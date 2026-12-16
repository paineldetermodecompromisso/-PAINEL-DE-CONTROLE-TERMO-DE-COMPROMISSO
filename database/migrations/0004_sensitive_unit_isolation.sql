-- The legacy BASE_CADASTRO belongs to each individual unit spreadsheet.
-- Keep the same matrícula isolated by unit in the consolidated database.
ALTER TABLE cadastro_sensitive RENAME TO cadastro_sensitive_legacy;
CREATE TABLE cadastro_sensitive (
  unit_code TEXT NOT NULL REFERENCES units(code),
  matricula TEXT NOT NULL,
  payload_ciphertext TEXT NOT NULL,
  payload_nonce TEXT NOT NULL,
  key_version TEXT NOT NULL DEFAULT 'v1',
  updated_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (unit_code, matricula)
);
DROP TABLE cadastro_sensitive_legacy;
INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0004_sensitive_unit_isolation');