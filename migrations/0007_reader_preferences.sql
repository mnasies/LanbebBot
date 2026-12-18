CREATE TABLE reader_preferences (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT 'Africa/Addis_Ababa',
  theme TEXT NOT NULL DEFAULT 'auto' CHECK(theme IN ('auto','light','dark')),
  public_books INTEGER NOT NULL DEFAULT 0 CHECK(public_books IN (0,1))
);

ALTER TABLE mini_app_reminder_settings ADD COLUMN next_check INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_due_reminders ON mini_app_reminder_settings(next_check) WHERE hour_eat IS NOT NULL;

CREATE TABLE telegram_reading_reminders (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  local_date TEXT NOT NULL,
  PRIMARY KEY(user_id, local_date)
);
