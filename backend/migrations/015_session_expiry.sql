-- Convert previously persistent bearer sessions back to a finite 24-hour lifetime.
UPDATE sessions
SET expires_at = DATE_ADD(created_at, INTERVAL 24 HOUR)
WHERE expires_at IS NULL;

ALTER TABLE sessions
  MODIFY COLUMN expires_at datetime(3) NOT NULL;
