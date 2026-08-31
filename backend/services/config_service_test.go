package services

import "testing"

func TestCanonicalDeploymentMatchesRobinhoodMainnet20260831Release(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}
	if !matchesCanonicalMainnetDeployment(deployment) {
		t.Fatal("canonical deployment does not match the Robinhood mainnet 20260831 release")
	}
}

func TestCanonicalDeploymentRejectsTamperedAddressOrHash(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}

	tamperedAddress := *deployment
	tamperedAddress.Contracts.SeedXPlatform = deployment.Contracts.StableToken
	if matchesCanonicalMainnetDeployment(&tamperedAddress) {
		t.Fatal("tampered platform address was accepted")
	}

	tamperedHash := *deployment
	tamperedHash.DependencyIntegrity.Permit2CodeHash = deployment.DependencyIntegrity.PoolManagerCodeHash
	if matchesCanonicalMainnetDeployment(&tamperedHash) {
		t.Fatal("tampered Permit2 code hash was accepted")
	}
}

func TestCanonicalDeploymentUsesDerivedEndpointCurveAnchors(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}

	if deployment.Params.CurveModel != "seedx-derived-endpoint-normalized-tanh-v2" ||
		deployment.Params.CurvePointCount != 513 || !deployment.Params.CurveProductionTable ||
		deployment.Params.CurveShoulderIntervals != 510 {
		t.Fatal("canonical deployment does not use the mainnet production curve")
	}
	if deployment.Params.CurveParameters.X1 != "30000000000000000000000000" ||
		deployment.Params.CurveParameters.X2 != "45470513165870116091000250" ||
		deployment.Params.CurveParameters.SRef != "300000000000000000000000000" ||
		deployment.Params.CurveParameters.PRef != "5000" {
		t.Fatal("canonical deployment curve anchors do not match the mainnet release")
	}
	if deployment.Params.NodeRaiseTarget != "30000000000" || deployment.Params.MaxNodesPerAddress == 0 {
		t.Fatal("canonical deployment must preserve the fixed raise target and per-wallet node cap")
	}
}

func TestCanonicalDeploymentRequiresNoPrecreatedProjectsAndAcceptanceStatus(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}
	if !deployment.Status.GraduationsComplete {
		t.Fatal("verified release must be reported as graduation-complete")
	}

	tamperedStatus := *deployment
	tamperedStatus.Status.CallerCompatibilityVerified = false
	if matchesCanonicalMainnetDeployment(&tamperedStatus) {
		t.Fatal("release without caller compatibility verification was accepted")
	}

	tamperedProjects := *deployment
	tamperedProjects.LatestProject = deployment.Contracts.StableToken
	if matchesCanonicalMainnetDeployment(&tamperedProjects) {
		t.Fatal("unexpected pre-created mainnet project was accepted")
	}
}
