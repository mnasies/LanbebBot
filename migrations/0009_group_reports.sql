CREATE TABLE group_reports (
  challenge_id INTEGER PRIMARY KEY REFERENCES challenges(id) ON DELETE CASCADE,
  chat_id INTEGER,
  title TEXT,
  token TEXT UNIQUE,
  expires INTEGER,
  enabled INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL DEFAULT 'summary' CHECK(mode IN ('summary','encouraging','accountability')),
  timezone TEXT NOT NULL DEFAULT 'Africa/Addis_Ababa',
  send_time TEXT NOT NULL DEFAULT '20:00',
  last_day TEXT,
  last_manual INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX group_reports_chat ON group_reports(chat_id);
