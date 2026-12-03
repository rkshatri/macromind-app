-- Web push subscriptions (one per device) and reminder schedule (local times + tz).
CREATE TABLE push_subs (
  endpoint   TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_push_subs_user ON push_subs(user_id);

CREATE TABLE reminders (
  user_id      TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  tz           TEXT NOT NULL,
  morning      TEXT,
  evening      TEXT,
  last_morning TEXT,
  last_evening TEXT,
  last_kind    TEXT
);

-- Meal-prep pins: a slot kind that repeats the same foods every day.
CREATE TABLE pins (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot_kind  TEXT NOT NULL,
  items      TEXT NOT NULL,          -- [{foodId, portion}]
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, slot_kind)
);
