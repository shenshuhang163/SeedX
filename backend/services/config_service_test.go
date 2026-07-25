package services

import "testing"

func TestCanonicalDeploymentMatchesRobinhood20260725Handoff(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}
	if !matchesCanonicalRobinhoodDeployment(deployment) {
		t.Fatal("canonical deployment does not match the Robinhood 20260725 handoff")
	}
}

func TestCanonicalDeploymentRejectsTamperedAddressOrHash(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}

	tamperedAddress := *deployment
	tamperedAddress.Contracts.SeedXPlatform = deployment.Contracts.USDGTest
	if matchesCanonicalRobinhoodDeployment(&tamperedAddress) {
		t.Fatal("tampered platform address was accepted")
	}

	tamperedHash := *deployment
	tamperedHash.DependencyIntegrity.Permit2CodeHash = deployment.DependencyIntegrity.PoolManagerCodeHash
	if matchesCanonicalRobinhoodDeployment(&tamperedHash) {
		t.Fatal("tampered Permit2 code hash was accepted")
	}
}
