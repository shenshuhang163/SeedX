-- Relay bridge audit records. SeedX never controls bridge funds or signatures;
-- this table only records an authenticated user's Relay quote and its status.
CREATE TABLE IF NOT EXISTS `bridge_orders` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `order_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `relay_request_id` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `user_address` char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  `origin_chain_id` bigint unsigned NOT NULL,
  `origin_currency` char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount` varchar(96) COLLATE utf8mb4_unicode_ci NOT NULL,
  `destination_chain_id` bigint unsigned NOT NULL,
  `destination_currency` char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  `recipient_address` char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'quoted',
  `status_endpoint` varchar(1024) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source_tx_hash` char(66) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `destination_tx_hash` char(66) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `quote_json` json NOT NULL,
  `last_status_json` json DEFAULT NULL,
  `last_status_at` datetime(3) DEFAULT NULL,
  `created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_bridge_orders_order_id` (`order_id`),
  UNIQUE KEY `uk_bridge_orders_relay_request_id` (`relay_request_id`),
  KEY `idx_bridge_orders_user_created` (`user_address`,`created_at`),
  KEY `idx_bridge_orders_status_created` (`status`,`created_at`),
  KEY `idx_bridge_orders_origin` (`origin_chain_id`,`origin_currency`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
