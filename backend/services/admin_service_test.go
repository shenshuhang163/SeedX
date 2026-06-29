package services

import (
	"strings"
	"testing"
)

func TestAdminDiagnosticsIncludesWorkerStatusRows(t *testing.T) {
	svc := NewAdminService()
	resp, err := svc.GetDiagnostics()
	if err != nil {
		t.Fatalf("GetDiagnostics returned error: %v", err)
	}
	if resp == nil {
		t.Fatal("expected diagnostics response")
	}
	if resp.WorkerStatusRows == nil {
		t.Fatal("workerStatusRows should be initialized")
	}
	if resp.Storage != "unavailable" && resp.Storage != "mysql" {
		t.Fatalf("unexpected storage value: %s", resp.Storage)
	}
}

func TestAdminServiceDoesNotReturnConfigWithoutMySQL(t *testing.T) {
	svc := NewAdminService()
	items, err := svc.ListPlatformConfigs()
	if err == nil {
		t.Fatalf("expected mysql error, got items=%v", items)
	}
	if !strings.Contains(err.Error(), "mysql store unavailable") {
		t.Fatalf("unexpected error: %v", err)
	}
}
