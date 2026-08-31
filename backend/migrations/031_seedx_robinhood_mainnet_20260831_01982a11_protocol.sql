-- SeedX Robinhood Chain mainnet 20260831 destructive protocol baseline.
-- All projections are rebuilt from deploymentStartBlock 50460022.
SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'protocol_version') = 1,
  'ALTER TABLE projects MODIFY COLUMN protocol_version varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''seedx_robinhood_mainnet_20260831_01982a11''',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE `admin_roles`
SET `description` = CASE `role_key`
  WHEN 'super_admin' THEN 'Full SeedX Robinhood mainnet administration permissions'
  WHEN 'operator' THEN 'Robinhood mainnet project, indexer and configuration operations'
  WHEN 'support_agent' THEN 'Support conversations and mainnet member lookup'
  WHEN 'auditor' THEN 'Read-only mainnet diagnostics and audit access'
  ELSE `description`
END
WHERE `role_key` IN ('super_admin', 'operator', 'support_agent', 'auditor');

CREATE TABLE IF NOT EXISTS `platform_revenue_forwards` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `multisig_address` char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  `project_address` char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  `token_address` char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  `recipient_address` char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  `revenue_type` tinyint unsigned NOT NULL,
  `amount_raw` varchar(96) COLLATE utf8mb4_unicode_ci NOT NULL,
  `tx_hash` char(66) COLLATE utf8mb4_unicode_ci NOT NULL,
  `log_index` int unsigned NOT NULL,
  `block_number` bigint unsigned NOT NULL,
  `block_time` datetime(3) NOT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_platform_revenue_forward_event` (`tx_hash`,`log_index`),
  KEY `idx_platform_revenue_forward_project` (`project_address`,`block_number`),
  KEY `idx_platform_revenue_forward_recipient` (`recipient_address`,`block_number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
