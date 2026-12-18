-- Ensure each role has a single active account for each identity scope.
-- Global roles have one active account each; unit-scoped roles have one per unit.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_profile_unit
  ON users(role, COALESCE(unit_code,''))
  WHERE active=1;
INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0013_unique_profile_unit_identities');
