package repositories

import "testing"

func TestGenerateInviteCodeUsesIndustrialFormat(t *testing.T) {
	for i := 0; i < 100; i++ {
		code, err := GenerateInviteCode()
		if err != nil {
			t.Fatalf("GenerateInviteCode returned error: %v", err)
		}
		if !ValidInviteCode(code) {
			t.Fatalf("generated invalid invite code: %q", code)
		}
		if len(code) != InviteCodeLength {
			t.Fatalf("code length = %d, want %d", len(code), InviteCodeLength)
		}
	}
}

func TestValidInviteCodeRejectsAmbiguousCharacters(t *testing.T) {
	for _, code := range []string{"ABCDEF0HJ", "ABCDEF1HJ", "ABCDEFOHJ", "ABCDEFIHJ", "SHORT", "TOOLONGCODE"} {
		if ValidInviteCode(code) {
			t.Fatalf("expected %q to be rejected", code)
		}
	}
}

func TestNormalizeInviteCode(t *testing.T) {
	if got := NormalizeInviteCode(" abcdefghj "); got != "ABCDEFGHJ" {
		t.Fatalf("NormalizeInviteCode = %q", got)
	}
}
