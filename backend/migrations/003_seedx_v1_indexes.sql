-- SeedX v1 query indexes and admin metadata.

CREATE TABLE IF NOT EXISTS admin_target_metadata (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    target_type VARCHAR(32) NOT NULL,
    target_id VARCHAR(128) NOT NULL,
    tags_json JSON NOT NULL,
    note TEXT DEFAULT NULL,
    status VARCHAR(32) DEFAULT NULL,
    risk_level VARCHAR(32) DEFAULT NULL,
    updated_by CHAR(42) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    UNIQUE KEY uk_admin_target_metadata_target (target_type, target_id),
    KEY idx_admin_target_metadata_status (target_type, status, updated_at),
    KEY idx_admin_target_metadata_risk (target_type, risk_level, updated_at),
    KEY idx_admin_target_metadata_updated_by (updated_by, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
