package services

import "testing"

func TestCanonicalDeploymentMatchesSepolia20260726Handoff(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}
	if !matchesCanonicalSepoliaDeployment(deployment) {
		t.Fatal("canonical deployment does not match the Sepolia 20260726 handoff")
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
