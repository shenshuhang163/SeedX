package services

import (
	"strings"
	"testing"

	"seedx-launchpad/backend/models"
)

func TestGraduationTriggerRequiresIssuerButExecuteRemainsPermissionless(t *testing.T) {
	issuer := "0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92"
	state := &models.OnChainProjectState{ProjectState: "trading", Issuer: issuer}
	if err := validateGraduationTriggerCaller(state, strings.ToLower(issuer)); err != nil {
		t.Fatalf("issuer was rejected: %v", err)
	}
	if err := validateGraduationTriggerCaller(state, "0xb9020fFBb5AeA97483005Db9016A14DB5B255b8a"); err == nil {
		t.Fatal("non-issuer was allowed to trigger graduation")
	}

	method, _, _, err := buildProjectActionCalldata(models.ProjectActionTxParamsRequest{Action: "execute_graduation"})
	if err != nil || method != "executeGraduation" {
		t.Fatalf("permissionless executeGraduation calldata unavailable: method=%s err=%v", method, err)
	}
}
