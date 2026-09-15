-- Persist project-level graduation policy so governance proposal history can
-- resolve the value that was active when a proposal was created.
SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'graduation_min_trading_duration') = 0,
  'ALTER TABLE projects ADD COLUMN graduation_min_trading_duration bigint unsigned NOT NULL DEFAULT 0 AFTER ratchet_threshold_bps',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'graduation_turnover_threshold_bps') = 0,
  'ALTER TABLE projects ADD COLUMN graduation_turnover_threshold_bps int unsigned NOT NULL DEFAULT 1000 AFTER graduation_min_trading_duration',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
