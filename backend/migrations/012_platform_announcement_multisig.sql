CREATE TABLE IF NOT EXISTS platform_announcement_authorizations (
  authorization_digest char(64) NOT NULL,
  multisig_contract char(42) NOT NULL,
  config_version bigint unsigned NOT NULL,
  threshold_required int unsigned NOT NULL,
  approved_signers_json json NOT NULL,
  deadline datetime(3) NOT NULL,
  operator_address char(42) NOT NULL,
  message_id bigint unsigned DEFAULT NULL,
  created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (authorization_digest),
  UNIQUE KEY uk_platform_announcement_auth_message (message_id),
  KEY idx_platform_announcement_auth_deadline (deadline)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
