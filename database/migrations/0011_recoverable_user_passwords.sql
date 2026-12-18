ALTER TABLE users ADD COLUMN password_ciphertext TEXT;
ALTER TABLE users ADD COLUMN password_nonce TEXT;
ALTER TABLE users ADD COLUMN password_changed_at TEXT;
ALTER TABLE units ADD COLUMN default_password_ciphertext TEXT;
ALTER TABLE units ADD COLUMN default_password_nonce TEXT;
INSERT OR IGNORE INTO schema_migrations(version) VALUES ('0011_recoverable_user_passwords');
