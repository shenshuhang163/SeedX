-- SeedX Sepolia 20260822 protocol baseline.
-- Tier economic and distribution policies are versioned independently on chain.
SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'protocol_version') = 1,
  'ALTER TABLE projects MODIFY COLUMN protocol_version varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''seedx_sepolia_20260822_d2e90b84''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'buy_fee_rate_ppm') = 0,
  'ALTER TABLE scale_tier_configs ADD COLUMN buy_fee_rate_ppm bigint unsigned NOT NULL DEFAULT 30000 AFTER max_node_price, ADD COLUMN sell_fee_rate_ppm bigint unsigned NOT NULL DEFAULT 50000 AFTER buy_fee_rate_ppm, ADD COLUMN profit_tax_rate_ppm bigint unsigned NOT NULL DEFAULT 200000 AFTER sell_fee_rate_ppm',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'distribution_floor_bps') = 0,
  'ALTER TABLE scale_tier_configs ADD COLUMN distribution_floor_bps int unsigned NOT NULL DEFAULT 6000 AFTER profit_tax_rate_ppm, ADD COLUMN distribution_node_bps int unsigned NOT NULL DEFAULT 2000 AFTER distribution_floor_bps, ADD COLUMN distribution_issuer_bps int unsigned NOT NULL DEFAULT 1000 AFTER distribution_node_bps, ADD COLUMN distribution_platform_bps int unsigned NOT NULL DEFAULT 1000 AFTER distribution_issuer_bps',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
