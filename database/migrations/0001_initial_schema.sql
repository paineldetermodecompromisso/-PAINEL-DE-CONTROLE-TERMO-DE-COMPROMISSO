PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS units (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  legacy_sheet_ref TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL, role TEXT NOT NULL, unit_code TEXT REFERENCES units(code),
  password_hash TEXT NOT NULL, password_salt TEXT NOT NULL,
  password_iterations INTEGER NOT NULL DEFAULT 100000,
  must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until TEXT, last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_users_unit ON users(unit_code);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

CREATE TABLE IF NOT EXISTS user_unit_access (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unit_code TEXT NOT NULL REFERENCES units(code) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, unit_code)
);

CREATE TABLE IF NOT EXISTS web_sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ip_hash TEXT, user_agent_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON web_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON web_sessions(user_id);

CREATE TABLE IF NOT EXISTS terms (
  row_id INTEGER PRIMARY KEY AUTOINCREMENT, record_uuid TEXT NOT NULL UNIQUE,
  matricula TEXT NOT NULL, person_name TEXT NOT NULL, situation TEXT NOT NULL,
  initial_date TEXT NOT NULL, initial_time TEXT, final_date TEXT,
  status TEXT NOT NULL DEFAULT 'AGUARDANDO',
  finalization_status TEXT NOT NULL DEFAULT 'PENDENTE',
  unit_code TEXT NOT NULL REFERENCES units(code),
  server_name TEXT, observations TEXT, first_term_date TEXT, term_type TEXT,
  monitored_type TEXT, transfer_history TEXT, office_issued TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created_by TEXT REFERENCES users(id), updated_by TEXT REFERENCES users(id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_terms_unit ON terms(unit_code, active);
CREATE INDEX IF NOT EXISTS idx_terms_matricula ON terms(matricula);
CREATE INDEX IF NOT EXISTS idx_terms_status ON terms(status);
CREATE INDEX IF NOT EXISTS idx_terms_final_status ON terms(finalization_status);
CREATE INDEX IF NOT EXISTS idx_terms_final_date ON terms(final_date);
CREATE INDEX IF NOT EXISTS idx_terms_monitor_type ON terms(monitored_type);
CREATE INDEX IF NOT EXISTS idx_terms_term_type ON terms(term_type);

CREATE TABLE IF NOT EXISTS term_transfers (
  id TEXT PRIMARY KEY, record_uuid TEXT NOT NULL REFERENCES terms(record_uuid),
  from_unit_code TEXT NOT NULL REFERENCES units(code), to_unit_code TEXT NOT NULL REFERENCES units(code),
  transfer_server TEXT NOT NULL, history_text TEXT, transferred_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_transfers_record ON term_transfers(record_uuid, created_at);

CREATE TABLE IF NOT EXISTS cadastro_sensitive (
  matricula TEXT PRIMARY KEY, payload_ciphertext TEXT NOT NULL, payload_nonce TEXT NOT NULL,
  key_version TEXT NOT NULL DEFAULT 'v1', updated_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY, actor_user_id TEXT REFERENCES users(id), action TEXT NOT NULL,
  entity_type TEXT NOT NULL, entity_id TEXT, unit_code TEXT REFERENCES units(code),
  request_id TEXT, metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_unit ON audit_logs(unit_code, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS login_attempts (
  identifier_hash TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0,
  window_started_at TEXT NOT NULL, locked_until TEXT
);
CREATE TABLE IF NOT EXISTS app_settings (
  setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS idempotency_keys (
  key TEXT PRIMARY KEY, actor_user_id TEXT REFERENCES users(id),
  action TEXT NOT NULL, response_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_idempotency_expiry ON idempotency_keys(expires_at);
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0001_initial_schema');