-- Preserve challenge IDs and references while allowing zero penalties.
ALTER TABLE challenges RENAME COLUMN penalty_birr TO legacy_penalty_birr;
ALTER TABLE challenges ADD COLUMN penalty_birr INTEGER NOT NULL DEFAULT 0 CHECK (penalty_birr >= 0);
UPDATE challenges SET penalty_birr = legacy_penalty_birr;
ALTER TABLE challenges DROP COLUMN legacy_penalty_birr;

ALTER TABLE challenges ADD COLUMN enrollment_open INTEGER NOT NULL DEFAULT 1 CHECK (enrollment_open IN (0, 1));
ALTER TABLE challenges ADD COLUMN archived_on TEXT;
ALTER TABLE challenges ADD COLUMN manage_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE challenge_lifecycle (
  id INTEGER PRIMARY KEY,
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('pause', 'resume', 'end', 'archive', 'restore', 'close_enrollment', 'open_enrollment')),
  effective_date TEXT NOT NULL
);
CREATE INDEX idx_challenge_lifecycle_date ON challenge_lifecycle(challenge_id, effective_date, id);
