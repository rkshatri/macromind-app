-- Logs the user eyeballed ("not sure how much"). Excluded from portion-habit learning.
ALTER TABLE logs ADD COLUMN estimated INTEGER NOT NULL DEFAULT 0;
