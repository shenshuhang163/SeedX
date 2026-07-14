-- scaleTierVersion is uint64 on chain; preserve the full range in existing databases.
ALTER TABLE scale_tier_configs
  MODIFY COLUMN version bigint unsigned NOT NULL DEFAULT '1';
