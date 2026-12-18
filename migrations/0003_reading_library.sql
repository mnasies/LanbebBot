CREATE TABLE library_books (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  author TEXT,
  total_pages INTEGER NOT NULL CHECK (total_pages > 0),
  starting_page INTEGER NOT NULL DEFAULT 0 CHECK (starting_page >= 0 AND starting_page < total_pages),
  created_at TEXT NOT NULL
);
CREATE INDEX idx_library_books_user ON library_books(user_id, id);

ALTER TABLE commitments ADD COLUMN library_book_id INTEGER REFERENCES library_books(id);
ALTER TABLE commitments ADD COLUMN starting_page INTEGER NOT NULL DEFAULT 0 CHECK (starting_page >= 0 AND starting_page < total_pages);
ALTER TABLE commitments ADD COLUMN effective_on TEXT;
ALTER TABLE commitments ADD COLUMN retired_on TEXT;

-- Legacy commitments keep their own edition identity and existing credited entries.
INSERT INTO library_books(id, user_id, title, author, total_pages, starting_page, created_at)
SELECT b.id, m.user_id, b.book_title, b.book_author, b.total_pages, 0, b.created_at
FROM commitments b JOIN memberships m ON m.id = b.membership_id;
UPDATE commitments SET library_book_id = id;
CREATE INDEX idx_commitments_library ON commitments(library_book_id);
CREATE INDEX idx_reading_logs_commitment_date ON reading_logs(commitment_id, log_date);

CREATE TRIGGER link_new_commitment_to_library AFTER INSERT ON commitments
WHEN NEW.library_book_id IS NULL
BEGIN
  INSERT INTO library_books(user_id, title, author, total_pages, starting_page, created_at)
  SELECT user_id, NEW.book_title, NEW.book_author, NEW.total_pages, NEW.starting_page, NEW.created_at
  FROM memberships WHERE id = NEW.membership_id;
  UPDATE commitments SET library_book_id = last_insert_rowid() WHERE id = NEW.id;
END;

CREATE TABLE personal_reading_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_id INTEGER NOT NULL REFERENCES library_books(id) ON DELETE CASCADE,
  log_date TEXT NOT NULL,
  pages_read INTEGER NOT NULL CHECK (pages_read >= 0),
  note TEXT,
  UNIQUE(book_id, log_date)
);

CREATE VIEW library_book_progress AS
SELECT b.*, b.starting_page
  + COALESCE((SELECT SUM(l.pages_read) FROM personal_reading_logs l WHERE l.book_id = b.id), 0)
  + COALESCE((SELECT SUM(l.pages_read) FROM reading_logs l JOIN commitments c ON c.id = l.commitment_id
              WHERE c.library_book_id = b.id), 0) AS position
FROM library_books b;
