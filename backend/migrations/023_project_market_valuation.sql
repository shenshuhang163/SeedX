-- Deterministic circulating/locked/total valuation based on one chain snapshot.
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'project_metrics' AND column_name = 'market_price') = 0,
  'ALTER TABLE project_metrics ADD COLUMN market_price decimal(36,18) NOT NULL DEFAULT 0 AFTER p', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'project_metrics' AND column_name = 'market_price_source') = 0,
  'ALTER TABLE project_metrics ADD COLUMN market_price_source varchar(40) NOT NULL DEFAULT ''unavailable'' AFTER market_price', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'project_metrics' AND column_name = 'market_price_live') = 0,
  'ALTER TABLE project_metrics ADD COLUMN market_price_live tinyint(1) NOT NULL DEFAULT 0 AFTER market_price_source', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'project_metrics' AND column_name = 'locked_market_cap') = 0,
  'ALTER TABLE project_metrics ADD COLUMN locked_market_cap decimal(36,18) NOT NULL DEFAULT 0 AFTER circulating_market_cap', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'project_metrics' AND column_name = 'total_market_cap') = 0,
  'ALTER TABLE project_metrics ADD COLUMN total_market_cap decimal(36,18) NOT NULL DEFAULT 0 AFTER locked_market_cap', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'project_metrics' AND column_name = 'circulating_market_cap_pct') = 0,
  'ALTER TABLE project_metrics ADD COLUMN circulating_market_cap_pct decimal(12,6) NOT NULL DEFAULT 0 AFTER total_market_cap', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'project_metrics' AND column_name = 'locked_market_cap_pct') = 0,
  'ALTER TABLE project_metrics ADD COLUMN locked_market_cap_pct decimal(12,6) NOT NULL DEFAULT 0 AFTER circulating_market_cap_pct', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'project_onchain_snapshots' AND column_name = 'market_price') = 0,
  'ALTER TABLE project_onchain_snapshots ADD COLUMN market_price decimal(36,18) NOT NULL DEFAULT 0 AFTER current_price', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'project_onchain_snapshots' AND column_name = 'market_price_source') = 0,
  'ALTER TABLE project_onchain_snapshots ADD COLUMN market_price_source varchar(40) NOT NULL DEFAULT ''unavailable'' AFTER market_price', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'project_onchain_snapshots' AND column_name = 'market_price_live') = 0,
  'ALTER TABLE project_onchain_snapshots ADD COLUMN market_price_live tinyint(1) NOT NULL DEFAULT 0 AFTER market_price_source', 'SELECT 1');
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
