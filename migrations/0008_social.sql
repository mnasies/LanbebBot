ALTER TABLE reader_preferences ADD COLUMN private_profile INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reader_preferences ADD COLUMN public_activity INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reader_preferences ADD COLUMN cover TEXT NOT NULL DEFAULT 'berry';
ALTER TABLE users ADD COLUMN avatar TEXT;
