ALTER TABLE sessions
  MODIFY COLUMN expires_at datetime(3) NULL DEFAULT NULL;
