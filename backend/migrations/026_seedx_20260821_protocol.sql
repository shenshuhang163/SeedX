-- SeedX Sepolia 20260821 protocol baseline.
-- Economic rates and the floor/platform shares are chain-defined read-only policy.
SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'protocol_version') = 1,
  'ALTER TABLE projects MODIFY COLUMN protocol_version varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''seedx_sepolia_20260821_22d71686''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'ratchet_threshold_bps') = 0,
  'ALTER TABLE projects ADD COLUMN ratchet_threshold_bps int unsigned NOT NULL DEFAULT 200 AFTER tax_platform_bps',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'buy_fee_rate') = 1,
  'ALTER TABLE projects MODIFY COLUMN buy_fee_rate decimal(18,6) NOT NULL DEFAULT ''0.030000'', MODIFY COLUMN sell_fee_rate decimal(18,6) NOT NULL DEFAULT ''0.050000'', MODIFY COLUMN profit_tax_rate decimal(18,6) NOT NULL DEFAULT ''0.200000''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'fee_floor_bps') = 1,
  'ALTER TABLE projects MODIFY COLUMN fee_floor_bps int unsigned NOT NULL DEFAULT 6000, MODIFY COLUMN fee_node_bps int unsigned NOT NULL DEFAULT 2000, MODIFY COLUMN fee_issuer_bps int unsigned NOT NULL DEFAULT 1000, MODIFY COLUMN fee_platform_bps int unsigned NOT NULL DEFAULT 1000, MODIFY COLUMN tax_floor_bps int unsigned NOT NULL DEFAULT 6000, MODIFY COLUMN tax_node_bps int unsigned NOT NULL DEFAULT 2000, MODIFY COLUMN tax_issuer_bps int unsigned NOT NULL DEFAULT 1000, MODIFY COLUMN tax_platform_bps int unsigned NOT NULL DEFAULT 1000',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
