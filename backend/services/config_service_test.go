package services

import "testing"

func TestCanonicalDeploymentMatches20260715Handoff(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}
	if !matchesCanonical20260715Deployment(deployment) {
		t.Fatal("canonical deployment does not match the 20260715 handoff")
	}
}

func TestCanonicalDeploymentRejectsTamperedAddressOrHash(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}

	tamperedAddress := *deployment
	tamperedAddress.Contracts.SeedXPlatform = deployment.Contracts.USDTTest
	if matchesCanonical20260715Deployment(&tamperedAddress) {
		t.Fatal("tampered platform address was accepted")
	}

	tamperedHash := *deployment
	tamperedHash.DependencyIntegrity.Adapter.Permit2CodeHash = deployment.DependencyIntegrity.Adapter.PoolManagerCodeHash
	if matchesCanonical20260715Deployment(&tamperedHash) {
		t.Fatal("tampered Permit2 code hash was accepted")
	}
}
