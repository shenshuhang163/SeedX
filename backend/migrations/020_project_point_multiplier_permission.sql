INSERT INTO admin_permissions (permission_key, description)
VALUES ('points.write', 'Create versioned point multiplier overrides for individual SeedX projects')
ON DUPLICATE KEY UPDATE description = VALUES(description);

INSERT IGNORE INTO admin_role_permissions (role_key, permission_key) VALUES
('super_admin', 'points.write'),
('operator', 'points.write');
