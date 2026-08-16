package services

import (
	"testing"

	"seedx-launchpad/backend/models"
)

func TestValidatePointMultiplierConfig(t *testing.T) {
	tierID := "0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4"
	key := models.PointMultiplierConfigPrefix + tierID
	if err := validatePointMultiplierConfig(key, `{"multiplier":"1.5"}`); err != nil {
		t.Fatalf("valid point multiplier rejected: %v", err)
	}
	for _, value := range []string{`{"multiplier":"0"}`, `{"multiplier":"-1"}`, `{"multiplier":"bad"}`, `{}`} {
		if err := validatePointMultiplierConfig(key, value); err == nil {
			t.Fatalf("invalid multiplier accepted: %s", value)
		}
	}
	if err := validatePointMultiplierConfig("unrelated.config", `{}`); err != nil {
		t.Fatalf("unrelated config must not use point multiplier validation: %v", err)
	}
}

func TestPointMultiplierConfigKeyIsCaseInsensitiveAtValidation(t *testing.T) {
	tierID := "0x8BA13E97C182DDED16B38DCA767CB7EEC95ABF53928BB8E0159C1D24EA7B18E4"
	if err := validatePointMultiplierConfig(models.PointMultiplierConfigPrefix+tierID, `{"multiplier":"2"}`); err != nil {
		t.Fatalf("uppercase bytes32 tier id rejected: %v", err)
	}
}

func TestValidateProjectPointMultiplierConfig(t *testing.T) {
	projectAddress := "0x7DAD51EE31040DA59A7FE5FF60B3E8FD499D1D31"
	key := models.ProjectPointMultiplierConfigPrefix + projectAddress
	if err := validatePointMultiplierConfig(key, `{"multiplier":"1.25"}`); err != nil {
		t.Fatalf("valid project multiplier rejected: %v", err)
	}
	want := models.ProjectPointMultiplierConfigPrefix + "0x7dad51ee31040da59a7fe5ff60b3e8fd499d1d31"
	if got := normalizePointMultiplierConfigKey(key); got != want {
		t.Fatalf("normalized project config key = %s, want %s", got, want)
	}
	if err := validatePointMultiplierConfig(models.ProjectPointMultiplierConfigPrefix+"0x1234", `{"multiplier":"1"}`); err == nil {
		t.Fatal("invalid project address suffix accepted")
	}
}
