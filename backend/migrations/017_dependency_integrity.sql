-- Persist Robinhood 20260725 registry and dependency-integrity columns.
-- Every DDL step is guarded because MySQL auto-commits DDL. The migrator pins this
-- file to one connection so session variables and prepared statements are reliable.

SET @seedx_ddl = (
  SELECT IF(
    COUNT(*) > 0,
    'SELECT 1',
    'ALTER TABLE scale_tier_configs ADD COLUMN curve_code_hash char(66) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''0x0000000000000000000000000000000000000000000000000000000000000000'' AFTER curve_points_hash'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'curve_code_hash'
);
PREPARE seedx_stmt FROM @seedx_ddl;
EXECUTE seedx_stmt;
DEALLOCATE PREPARE seedx_stmt;

SET @seedx_ddl = (
  SELECT IF(
    COUNT(*) > 0,
    'SELECT 1',
    'ALTER TABLE scale_tier_configs ADD COLUMN curve_runtime_code_hash char(66) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''0x0000000000000000000000000000000000000000000000000000000000000000'' AFTER curve_code_hash'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'curve_runtime_code_hash'
);
PREPARE seedx_stmt FROM @seedx_ddl;
EXECUTE seedx_stmt;
DEALLOCATE PREPARE seedx_stmt;

SET @seedx_ddl = (
  SELECT IF(
    COUNT(*) > 0,
    'SELECT 1',
    'ALTER TABLE scale_tier_configs ADD COLUMN curve_factory_created tinyint(1) NOT NULL DEFAULT ''0'' AFTER curve_runtime_code_hash'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'curve_factory_created'
);
PREPARE seedx_stmt FROM @seedx_ddl;
EXECUTE seedx_stmt;
DEALLOCATE PREPARE seedx_stmt;

SET @seedx_ddl = (
  SELECT IF(
    COUNT(*) > 0,
    'SELECT 1',
    'ALTER TABLE scale_tier_configs ADD COLUMN curve_registered tinyint(1) NOT NULL DEFAULT ''0'' AFTER curve_factory_created'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'curve_registered'
);
PREPARE seedx_stmt FROM @seedx_ddl;
EXECUTE seedx_stmt;
DEALLOCATE PREPARE seedx_stmt;

SET @seedx_ddl = (
  SELECT IF(
    COUNT(*) > 0,
    'SELECT 1',
    'ALTER TABLE scale_tier_configs ADD COLUMN curve_production_table tinyint(1) NOT NULL DEFAULT ''0'' AFTER curve_registered'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'curve_production_table'
);
PREPARE seedx_stmt FROM @seedx_ddl;
EXECUTE seedx_stmt;
DEALLOCATE PREPARE seedx_stmt;

SET @seedx_ddl = (
  SELECT IF(
    COUNT(*) > 0,
    'SELECT 1',
    'ALTER TABLE scale_tier_configs ADD COLUMN dependency_integrity_verified tinyint(1) NOT NULL DEFAULT ''0'' AFTER curve_production_table'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'dependency_integrity_verified'
);
PREPARE seedx_stmt FROM @seedx_ddl;
EXECUTE seedx_stmt;
DEALLOCATE PREPARE seedx_stmt;

SET @seedx_ddl = (
  SELECT IF(
    COUNT(*) > 0,
    'SELECT 1',
    'ALTER TABLE scale_tier_configs ADD COLUMN integrity_snapshot_block bigint unsigned NOT NULL DEFAULT ''0'' AFTER dependency_integrity_verified'
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'scale_tier_configs' AND column_name = 'integrity_snapshot_block'
);
PREPARE seedx_stmt FROM @seedx_ddl;
EXECUTE seedx_stmt;
DEALLOCATE PREPARE seedx_stmt;

SET @seedx_ddl = (
  SELECT IF(
    COUNT(*) = 1
      AND MAX(character_maximum_length) >= 64
      AND COALESCE(MAX(column_default), '') = 'seedx_sepolia_20260726_1a7f3ee7',
    'SELECT 1',
    'ALTER TABLE projects MODIFY COLUMN protocol_version varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''seedx_sepolia_20260726_1a7f3ee7'''
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'protocol_version'
);
PREPARE seedx_stmt FROM @seedx_ddl;
EXECUTE seedx_stmt;
DEALLOCATE PREPARE seedx_stmt;

UPDATE admin_roles
SET description = 'Full SeedX Robinhood 20260725 administration permissions'
WHERE role_key = 'super_admin';
