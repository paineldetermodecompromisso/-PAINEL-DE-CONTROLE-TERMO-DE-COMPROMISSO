ALTER TABLE units ADD COLUMN default_password_hash TEXT;
ALTER TABLE units ADD COLUMN default_password_salt TEXT;
ALTER TABLE units ADD COLUMN default_password_iterations INTEGER;
INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0006_user_management_password_defaults');
