SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'user_project_positions'
     AND COLUMN_NAME = 'claimables_synced_at') = 0,
  'ALTER TABLE `user_project_positions` ADD COLUMN `claimables_synced_at` datetime(3) DEFAULT NULL AFTER `claimable_unlocked_token`',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.STATISTICS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'user_project_positions'
     AND INDEX_NAME = 'idx_user_project_positions_claimable_sync') = 0,
  'ALTER TABLE `user_project_positions` ADD INDEX `idx_user_project_positions_claimable_sync` (`project_address`, `claimables_synced_at`)',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
