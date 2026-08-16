-- SeedX Sepolia 20260815 final handoff. The deployment reset replays from block 11493045.
SET @ddl = IF(
  (SELECT column_default FROM information_schema.columns
   WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'protocol_version') <> 'seedx_sepolia_20260812_9a943e14',
  'ALTER TABLE projects MODIFY COLUMN protocol_version varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''seedx_sepolia_20260812_9a943e14''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
