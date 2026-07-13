SET @ddl = IF(
  (SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'platform_configs'
     AND COLUMN_NAME = 'config_key') < 128,
  'ALTER TABLE `platform_configs` MODIFY COLUMN `config_key` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL',
  'SELECT 1'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

INSERT INTO platform_configs (config_key, config_value_json, version, effective_at, created_by)
SELECT
  'points.scale_tier_multiplier.0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4',
  JSON_OBJECT('multiplier', '1'),
  1,
  '1970-01-01 00:00:01.000',
  'migration'
WHERE NOT EXISTS (
  SELECT 1 FROM platform_configs
  WHERE config_key = 'points.scale_tier_multiplier.0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4'
);

INSERT INTO platform_configs (config_key, config_value_json, version, effective_at, created_by)
SELECT
  'points.scale_tier_multiplier.0xcd2aa7726975e19f85c4a04a29ea2c90d911a003655ac0866882809559548f9c',
  JSON_OBJECT('multiplier', '1'),
  1,
  '1970-01-01 00:00:01.000',
  'migration'
WHERE NOT EXISTS (
  SELECT 1 FROM platform_configs
  WHERE config_key = 'points.scale_tier_multiplier.0xcd2aa7726975e19f85c4a04a29ea2c90d911a003655ac0866882809559548f9c'
);
