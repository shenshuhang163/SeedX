package services

import (
	"strings"
	"testing"

	"seedx-launchpad/backend/models"

	"github.com/beego/beego/v2/server/web"
)

func TestAdminPasswordLoginUsesIndustrialConfigNames(t *testing.T) {
	restoreEnabled := web.AppConfig.DefaultString("admin_password_login_enabled", "")
	restoreUser := web.AppConfig.DefaultString("admin_password_login_user", "")
	restorePass := web.AppConfig.DefaultString("admin_password_login_password", "")
	restoreBootstrap := web.AppConfig.DefaultString("bootstrap_admin_address", "")
	t.Cleanup(func() {
		_ = web.AppConfig.Set("admin_password_login_enabled", restoreEnabled)
		_ = web.AppConfig.Set("admin_password_login_user", restoreUser)
		_ = web.AppConfig.Set("admin_password_login_password", restorePass)
		_ = web.AppConfig.Set("bootstrap_admin_address", restoreBootstrap)
	})

	_ = web.AppConfig.Set("admin_password_login_enabled", "true")
	_ = web.AppConfig.Set("admin_password_login_user", "ops")
	_ = web.AppConfig.Set("admin_password_login_password", "industrial-secret")
	_ = web.AppConfig.Set("bootstrap_admin_address", "0x1111111111111111111111111111111111111111")

	resp, err := NewAuthService().AdminPasswordLogin("ops", "industrial-secret")
	if err != nil {
		t.Fatalf("AdminPasswordLogin returned error: %v", err)
	}
	if !strings.EqualFold(resp.Address, "0x1111111111111111111111111111111111111111") {
		t.Fatalf("session owner = %s", resp.Address)
	}
	if resp.Token == "" {
		t.Fatal("expected password login to return a session token")
	}
}

func TestAdminPasswordLoginRejectsUnsafeDefaults(t *testing.T) {
	restoreEnabled := web.AppConfig.DefaultString("admin_password_login_enabled", "")
	restoreUser := web.AppConfig.DefaultString("admin_password_login_user", "")
	restorePass := web.AppConfig.DefaultString("admin_password_login_password", "")
	t.Cleanup(func() {
		_ = web.AppConfig.Set("admin_password_login_enabled", restoreEnabled)
		_ = web.AppConfig.Set("admin_password_login_user", restoreUser)
		_ = web.AppConfig.Set("admin_password_login_password", restorePass)
	})

	_ = web.AppConfig.Set("admin_password_login_enabled", "true")
	_ = web.AppConfig.Set("admin_password_login_user", "admin")
	_ = web.AppConfig.Set("admin_password_login_password", "admin123")

	if _, err := NewAuthService().AdminPasswordLogin("admin", "admin123"); err == nil {
		t.Fatal("expected unsafe default password to be rejected")
	}
}

func TestAdminPermissionRequiresRoleBinding(t *testing.T) {
	restoreBootstrap := web.AppConfig.DefaultString("bootstrap_admin_address", "")
	t.Cleanup(func() {
		_ = web.AppConfig.Set("bootstrap_admin_address", restoreBootstrap)
	})
	_ = web.AppConfig.Set("bootstrap_admin_address", "0x1111111111111111111111111111111111111111")

	service := NewAdminService()
	cases := []struct {
		name       string
		address    string
		permission string
		want       bool
	}{
		{name: "unauthenticated", address: "", permission: "admin.read", want: false},
		{name: "ordinary-user", address: "0x2222222222222222222222222222222222222222", permission: "admin.read", want: false},
		{name: "bootstrap-address-no-role-read", address: "0x1111111111111111111111111111111111111111", permission: "admin.read", want: false},
		{name: "bootstrap-address-no-role-support", address: "0x1111111111111111111111111111111111111111", permission: "support.write", want: false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := service.HasPermission(tc.address, tc.permission); got != tc.want {
				t.Fatalf("HasPermission(%q, %q) = %t, want %t", tc.address, tc.permission, got, tc.want)
			}
		})
	}
}

func TestAdminRoleBindingValidation(t *testing.T) {
	service := NewAdminService()
	if _, err := service.UpsertAdminRoleBinding(AdminRoleBindingRequestForTest("", "super_admin"), "0x1111111111111111111111111111111111111111"); err == nil {
		t.Fatal("expected invalid adminAddress to be rejected")
	}
	if _, err := service.UpsertAdminRoleBinding(AdminRoleBindingRequestForTest("0x2222222222222222222222222222222222222222", ""), "0x1111111111111111111111111111111111111111"); err == nil {
		t.Fatal("expected empty roleKey to be rejected")
	}
	if _, err := service.UpsertAdminRoleBinding(AdminRoleBindingRequestForTest("0x2222222222222222222222222222222222222222", "super_admin"), "0x1111111111111111111111111111111111111111"); err == nil {
		t.Fatal("expected mysql requirement for RBAC writes")
	}
}

func AdminRoleBindingRequestForTest(address string, roleKey string) models.AdminRoleBindingRequest {
	return models.AdminRoleBindingRequest{AdminAddress: address, RoleKey: roleKey}
}
