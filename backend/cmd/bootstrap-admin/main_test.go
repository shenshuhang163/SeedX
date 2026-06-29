package main

import (
	"os"
	"testing"

	"github.com/beego/beego/v2/server/web"
)

func TestResolveBootstrapAdminAddress(t *testing.T) {
	restoreEnv := os.Getenv("BOOTSTRAP_ADMIN_ADDRESS")
	restoreConfig := web.AppConfig.DefaultString("bootstrap_admin_address", "")
	t.Cleanup(func() {
		_ = os.Setenv("BOOTSTRAP_ADMIN_ADDRESS", restoreEnv)
		_ = web.AppConfig.Set("bootstrap_admin_address", restoreConfig)
	})

	_ = os.Unsetenv("BOOTSTRAP_ADMIN_ADDRESS")
	_ = web.AppConfig.Set("bootstrap_admin_address", "")
	if _, err := resolveBootstrapAdminAddress(""); err == nil {
		t.Fatal("expected missing address error")
	}
	if _, err := resolveBootstrapAdminAddress("not-an-address"); err == nil {
		t.Fatal("expected invalid explicit address error")
	}
	explicit, err := resolveBootstrapAdminAddress("0x1111111111111111111111111111111111111111")
	if err != nil || explicit != "0x1111111111111111111111111111111111111111" {
		t.Fatalf("explicit address = %q err=%v", explicit, err)
	}

	_ = os.Setenv("BOOTSTRAP_ADMIN_ADDRESS", "0x2222222222222222222222222222222222222222")
	fromEnv, err := resolveBootstrapAdminAddress("")
	if err != nil || fromEnv != "0x2222222222222222222222222222222222222222" {
		t.Fatalf("env address = %q err=%v", fromEnv, err)
	}

	_ = os.Unsetenv("BOOTSTRAP_ADMIN_ADDRESS")
	_ = web.AppConfig.Set("bootstrap_admin_address", "0x3333333333333333333333333333333333333333")
	fromConfig, err := resolveBootstrapAdminAddress("")
	if err != nil || fromConfig != "0x3333333333333333333333333333333333333333" {
		t.Fatalf("config address = %q err=%v", fromConfig, err)
	}
}
