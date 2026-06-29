package services

import "testing"

func TestPointServiceRequiresMySQLForPointsSummary(t *testing.T) {
	svc := NewPointService()
	if _, err := svc.GetUserPoints("0xabcdef0000000000000000000000000000000001"); err == nil {
		t.Fatalf("expected mysql requirement for points summary")
	}
}

func TestPointServiceBindReferrerValidatesAddresses(t *testing.T) {
	svc := NewPointService()
	if _, err := svc.BindReferrer("0xabc", "0xdef", ""); err == nil {
		t.Fatalf("expected invalid address error")
	}
}

func TestPointServiceBindReferrerAcceptsValidDirectAddress(t *testing.T) {
	svc := NewPointService()
	if _, err := svc.BindReferrer(
		"0xAbCdEf0000000000000000000000000000000001",
		"0x0000000000000000000000000000000000000AaA",
		"",
	); err == nil || err.Error() != "mysql store is required to bind referrer" {
		t.Fatalf("expected direct binding to pass validation and require mysql, got %v", err)
	}
}

func TestPointServiceBindReferrerValidatesInviteOnlyRequest(t *testing.T) {
	svc := NewPointService()
	if _, err := svc.BindReferrer("0xabcdef0000000000000000000000000000000001", "", "BAD-CODE!"); err == nil {
		t.Fatalf("expected invalid invite code error")
	}
	if _, err := svc.BindReferrer("0xabcdef0000000000000000000000000000000001", "", "ABCDEFGHJ"); err == nil {
		t.Fatalf("expected mysql requirement for inviteCode binding")
	}
}
