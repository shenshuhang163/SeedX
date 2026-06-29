SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'project_governance_proposals'
     AND COLUMN_NAME = 'param_id') = 0,
  'ALTER TABLE `project_governance_proposals` ADD COLUMN `param_id` tinyint unsigned NOT NULL DEFAULT ''0'' AFTER `action`',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'project_governance_proposals'
     AND COLUMN_NAME = 'param_key') = 0,
  'ALTER TABLE `project_governance_proposals` ADD COLUMN `param_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '''' AFTER `param_id`',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'project_governance_proposals'
     AND COLUMN_NAME = 'param_label') = 0,
  'ALTER TABLE `project_governance_proposals` ADD COLUMN `param_label` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '''' AFTER `param_key`',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'project_governance_proposals'
     AND COLUMN_NAME = 'value_unit') = 0,
  'ALTER TABLE `project_governance_proposals` ADD COLUMN `value_unit` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '''' AFTER `param_label`',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'project_governance_proposals'
     AND COLUMN_NAME = 'old_value') = 0,
  'ALTER TABLE `project_governance_proposals` ADD COLUMN `old_value` varchar(78) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '''' AFTER `value_unit`',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'project_governance_proposals'
     AND COLUMN_NAME = 'new_value') = 0,
  'ALTER TABLE `project_governance_proposals` ADD COLUMN `new_value` varchar(78) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '''' AFTER `old_value`',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'project_governance_proposals'
     AND COLUMN_NAME = 'old_value_display') = 0,
  'ALTER TABLE `project_governance_proposals` ADD COLUMN `old_value_display` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '''' AFTER `new_value`',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'project_governance_proposals'
     AND COLUMN_NAME = 'new_value_display') = 0,
  'ALTER TABLE `project_governance_proposals` ADD COLUMN `new_value_display` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '''' AFTER `old_value_display`',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF(
  (SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'project_governance_proposals'
     AND COLUMN_NAME = 'change_summary') = 0,
  'ALTER TABLE `project_governance_proposals` ADD COLUMN `change_summary` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '''' AFTER `new_value_display`',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
