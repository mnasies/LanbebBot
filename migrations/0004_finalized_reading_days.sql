CREATE TABLE reading_day_policy (
  challenge_id INTEGER PRIMARY KEY REFERENCES challenges(id) ON DELETE CASCADE,
  first_date TEXT NOT NULL,
  next_date TEXT NOT NULL CHECK (next_date >= first_date)
);
CREATE INDEX idx_reading_day_policy_due ON reading_day_policy(next_date, challenge_id);

CREATE TABLE finalized_reading_days (
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
  reading_date TEXT NOT NULL,
  goal INTEGER NOT NULL CHECK (goal > 0),
  pages INTEGER NOT NULL CHECK (pages >= 0),
  penalty_birr INTEGER NOT NULL CHECK (penalty_birr >= 0),
  outcome TEXT NOT NULL CHECK (outcome IN ('met', 'below', 'none')),
  rule_version INTEGER NOT NULL,
  finalized_at TEXT NOT NULL,
  PRIMARY KEY (challenge_id, reading_date, membership_id)
);
CREATE INDEX idx_finalized_reading_days_member ON finalized_reading_days(membership_id, reading_date);

CREATE TABLE reading_day_adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  challenge_id INTEGER NOT NULL,
  membership_id INTEGER NOT NULL,
  reading_date TEXT NOT NULL,
  actor_id INTEGER NOT NULL REFERENCES users(id),
  pages INTEGER NOT NULL CHECK (pages >= 0),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (challenge_id, reading_date, membership_id)
    REFERENCES finalized_reading_days(challenge_id, reading_date, membership_id) ON DELETE CASCADE
);
CREATE INDEX idx_reading_day_adjustments_result
  ON reading_day_adjustments(challenge_id, reading_date, membership_id, id);
