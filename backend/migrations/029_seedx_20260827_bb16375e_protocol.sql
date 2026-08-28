-- SeedX Sepolia bb16375e destructive graduation-adapter patch baseline.
-- Business projections are rebuilt from deploymentStartBlock 11578393.
SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'protocol_version') = 1,
  'ALTER TABLE projects MODIFY COLUMN protocol_version varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''seedx_sepolia_20260827_bb16375e''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
