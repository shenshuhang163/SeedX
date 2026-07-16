-- Persist the SX-007 Registry, runtime-codehash and fixed-adapter verification result.
ALTER TABLE scale_tier_configs
  ADD COLUMN IF NOT EXISTS curve_code_hash char(66) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '0x0000000000000000000000000000000000000000000000000000000000000000' AFTER curve_points_hash,
  ADD COLUMN IF NOT EXISTS curve_runtime_code_hash char(66) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '0x0000000000000000000000000000000000000000000000000000000000000000' AFTER curve_code_hash,
  ADD COLUMN IF NOT EXISTS curve_factory_created tinyint(1) NOT NULL DEFAULT '0' AFTER curve_runtime_code_hash,
  ADD COLUMN IF NOT EXISTS curve_registered tinyint(1) NOT NULL DEFAULT '0' AFTER curve_factory_created,
  ADD COLUMN IF NOT EXISTS curve_production_table tinyint(1) NOT NULL DEFAULT '0' AFTER curve_registered,
  ADD COLUMN IF NOT EXISTS dependency_integrity_verified tinyint(1) NOT NULL DEFAULT '0' AFTER curve_production_table,
  ADD COLUMN IF NOT EXISTS integrity_snapshot_block bigint unsigned NOT NULL DEFAULT '0' AFTER dependency_integrity_verified;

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
