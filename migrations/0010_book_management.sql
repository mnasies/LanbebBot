ALTER TABLE library_books ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1));

-- A commitment is the challenge's historical snapshot. Preserve it and its logs.
CREATE TRIGGER detach_library_book BEFORE DELETE ON library_books
BEGIN
  UPDATE memberships SET status='left', left_on=date('now','+3 hours')
    WHERE user_id=OLD.user_id AND status='pending' AND id IN (
      SELECT membership_id FROM commitments WHERE library_book_id=OLD.id AND retired_on IS NULL
    );
  UPDATE commitments SET library_book_id=NULL,
    retired_on=MIN(COALESCE(retired_on,'9999-12-31'),date('now','+3 hours','+1 day'))
    WHERE library_book_id=OLD.id;
END;
