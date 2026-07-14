package services

import (
	"reflect"
	"testing"

	"seedx-launchpad/backend/models"
)

func TestBuildAdminMetadataResolvesCurrentPermissions(t *testing.T) {
	roles := []models.AdminRoleItem{
		{RoleKey: "operator", Permissions: []models.AdminPermissionItem{{PermissionKey: "admin.read"}, {PermissionKey: "project.read"}}},
		{RoleKey: "auditor", Permissions: []models.AdminPermissionItem{{PermissionKey: "admin.read"}, {PermissionKey: "audit.read"}}},
	}
	bindings := []models.AdminRoleBindingItem{{AdminAddress: "0xABC", RoleKey: "auditor"}}

	metadata := buildAdminMetadata("seedx_20260714_9db55ede", "0xABC", roles, bindings)
	if metadata.CurrentAdmin.Address != "0xabc" {
		t.Fatalf("unexpected normalized address: %s", metadata.CurrentAdmin.Address)
	}
	if !reflect.DeepEqual(metadata.CurrentAdmin.RoleKeys, []string{"auditor"}) {
		t.Fatalf("unexpected role keys: %v", metadata.CurrentAdmin.RoleKeys)
	}
	if !reflect.DeepEqual(metadata.CurrentAdmin.PermissionKeys, []string{"admin.read", "audit.read"}) {
		t.Fatalf("unexpected permission keys: %v", metadata.CurrentAdmin.PermissionKeys)
	}
	if len(metadata.AvailablePermissions) != 3 {
		t.Fatalf("expected deduplicated permission catalog, got %d", len(metadata.AvailablePermissions))
	}
}

func TestAdminMetadataPublishesStrictChineseEnums(t *testing.T) {
	metadata := buildAdminMetadata("seedx_20260714_9db55ede", "0xabc", nil, nil)
	foundProjectState := false
	foundTargetStatus := false
	for _, enum := range metadata.Enums {
		switch enum.Key {
		case "projectState":
			foundProjectState = enum.Strict && len(enum.Options) == 5 && enum.Options[0].LabelZh != "" && enum.Options[0].ChangeEffect != ""
		case "adminTargetStatus":
			foundTargetStatus = enum.Strict && len(enum.Options) == 5
		}
	}
	if !foundProjectState || !foundTargetStatus {
		t.Fatalf("required enum catalogs are incomplete: project=%v target=%v", foundProjectState, foundTargetStatus)
	}
}

func TestValidAdminTargetStatus(t *testing.T) {
	for _, value := range []string{"", "normal", "WATCH", "restricted", "blocked"} {
		if !validAdminTargetStatus(value) {
			t.Fatalf("expected valid status %q", value)
		}
	}
	if validAdminTargetStatus("arbitrary") {
		t.Fatal("arbitrary status must be rejected")
	}
}
