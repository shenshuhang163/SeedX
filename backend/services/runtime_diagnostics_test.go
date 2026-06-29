package services

import (
	"testing"

	"github.com/beego/beego/v2/server/web"

	"seedx-launchpad/backend/models"
)

func TestRuntimeConfigStatusTransitions(t *testing.T) {
	if got := RuntimeConfigStatus(nil); got != "ok" {
		t.Fatalf("RuntimeConfigStatus(nil) = %s, want ok", got)
	}

	warnOnly := []models.RuntimeConfigCheck{
		{Name: "mysql.enabled", Status: "warn", Severity: "warning", Message: "mysql required"},
	}
	if got := RuntimeConfigStatus(warnOnly); got != "warning" {
		t.Fatalf("RuntimeConfigStatus(warnOnly) = %s, want warning", got)
	}

	degraded := []models.RuntimeConfigCheck{
		{Name: "chain.platform_contract", Status: "fail", Severity: "error", Message: "missing"},
		{Name: "mysql.enabled", Status: "warn", Severity: "warning", Message: "mysql required"},
	}
	if got := RuntimeConfigStatus(degraded); got != "degraded" {
		t.Fatalf("RuntimeConfigStatus(degraded) = %s, want degraded", got)
	}
}

func TestRuntimeConfigErrorMessagesCollectOnlyErrors(t *testing.T) {
	checks := []models.RuntimeConfigCheck{
		{Name: "mysql.enabled", Status: "warn", Severity: "warning", Message: "mysql required"},
		{Name: "chain.rpc_url", Status: "fail", Severity: "error", Message: "missing rpc url"},
		{Name: "auth.domain", Status: "fail", Severity: "error", Message: "empty"},
	}

	got := RuntimeConfigErrorMessages(checks)
	if len(got) != 2 {
		t.Fatalf("RuntimeConfigErrorMessages returned %d messages, want 2", len(got))
	}
	if got[0] != "chain.rpc_url: missing rpc url" {
		t.Fatalf("first message = %q, want chain.rpc_url: missing rpc url", got[0])
	}
	if got[1] != "auth.domain: empty" {
		t.Fatalf("second message = %q, want auth.domain: empty", got[1])
	}
}

func TestCheckWalletConnectConfigAllowsBackendOnlyDeployment(t *testing.T) {
	restoreStrict, _ := web.AppConfig.String("config_strict_startup")
	restoreProjectID, _ := web.AppConfig.String("walletconnect_project_id")
	restoreRelayURL, _ := web.AppConfig.String("walletconnect_relay_url")
	defer func() {
		_ = web.AppConfig.Set("config_strict_startup", restoreStrict)
		_ = web.AppConfig.Set("walletconnect_project_id", restoreProjectID)
		_ = web.AppConfig.Set("walletconnect_relay_url", restoreRelayURL)
	}()

	_ = web.AppConfig.Set("config_strict_startup", "false")
	_ = web.AppConfig.Set("walletconnect_project_id", "")
	_ = web.AppConfig.Set("walletconnect_relay_url", "wss://relay.walletconnect.com")

	checks := checkWalletConnectConfig()
	if len(checks) != 1 || checks[0].Status != "ok" {
		t.Fatalf("expected optional WalletConnect to be disabled cleanly, got %#v", checks)
	}
}

func TestCheckWalletConnectConfigFailsInStrictModeWhenMissing(t *testing.T) {
	restoreStrict, _ := web.AppConfig.String("config_strict_startup")
	restoreProjectID, _ := web.AppConfig.String("walletconnect_project_id")
	defer func() {
		_ = web.AppConfig.Set("config_strict_startup", restoreStrict)
		_ = web.AppConfig.Set("walletconnect_project_id", restoreProjectID)
	}()

	_ = web.AppConfig.Set("config_strict_startup", "true")
	_ = web.AppConfig.Set("walletconnect_project_id", "")

	checks := checkWalletConnectConfig()
	if len(checks) != 1 || checks[0].Status != "fail" {
		t.Fatalf("expected strict-mode failure when WalletConnect project id is missing, got %#v", checks)
	}
}
