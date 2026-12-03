-- MacroMind schema v1 (Cloudflare D1 / SQLite)

CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen     TEXT,
  email         TEXT UNIQUE,
  recovery_hash TEXT UNIQUE
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE profiles (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data       TEXT NOT NULL,          -- ProfileInput JSON
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE schedules (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data       TEXT NOT NULL,          -- Schedule JSON
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Global catalog (owner_id NULL) + user custom foods + cached Open Food Facts items.
CREATE TABLE foods (
  id         TEXT PRIMARY KEY,
  owner_id   TEXT REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  search     TEXT NOT NULL,          -- lowercased name + brand for LIKE search
  barcode    TEXT,
  source     TEXT NOT NULL,
  starter    INTEGER NOT NULL DEFAULT 0,
  data       TEXT NOT NULL,          -- full Food JSON
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_foods_owner ON foods(owner_id);
CREATE INDEX idx_foods_barcode ON foods(barcode);
CREATE INDEX idx_foods_search ON foods(search);

CREATE TABLE user_foods (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  food_id  TEXT NOT NULL,
  status   TEXT NOT NULL CHECK (status IN ('keep','ban')),
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, food_id)
);

CREATE TABLE plans (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date         TEXT NOT NULL,
  targets      TEXT NOT NULL,
  algo_version TEXT NOT NULL,
  excluded     TEXT NOT NULL DEFAULT '[]',  -- foods the user said "not today" to
  seed         INTEGER NOT NULL DEFAULT 0,  -- bumps on regenerate
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, date)
);

CREATE TABLE plan_meals (
  id         TEXT PRIMARY KEY,
  plan_id    TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL,
  idx        INTEGER NOT NULL,
  kind       TEXT NOT NULL,
  time       TEXT NOT NULL,
  label      TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'planned',
  items      TEXT NOT NULL,          -- [{foodId, portion}]
  why        TEXT NOT NULL DEFAULT '',
  meta       TEXT,                   -- planner diagnostics (scores) for offline evaluation
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_plan_meals_plan ON plan_meals(plan_id);

CREATE TABLE logs (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date       TEXT NOT NULL,
  time       TEXT NOT NULL,
  food_id    TEXT NOT NULL,
  portion    REAL NOT NULL,
  kcal       REAL NOT NULL,
  protein    REAL NOT NULL,
  carbs      REAL NOT NULL,
  fat        REAL NOT NULL,
  name       TEXT NOT NULL,
  serving    TEXT NOT NULL,
  source     TEXT NOT NULL,
  meal_id    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_logs_user_date ON logs(user_id, date);
CREATE INDEX idx_logs_meal ON logs(meal_id);

-- Append-only feedback events: the raw learning signal (also enables offline evaluation / retraining).
CREATE TABLE events (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id   TEXT NOT NULL,
  ts        TEXT NOT NULL DEFAULT (datetime('now')),
  type      TEXT NOT NULL,
  food_id   TEXT,
  slot_kind TEXT,
  reward    REAL,
  payload   TEXT
);
CREATE INDEX idx_events_user ON events(user_id, ts);
CREATE INDEX idx_events_type ON events(type, ts);

-- Learned preferences. slot_kind '*' = slot-independent term.
CREATE TABLE pref_user (
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  food_id     TEXT NOT NULL,
  slot_kind   TEXT NOT NULL,
  mean        REAL NOT NULL,
  prec        REAL NOT NULL,
  n           INTEGER NOT NULL DEFAULT 0,
  portion_mult REAL NOT NULL DEFAULT 1,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, food_id, slot_kind)
);

CREATE TABLE pref_global (
  food_id   TEXT NOT NULL,
  slot_kind TEXT NOT NULL,
  mean      REAL NOT NULL,
  prec      REAL NOT NULL,
  n         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (food_id, slot_kind)
);

-- Learned meal timing per user and slot (minutes since midnight, EMA).
CREATE TABLE timing_user (
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slot_kind TEXT NOT NULL,
  minutes   REAL NOT NULL,
  n         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, slot_kind)
);

CREATE TABLE weights (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date    TEXT NOT NULL,
  kg      REAL NOT NULL,
  PRIMARY KEY (user_id, date)
);

CREATE TABLE feedback (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT,
  ts      TEXT NOT NULL DEFAULT (datetime('now')),
  kind    TEXT NOT NULL,
  message TEXT NOT NULL,
  rating  INTEGER,
  page    TEXT
);
