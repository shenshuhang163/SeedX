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

	metadata := buildAdminMetadata("seedx_20260715_26360957", "0xABC", roles, bindings)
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
	metadata := buildAdminMetadata("seedx_20260715_26360957", "0xabc", nil, nil)
	foundProjectState := false
	foundTargetStatus := false
	requiredDictionaries := map[string]int{
		"userTransactionType":       14,
		"projectHistoryEventType":   44,
		"operationLedgerAction":     59,
		"feeIncomeType":             16,
		"operationActorRole":        2,
		"recordSource":              2,
		"operationStatus":           3,
		"historyPriceSource":        2,
		"treasuryIncomeSource":      2,
		"platformRevenueRecordType": 3,
		"platformRevenueType":       2,
	}
	for _, enum := range metadata.Enums {
		switch enum.Key {
		case "projectState":
			foundProjectState = enum.Strict && len(enum.Options) == 5 && enum.Options[0].LabelZh != "" && enum.Options[0].ChangeEffect != ""
		case "adminTargetStatus":
			foundTargetStatus = enum.Strict && len(enum.Options) == 5
		}
		if minimum, ok := requiredDictionaries[enum.Key]; ok {
			if !enum.Strict || len(enum.Options) < minimum {
				t.Fatalf("enum %s is incomplete: strict=%v options=%d", enum.Key, enum.Strict, len(enum.Options))
			}
			for _, item := range enum.Options {
				if item.Value == "" || item.LabelZh == "" {
					t.Fatalf("enum %s contains an incomplete option: %+v", enum.Key, item)
				}
				if enum.Key == "userTransactionType" {
					for _, removed := range []string{"deposit", "withdraw", "borrow", "repay"} {
						if item.Value == removed {
							t.Fatalf("removed 815 action %s is still published", removed)
						}
					}
				}
			}
			delete(requiredDictionaries, enum.Key)
		}
	}
	if !foundProjectState || !foundTargetStatus {
		t.Fatalf("required enum catalogs are incomplete: project=%v target=%v", foundProjectState, foundTargetStatus)
	}
	if len(requiredDictionaries) != 0 {
		t.Fatalf("missing admin dictionaries: %v", requiredDictionaries)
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
