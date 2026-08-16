-- The column/index expansion is one atomic ALTER on MySQL 8. The sentinel guard
-- makes the migration safe to resume after later CREATE/seed statements fail.
ALTER TABLE points_ledger
  MODIFY COLUMN source_type varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL;

SET @seedx_ddl = (
  SELECT IF(
    COUNT(*) > 0,
    'SELECT 1',
    'ALTER TABLE points_ledger
      ADD COLUMN source_log_index int unsigned NOT NULL DEFAULT 0 AFTER source_tx_hash,
      ADD COLUMN source_block_number bigint unsigned NOT NULL DEFAULT 0 AFTER source_log_index,
      ADD COLUMN source_block_time datetime(3) DEFAULT NULL AFTER source_block_number,
      ADD COLUMN source_user_address char(42) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER source_block_time,
      ADD COLUMN team_leader_address char(42) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER source_user_address,
      ADD COLUMN net_curve_amount decimal(36,18) NOT NULL DEFAULT 0 AFTER team_leader_address,
      ADD COLUMN point_multiplier decimal(36,18) NOT NULL DEFAULT 1 AFTER net_curve_amount,
      ADD COLUMN base_points decimal(36,6) NOT NULL DEFAULT 0 AFTER point_multiplier,
      ADD COLUMN reward_rate_bps int unsigned NOT NULL DEFAULT 0 AFTER base_points,
      ADD COLUMN related_ledger_id bigint unsigned DEFAULT NULL AFTER reward_rate_bps,
      ADD UNIQUE KEY uk_points_event_beneficiary_type (source_tx_hash, source_log_index, address, source_type),
      ADD KEY idx_points_ledger_source_user_type_time (source_user_address, source_type, source_block_time),
      ADD KEY idx_points_ledger_beneficiary_type_source (address, source_type, source_user_address),
      ADD KEY idx_points_ledger_team_time (team_leader_address, source_block_time),
      ADD KEY idx_points_ledger_type_time (source_type, source_block_time)'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'points_ledger' AND column_name = 'source_log_index'
);
PREPARE seedx_stmt FROM @seedx_ddl;
EXECUTE seedx_stmt;
DEALLOCATE PREPARE seedx_stmt;

SET @seedx_ddl = (
  SELECT IF(
    COUNT(*) > 0,
    'SELECT 1',
    'ALTER TABLE project_governance_proposals
      ADD COLUMN executed_block_number bigint unsigned NOT NULL DEFAULT 0 AFTER executed_tx_hash,
      ADD COLUMN executed_log_index int unsigned NOT NULL DEFAULT 0 AFTER executed_block_number,
      ADD KEY idx_governance_fee_event_order
        (project_address, param_id, status, executed_block_number, executed_log_index)'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'project_governance_proposals'
    AND column_name = 'executed_block_number'
);
PREPARE seedx_stmt FROM @seedx_ddl;
EXECUTE seedx_stmt;
DEALLOCATE PREPARE seedx_stmt;

UPDATE project_governance_proposals proposal
JOIN chain_events event
  ON event.tx_hash = proposal.executed_tx_hash
 AND event.event_name = 'ProposalExecuted'
 AND event.project_address = proposal.project_address
SET proposal.executed_block_number = event.block_number,
    proposal.executed_log_index = event.log_index
WHERE proposal.executed_tx_hash IS NOT NULL
  AND proposal.executed_block_number = 0;

CREATE TABLE IF NOT EXISTS point_accounts (
  address char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  effective_points decimal(36,6) NOT NULL DEFAULT '0.000000',
  base_points decimal(36,6) NOT NULL DEFAULT '0.000000',
  direct_referral_reward decimal(36,6) NOT NULL DEFAULT '0.000000',
  team_operation_reward decimal(36,6) NOT NULL DEFAULT '0.000000',
  personal_level varchar(8) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'L0',
  level_achieved_at datetime(3) DEFAULT NULL,
  updated_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (address),
  KEY idx_point_accounts_level_points (personal_level, effective_points),
  KEY idx_point_accounts_effective_points (effective_points, address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS referral_closure (
  ancestor_address char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  descendant_address char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  depth int unsigned NOT NULL,
  active_from datetime(3) NOT NULL,
  created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (ancestor_address, descendant_address),
  KEY idx_referral_closure_descendant_depth (descendant_address, depth),
  KEY idx_referral_closure_ancestor_depth (ancestor_address, depth)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS point_projection_locks (
  lock_name varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  updated_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (lock_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO point_projection_locks (lock_name) VALUES ('global');

CREATE TABLE IF NOT EXISTS team_point_profiles (
  root_address char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  downline_count bigint unsigned NOT NULL DEFAULT 0,
  cumulative_base_points decimal(36,6) NOT NULL DEFAULT '0.000000',
  reward_rate_bps int unsigned NOT NULL DEFAULT 0,
  next_reward_threshold decimal(36,6) DEFAULT '100000.000000',
  relation_snapshot_at datetime(3) DEFAULT NULL,
  active tinyint(1) NOT NULL DEFAULT 1,
  merged_into_root char(42) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  updated_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (root_address),
  KEY idx_team_point_profiles_rate_points (reward_rate_bps, cumulative_base_points),
  KEY idx_team_point_profiles_active (active, updated_at),
  KEY idx_team_point_profiles_active_points (active, cumulative_base_points, root_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS point_level_history (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  address char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  old_level varchar(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  new_level varchar(8) COLLATE utf8mb4_unicode_ci NOT NULL,
  effective_points decimal(36,6) NOT NULL,
  source_tx_hash char(66) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  source_log_index int unsigned NOT NULL DEFAULT 0,
  achieved_at datetime(3) NOT NULL,
  created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_point_level_address_level (address, new_level),
  KEY idx_point_level_history_time (achieved_at, address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS team_reward_rate_history (
  id bigint unsigned NOT NULL AUTO_INCREMENT,
  root_address char(42) COLLATE utf8mb4_unicode_ci NOT NULL,
  old_rate_bps int unsigned NOT NULL,
  new_rate_bps int unsigned NOT NULL,
  cumulative_base_points decimal(36,6) NOT NULL,
  source_tx_hash char(66) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  source_log_index int unsigned NOT NULL DEFAULT 0,
  effective_at datetime(3) NOT NULL,
  created_at datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uk_team_rate_root_rate (root_address, new_rate_bps),
  KEY idx_team_reward_rate_history_time (effective_at, root_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO admin_permissions (permission_key, description)
VALUES ('points.read', 'Read SeedX point accounts, referral trees, team performance and reconciliation')
ON DUPLICATE KEY UPDATE description = VALUES(description);

INSERT IGNORE INTO admin_role_permissions (role_key, permission_key) VALUES
('super_admin', 'points.read'),
('operator', 'points.read'),
('auditor', 'points.read');
