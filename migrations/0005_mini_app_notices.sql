CREATE TABLE mini_app_notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  subject_membership_id INTEGER REFERENCES memberships(id) ON DELETE CASCADE,
  reading_date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('missed', 'reminder', 'request', 'approved', 'rejected', 'pause', 'resume', 'end')),
  event_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT,
  UNIQUE(recipient_id, event_key)
);
CREATE INDEX idx_mini_app_notices_inbox ON mini_app_notices(recipient_id, id DESC);

CREATE TABLE mini_app_reminder_settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  hour_eat INTEGER CHECK (hour_eat BETWEEN 0 AND 23)
);

CREATE TRIGGER mini_app_notice_initial_join AFTER INSERT ON memberships
WHEN NEW.status = 'pending'
BEGIN
  INSERT OR IGNORE INTO mini_app_notices(
    recipient_id, challenge_id, subject_membership_id, reading_date, kind, event_key, created_at
  ) SELECT c.owner_id, c.id, NEW.id, date(NEW.created_at, '+3 hours'), 'request',
    'request:' || NEW.id || ':' || NEW.created_at, NEW.created_at
  FROM challenges c JOIN reading_day_policy p ON p.challenge_id = c.id WHERE c.id = NEW.challenge_id;
END;

CREATE TRIGGER mini_app_notice_join_update AFTER UPDATE OF status ON memberships
WHEN OLD.status <> NEW.status AND NEW.status IN ('pending', 'approved', 'rejected')
BEGIN
  INSERT OR IGNORE INTO mini_app_notices(
    recipient_id, challenge_id, subject_membership_id, reading_date, kind, event_key, created_at
  ) SELECT CASE WHEN NEW.status = 'pending' THEN c.owner_id ELSE NEW.user_id END,
    c.id, NEW.id, date(NEW.created_at, '+3 hours'),
    CASE WHEN NEW.status = 'pending' THEN 'request' ELSE NEW.status END,
    NEW.status || ':' || NEW.id || ':' || NEW.created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM challenges c JOIN reading_day_policy p ON p.challenge_id = c.id WHERE c.id = NEW.challenge_id;
END;

CREATE TRIGGER mini_app_notice_challenge_activity AFTER INSERT ON challenge_lifecycle
WHEN NEW.action IN ('pause', 'resume', 'end')
BEGIN
  INSERT OR IGNORE INTO mini_app_notices(
    recipient_id, challenge_id, reading_date, kind, event_key, created_at
  ) SELECT m.user_id, m.challenge_id, NEW.effective_date, NEW.action,
    'lifecycle:' || NEW.id, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM memberships m JOIN reading_day_policy p ON p.challenge_id = m.challenge_id
  WHERE m.challenge_id = NEW.challenge_id AND m.status = 'approved';
END;
