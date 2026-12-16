-- Guarantee one active operational login and one active individual operator login per unit.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_unit_account
  ON users(unit_code) WHERE role='unit' AND active=1;
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_operator_account
  ON users(unit_code) WHERE role='operator' AND active=1;
INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0005_unique_unit_accounts');
