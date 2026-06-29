-- SeedX 0627 RBAC and the deployed BSC testnet scale tier.

INSERT INTO scale_tier_configs
    (tier_id, tier_name, curve_table_address, graduation_adapter, f_open,
     min_node_count, default_node_count, max_node_count,
     min_node_price, default_node_price, max_node_price, max_node_purchase_bps,
     governance_voting_period, governance_timelock, graduation_min_trading_duration,
     graduation_notice, graduation_volume_window, curve_params_hash,
     enabled, version, effective_at, created_by)
VALUES
    ('0xcd2aa7726975e19f85c4a04a29ea2c90d911a003655ac0866882809559548f9c',
     'standard-prod-sim',
     '0x44e66665D5ba73CB3DA2b814B39b02A415D7C4AB',
     '0x589a00979A686685FDF725aE99C1dbC0cf36b32b',
     0.001000000000000000, 100, 100, 200,
     100.000000000000000000, 100.000000000000000000, 150.000000000000000000, 10000,
     300, 60, 600, 300, 1800,
     '0x35e72e143005101464557a5af37b52ce9902392d2a2ea4abf8ac65e4f97871ca',
     1, 1, NOW(3), 'seedx-0627-seed')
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
    governance_voting_period = VALUES(governance_voting_period),
    governance_timelock = VALUES(governance_timelock),
    graduation_min_trading_duration = VALUES(graduation_min_trading_duration),
    graduation_notice = VALUES(graduation_notice),
    graduation_volume_window = VALUES(graduation_volume_window),
    curve_params_hash = VALUES(curve_params_hash),
    enabled = VALUES(enabled);

INSERT INTO admin_roles (role_key, role_name, description) VALUES
('super_admin', 'Super Admin', 'Full SeedX 0627 administration permissions'),
('operator', 'Operator', 'Project, indexer and configuration operations'),
('support_agent', 'Support Agent', 'Support conversations and member lookup'),
('auditor', 'Auditor', 'Read-only diagnostics and audit access')
ON DUPLICATE KEY UPDATE role_name = VALUES(role_name), description = VALUES(description);

INSERT INTO admin_permissions (permission_key, description) VALUES
('admin.read', 'Read admin dashboard and diagnostics'),
('admin.write', 'Write chain-offline operational configuration'),
('project.read', 'Read project administrative views'),
('member.read', 'Read member administrative views'),
('support.read', 'Read support conversations'),
('support.write', 'Reply, assign and update support conversations'),
('audit.read', 'Read audit logs'),
('treasury.read', 'Read treasury and platform income records')
ON DUPLICATE KEY UPDATE description = VALUES(description);

INSERT INTO admin_role_permissions (role_key, permission_key) VALUES
('super_admin', 'admin.read'), ('super_admin', 'admin.write'),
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
