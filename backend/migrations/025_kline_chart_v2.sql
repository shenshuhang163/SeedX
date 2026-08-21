-- Tracks the one-time Beijing-aligned chart history rebuild for every project.
CREATE TABLE IF NOT EXISTS `kline_projection_versions` (
  `project_address` char(42) NOT NULL,
  `projection_version` varchar(64) NOT NULL,
  `trade_count` bigint unsigned NOT NULL DEFAULT 0,
  `rebuilt_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`project_address`),
  KEY `idx_kline_projection_version` (`projection_version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
