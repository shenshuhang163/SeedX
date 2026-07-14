INSERT INTO admin_permissions (permission_key, description)
VALUES ('admin.rbac.write', 'Grant and revoke administration roles')
ON DUPLICATE KEY UPDATE description = VALUES(description);

INSERT INTO admin_role_permissions (role_key, permission_key)
VALUES ('super_admin', 'admin.rbac.write')
ON DUPLICATE KEY UPDATE permission_key = VALUES(permission_key);
