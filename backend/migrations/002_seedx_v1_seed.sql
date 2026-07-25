-- SeedX Robinhood 20260725 clean-database baseline.
-- Scale tiers are not seeded from a stale deployment. The indexer reconstructs
-- the only authoritative tier from ScaleTierUpdated at block 93176872.

INSERT INTO admin_roles (role_key, role_name, description) VALUES
('super_admin', 'Super Admin', 'Full SeedX Robinhood 20260725 administration permissions'),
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
