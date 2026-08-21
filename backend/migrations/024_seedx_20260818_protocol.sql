-- SeedX Sepolia 20260818 removes trade maxima and freezes an absolute per-wallet node cap.
SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'max_nodes_per_address') = 0,
  'ALTER TABLE projects ADD COLUMN max_nodes_per_address bigint unsigned NOT NULL DEFAULT 0 AFTER node_sale_deadline',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CREATE TABLE IF NOT EXISTS `platform_revenue_claim_batches` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `multisig_address` varchar(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  `requested_claims` int unsigned NOT NULL DEFAULT 0,
  `successful_claims` int unsigned NOT NULL DEFAULT 0,
  `failed_claims` int unsigned NOT NULL DEFAULT 0,
  `tx_hash` varchar(66) COLLATE utf8mb4_unicode_ci NOT NULL,
  `log_index` int unsigned NOT NULL,
  `block_number` bigint unsigned NOT NULL,
  `block_time` datetime(3) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_platform_revenue_batch_event` (`tx_hash`,`log_index`),
  KEY `idx_platform_revenue_batch_block` (`block_number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `platform_revenue_claim_items` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `multisig_address` varchar(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  `claim_index` int unsigned NOT NULL,
  `project_address` varchar(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  `revenue_type` tinyint unsigned NOT NULL COMMENT '1=fees,2=taxes',
  `success` tinyint(1) NOT NULL,
  `result_data` longtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `tx_hash` varchar(66) COLLATE utf8mb4_unicode_ci NOT NULL,
  `log_index` int unsigned NOT NULL,
  `block_number` bigint unsigned NOT NULL,
  `block_time` datetime(3) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_platform_revenue_item_event` (`tx_hash`,`log_index`),
  KEY `idx_platform_revenue_item_project` (`project_address`,`block_number`),
  KEY `idx_platform_revenue_item_success` (`success`,`block_number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'max_single_buy_stable') > 0,
  'ALTER TABLE projects DROP COLUMN max_single_buy_stable',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'max_node_purchase_bps') > 0,
  'ALTER TABLE projects DROP COLUMN max_node_purchase_bps',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'max_single_trade_bps') > 0,
  'ALTER TABLE projects DROP COLUMN max_single_trade_bps',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'max_node_purchase_bps') > 0,
  'ALTER TABLE scale_tier_configs DROP COLUMN max_node_purchase_bps',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'max_single_trade_bps') > 0,
  'ALTER TABLE scale_tier_configs DROP COLUMN max_single_trade_bps',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'protocol_version') = 1,
  'ALTER TABLE projects MODIFY COLUMN protocol_version varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''seedx_sepolia_20260818_8182b971''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
