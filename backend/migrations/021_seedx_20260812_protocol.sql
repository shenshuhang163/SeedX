-- SeedX Sepolia 20260812 freezes trade and vesting controls per project and tier.
SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'max_single_trade_bps') = 0,
  'ALTER TABLE projects ADD COLUMN max_single_trade_bps int unsigned NOT NULL DEFAULT 10000 AFTER max_node_purchase_bps',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'node_vesting_cliff_duration') = 0,
  'ALTER TABLE projects ADD COLUMN node_vesting_cliff_duration bigint unsigned NOT NULL DEFAULT 0 AFTER max_single_trade_bps',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'node_vesting_total_duration') = 0,
  'ALTER TABLE projects ADD COLUMN node_vesting_total_duration bigint unsigned NOT NULL DEFAULT 0 AFTER node_vesting_cliff_duration',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'max_single_trade_bps') = 0,
  'ALTER TABLE scale_tier_configs ADD COLUMN max_single_trade_bps int unsigned NOT NULL DEFAULT 10000 AFTER max_node_purchase_bps',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'node_vesting_cliff_duration') = 0,
  'ALTER TABLE scale_tier_configs ADD COLUMN node_vesting_cliff_duration bigint unsigned NOT NULL DEFAULT 0 AFTER node_sale_duration',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'node_vesting_total_duration') = 0,
  'ALTER TABLE scale_tier_configs ADD COLUMN node_vesting_total_duration bigint unsigned NOT NULL DEFAULT 0 AFTER node_vesting_cliff_duration',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
