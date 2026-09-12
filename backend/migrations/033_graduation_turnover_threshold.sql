-- Persist the configurable graduation turnover threshold projected from ScaleTierUpdated.
SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'graduation_turnover_threshold_bps') = 0,
  'ALTER TABLE scale_tier_configs ADD COLUMN graduation_turnover_threshold_bps int unsigned NOT NULL DEFAULT 1000 AFTER graduation_volume_window',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
