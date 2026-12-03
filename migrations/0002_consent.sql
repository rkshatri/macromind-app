-- Terms + health-data consent (version + timestamp), required before a profile is saved.
ALTER TABLE users ADD COLUMN consent_version TEXT;
ALTER TABLE users ADD COLUMN consent_at TEXT;
