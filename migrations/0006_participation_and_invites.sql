ALTER TABLE invite_links ADD COLUMN revoked_at TEXT;
ALTER TABLE memberships ADD COLUMN left_on TEXT;

CREATE TABLE membership_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
  starts_on TEXT NOT NULL,
  ends_before TEXT
);
CREATE UNIQUE INDEX idx_membership_open_period ON membership_periods(membership_id) WHERE ends_before IS NULL;
CREATE INDEX idx_membership_period_dates ON membership_periods(membership_id, starts_on, ends_before);

INSERT INTO membership_periods(membership_id, starts_on)
SELECT m.id, date(COALESCE(m.joined_at, m.created_at), '+3 hours',
  CASE WHEN m.user_id = c.owner_id THEN '+0 days' ELSE '+1 day' END)
FROM memberships m JOIN challenges c ON c.id = m.challenge_id WHERE m.status = 'approved';

CREATE TRIGGER record_initial_membership_period AFTER INSERT ON memberships
WHEN NEW.status = 'approved'
BEGIN
  INSERT INTO membership_periods(membership_id, starts_on)
  SELECT NEW.id, date(COALESCE(NEW.joined_at, NEW.created_at), '+3 hours',
    CASE WHEN NEW.user_id = c.owner_id THEN '+0 days' ELSE '+1 day' END)
  FROM challenges c WHERE c.id = NEW.challenge_id;
END;

CREATE TRIGGER record_approved_membership_period AFTER UPDATE OF status ON memberships
WHEN OLD.status <> 'approved' AND NEW.status = 'approved'
BEGIN
  INSERT INTO membership_periods(membership_id, starts_on)
  VALUES (NEW.id, date(COALESCE(NEW.joined_at, NEW.created_at), '+3 hours', '+1 day'));
END;

CREATE TRIGGER close_membership_period AFTER UPDATE OF status ON memberships
WHEN OLD.status = 'approved' AND NEW.status <> 'approved'
BEGIN
  UPDATE membership_periods SET ends_before = COALESCE(NEW.left_on, date('now', '+3 hours', '+1 day'))
  WHERE membership_id = NEW.id AND ends_before IS NULL;
END;
