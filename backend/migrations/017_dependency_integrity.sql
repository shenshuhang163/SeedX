-- Persist the SX-007 Registry, runtime-codehash and fixed-adapter verification result.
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
      AND COALESCE(MAX(column_default), '') = 'seedx_20260715_26360957',
    'SELECT 1',
    'ALTER TABLE projects MODIFY COLUMN protocol_version varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''seedx_20260715_26360957'''
  )
  FROM information_schema.columns
  WHERE table_schema = DATABASE() AND table_name = 'projects' AND column_name = 'protocol_version'
);
PREPARE seedx_stmt FROM @seedx_ddl;
EXECUTE seedx_stmt;
DEALLOCATE PREPARE seedx_stmt;

UPDATE scale_tier_configs
SET curve_table_address = '0x7B4d8BFc3c16A7c0C144b650A839bC66181D0094',
    graduation_adapter = '0x91B788BB29d2FA4Aaa008352B08eDfb6165A578D',
    curve_code_hash = '0x98ca28d674b29108968ad9530890965e1bf5c8c0a151d97e39ed9cf485d04e5e',
    curve_runtime_code_hash = '0x98ca28d674b29108968ad9530890965e1bf5c8c0a151d97e39ed9cf485d04e5e',
    curve_factory_created = 1,
    curve_registered = 1,
    curve_production_table = 0,
    dependency_integrity_verified = 1,
    integrity_snapshot_block = 119291861,
    created_by = 'seedx-20260715-migration'
WHERE tier_id = '0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4'
  AND created_by <> 'chain-indexer';

UPDATE scale_tier_configs
SET curve_table_address = '0x465352E31032e54fe4203FBe59ab83B2ca34d299',
    graduation_adapter = '0x91B788BB29d2FA4Aaa008352B08eDfb6165A578D',
    curve_code_hash = '0xe6a815f2acff3db2e082d9884349542c7cde69adf779e2504740ee94f293e6fe',
    curve_runtime_code_hash = '0xe6a815f2acff3db2e082d9884349542c7cde69adf779e2504740ee94f293e6fe',
    curve_factory_created = 1,
    curve_registered = 1,
    curve_production_table = 1,
    dependency_integrity_verified = 1,
    integrity_snapshot_block = 119291861,
    created_by = 'seedx-20260715-migration'
WHERE tier_id = '0xcd2aa7726975e19f85c4a04a29ea2c90d911a003655ac0866882809559548f9c'
  AND created_by <> 'chain-indexer';

UPDATE admin_roles
SET description = 'Full SeedX 20260715 administration permissions'
WHERE role_key = 'super_admin';
