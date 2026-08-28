package services

import "testing"

func TestCanonicalDeploymentMatchesSepolia20260827Patch(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}
	if !matchesCanonicalSepoliaDeployment(deployment) {
		t.Fatal("canonical deployment does not match the Sepolia 20260827 patch")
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

func TestCanonicalDeploymentUsesDerivedEndpointCurveAnchors(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}

	if deployment.Params.CurveModel != "seedx-derived-endpoint-normalized-tanh-v2" ||
		deployment.Params.CurvePointCount != 513 || !deployment.Params.CurveProductionTable ||
		deployment.Params.CurveShoulderIntervals != 510 {
		t.Fatal("canonical deployment does not use the 20260827 patch production curve")
	}
	if deployment.Params.CurveParameters.X1 != "30000000000000000000000000" ||
		deployment.Params.CurveParameters.X2 != "45470513165870116091000250" ||
		deployment.Params.CurveParameters.SRef != "300000000000000000000000000" ||
		deployment.Params.CurveParameters.PRef != "5000" {
		t.Fatal("canonical deployment curve anchors do not match the 20260827 patch")
	}
	if deployment.Params.NodeRaiseTarget != "30000000000" || deployment.Params.MaxNodesPerAddress == 0 {
		t.Fatal("canonical deployment must preserve the fixed raise target and per-wallet node cap")
	}
}

func TestCanonicalDeploymentRequiresPatchProjectsAndLiveStatus(t *testing.T) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		t.Fatal(err)
	}
	if deployment.Status.GraduationsComplete {
		t.Fatal("pending patch must not be reported as graduation-complete")
	}

	tamperedStatus := *deployment
	tamperedStatus.Status.Live = false
	if matchesCanonicalSepoliaDeployment(&tamperedStatus) {
		t.Fatal("non-live patch was accepted")
	}

	tamperedProjects := *deployment
	tamperedProjects.Projects = append([]struct {
		Symbol  string `json:"symbol"`
		Name    string `json:"name"`
		Address string `json:"address"`
	}(nil), deployment.Projects...)
	tamperedProjects.Projects[0].Address = deployment.Contracts.USDGTest
	if matchesCanonicalSepoliaDeployment(&tamperedProjects) {
		t.Fatal("tampered patch project was accepted")
	}
}
