package services

import "testing"

func TestCanonicalDeploymentMatchesSepolia20260815FinalHandoff(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}
	if !matchesCanonicalSepoliaDeployment(deployment) {
		t.Fatal("canonical deployment does not match the Sepolia 20260815 final handoff")
	}
}

func TestCanonicalDeploymentRejectsTamperedAddressOrHash(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}

	tamperedAddress := *deployment
	tamperedAddress.Contracts.SeedXPlatform = deployment.Contracts.USDGTest
	if matchesCanonicalSepoliaDeployment(&tamperedAddress) {
		t.Fatal("tampered platform address was accepted")
	}

	tamperedHash := *deployment
	tamperedHash.DependencyIntegrity.Permit2CodeHash = deployment.DependencyIntegrity.PoolManagerCodeHash
	if matchesCanonicalSepoliaDeployment(&tamperedHash) {
		t.Fatal("tampered Permit2 code hash was accepted")
	}
}

func TestCanonicalDeploymentUsesFinalProductionCurveAnchors(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}

	if deployment.Params.CurveModel != "seedx-absolute-endpoint-normalized-tanh-v1" ||
		deployment.Params.CurvePointCount != 513 || !deployment.Params.CurveProductionTable ||
		deployment.Params.CurveShoulderIntervals != 510 {
		t.Fatal("canonical deployment does not use the finalized 513-point production curve")
	}
	if deployment.Params.CurveParameters.X1 != "30000000000000000000000000" ||
		deployment.Params.CurveParameters.X2 != "60000000000000000000000000" ||
		deployment.Params.CurveParameters.SRef != "300000000000000000000000000" {
		t.Fatal("canonical deployment curve anchors do not match the final handoff")
	}
	if deployment.Params.MaxSingleTradeBps != 10_000 {
		t.Fatal("canonical deployment must preserve the production-table trade-limit sentinel")
	}
}
