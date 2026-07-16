-- Unknown scale tiers use their full 0x-prefixed bytes32 ID as the display fallback.
ALTER TABLE scale_tier_configs
  MODIFY COLUMN tier_name varchar(66) COLLATE utf8mb4_unicode_ci NOT NULL;
