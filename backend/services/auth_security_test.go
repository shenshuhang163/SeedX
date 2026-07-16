package services

import (
	"testing"
	"time"

	"seedx-launchpad/backend/models"

	"github.com/beego/beego/v2/server/web"
)

func TestAuthSessionTTLsAreFinite(t *testing.T) {
	if userSessionTTL != 12*time.Hour {
		t.Fatalf("userSessionTTL = %s, want 12h", userSessionTTL)
	}
	if adminSessionTTL != 30*time.Minute {
		t.Fatalf("adminSessionTTL = %s, want 30m", adminSessionTTL)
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
