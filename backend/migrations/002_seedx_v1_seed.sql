-- SeedX 20260715 (source bundle 26360957) RBAC and deployed BSC testnet scale tiers.

INSERT INTO scale_tier_configs
    (tier_id, tier_name, curve_table_address, graduation_adapter, f_open,
     min_node_count, default_node_count, max_node_count,
     min_node_price, default_node_price, max_node_price, max_node_purchase_bps, node_sale_duration,
     governance_voting_period, governance_timelock, graduation_min_trading_duration,
     graduation_notice, graduation_volume_window, curve_params_hash, curve_points_hash,
     curve_code_hash, curve_runtime_code_hash, curve_factory_created, curve_registered,
     curve_production_table, dependency_integrity_verified, integrity_snapshot_block,
     enabled, version, effective_at, created_by)
VALUES
    ('0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4',
     'standard-debug',
     '0x7B4d8BFc3c16A7c0C144b650A839bC66181D0094',
     '0x91B788BB29d2FA4Aaa008352B08eDfb6165A578D',
     0.001000000000000000, 100, 100, 200,
     100.000000000000000000, 100.000000000000000000, 150.000000000000000000, 10000, 604800,
     300, 60, 600, 300, 1800,
     '0xad52a1baa3ae174936c46811fe41252ae12f6b0a20ec374e6df735d9c4e86c5b',
     '0x930506fc8107dce459fb8e6ac0a83c41602d7e8b6020496b53f4a4cfbba7acf3',
     '0x98ca28d674b29108968ad9530890965e1bf5c8c0a151d97e39ed9cf485d04e5e',
     '0x98ca28d674b29108968ad9530890965e1bf5c8c0a151d97e39ed9cf485d04e5e',
     1, 1, 0, 1, 119291861,
     1, 0, NOW(3), 'seedx-20260715-seed'),
    ('0xcd2aa7726975e19f85c4a04a29ea2c90d911a003655ac0866882809559548f9c',
     'standard-prod-sim',
     '0x465352E31032e54fe4203FBe59ab83B2ca34d299',
     '0x91B788BB29d2FA4Aaa008352B08eDfb6165A578D',
     0.001000000000000000, 100, 100, 200,
     100.000000000000000000, 100.000000000000000000, 150.000000000000000000, 10000, 604800,
     300, 60, 600, 300, 1800,
     '0x84fc393fc1e00c6ae6db4e46ce3355f7999066e7f88e70f0f7fe36a82d566bb9',
     '0x566c311629d4c809645f94f02bbd4ee14f35f90256fab8c12b09f6bfc8d8b115',
     '0xe6a815f2acff3db2e082d9884349542c7cde69adf779e2504740ee94f293e6fe',
     '0xe6a815f2acff3db2e082d9884349542c7cde69adf779e2504740ee94f293e6fe',
     1, 1, 1, 1, 119291861,
     1, 0, NOW(3), 'seedx-20260715-seed')
ON DUPLICATE KEY UPDATE
    tier_name = VALUES(tier_name),
    curve_table_address = VALUES(curve_table_address),
    graduation_adapter = VALUES(graduation_adapter),
    f_open = VALUES(f_open),
    min_node_count = VALUES(min_node_count),
    default_node_count = VALUES(default_node_count),
    max_node_count = VALUES(max_node_count),
    min_node_price = VALUES(min_node_price),
    default_node_price = VALUES(default_node_price),
    max_node_price = VALUES(max_node_price),
    max_node_purchase_bps = VALUES(max_node_purchase_bps),
    node_sale_duration = VALUES(node_sale_duration),
    governance_voting_period = VALUES(governance_voting_period),
    governance_timelock = VALUES(governance_timelock),
    graduation_min_trading_duration = VALUES(graduation_min_trading_duration),
    graduation_notice = VALUES(graduation_notice),
    graduation_volume_window = VALUES(graduation_volume_window),
    curve_params_hash = VALUES(curve_params_hash),
    curve_points_hash = VALUES(curve_points_hash),
    curve_code_hash = VALUES(curve_code_hash),
    curve_runtime_code_hash = VALUES(curve_runtime_code_hash),
    curve_factory_created = VALUES(curve_factory_created),
    curve_registered = VALUES(curve_registered),
    curve_production_table = VALUES(curve_production_table),
    dependency_integrity_verified = VALUES(dependency_integrity_verified),
    integrity_snapshot_block = VALUES(integrity_snapshot_block),
    enabled = VALUES(enabled);

INSERT INTO admin_roles (role_key, role_name, description) VALUES
('super_admin', 'Super Admin', 'Full SeedX 20260715 administration permissions'),
('operator', 'Operator', 'Project, indexer and configuration operations'),
('support_agent', 'Support Agent', 'Support conversations and member lookup'),
('auditor', 'Auditor', 'Read-only diagnostics and audit access')
ON DUPLICATE KEY UPDATE role_name = VALUES(role_name), description = VALUES(description);

INSERT INTO admin_permissions (permission_key, description) VALUES
('admin.read', 'Read admin dashboard and diagnostics'),
('admin.write', 'Write chain-offline operational configuration'),
('admin.rbac.write', 'Grant and revoke administration roles'),
('project.read', 'Read project administrative views'),
('member.read', 'Read member administrative views'),
('support.read', 'Read support conversations'),
('support.write', 'Reply, assign and update support conversations'),
('audit.read', 'Read audit logs'),
('treasury.read', 'Read treasury and platform income records')
ON DUPLICATE KEY UPDATE description = VALUES(description);

INSERT INTO admin_role_permissions (role_key, permission_key) VALUES
('super_admin', 'admin.read'), ('super_admin', 'admin.write'), ('super_admin', 'admin.rbac.write'),
('super_admin', 'project.read'), ('super_admin', 'member.read'),
('super_admin', 'support.read'), ('super_admin', 'support.write'),
('super_admin', 'audit.read'), ('super_admin', 'treasury.read'),
('operator', 'admin.read'), ('operator', 'admin.write'),
('operator', 'project.read'), ('operator', 'member.read'),
('operator', 'audit.read'), ('operator', 'treasury.read'),
('support_agent', 'admin.read'), ('support_agent', 'member.read'),
('support_agent', 'support.read'), ('support_agent', 'support.write'),
('auditor', 'admin.read'), ('auditor', 'project.read'),
('auditor', 'member.read'), ('auditor', 'support.read'),
('auditor', 'audit.read'), ('auditor', 'treasury.read')
ON DUPLICATE KEY UPDATE permission_key = VALUES(permission_key);
