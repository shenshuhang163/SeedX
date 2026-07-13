SET @checkpoint_hash_sql = IF(
  (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'indexer_checkpoints'
     AND COLUMN_NAME = 'last_scanned_block_hash') = 0,
  'ALTER TABLE `indexer_checkpoints` ADD COLUMN `last_scanned_block_hash` char(66) DEFAULT NULL AFTER `last_scanned_block`',
  'SELECT 1'
);
PREPARE checkpoint_hash_stmt FROM @checkpoint_hash_sql;
EXECUTE checkpoint_hash_stmt;
DEALLOCATE PREPARE checkpoint_hash_stmt;
