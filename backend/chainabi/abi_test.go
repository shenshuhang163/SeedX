package chainabi

import "testing"

func TestSeedX20260713ABIShape(t *testing.T) {
	platform, err := Platform()
	if err != nil {
		t.Fatal(err)
	}
	createProject, ok := platform.Methods["createProject"]
	if !ok || len(createProject.Inputs) != 1 {
		t.Fatalf("createProject ABI mismatch: found=%v inputs=%d", ok, len(createProject.Inputs))
	}
	params := createProject.Inputs[0].Type.TupleRawNames
	if len(params) != 20 {
		t.Fatalf("CreateProjectParams components=%d want=20", len(params))
	}
	for _, name := range params {
		if name == "nodeSaleDuration" {
			t.Fatal("CreateProjectParams must not contain nodeSaleDuration")
		}
	}

	scaleTiers, ok := platform.Methods["scaleTiers"]
	if !ok {
		t.Fatal("scaleTiers getter missing")
	}
	if len(scaleTiers.Outputs) != 19 {
		t.Fatalf("scaleTiers outputs=%d want=19", len(scaleTiers.Outputs))
	}
	if scaleTiers.Outputs[10].Name != "nodeSaleDuration" {
		t.Fatalf("scaleTiers output[10]=%q want=nodeSaleDuration", scaleTiers.Outputs[10].Name)
	}
	if scaleTiers.Outputs[17].Name != "curvePointsHash" {
		t.Fatalf("scaleTiers output[17]=%q want=curvePointsHash", scaleTiers.Outputs[17].Name)
	}

	project, err := Project()
	if err != nil {
		t.Fatal(err)
	}
	executeGraduation, ok := project.Methods["executeGraduation"]
	if !ok {
		t.Fatal("executeGraduation missing")
	}
	if len(executeGraduation.Inputs) != 0 {
		t.Fatalf("executeGraduation inputs=%d want=0", len(executeGraduation.Inputs))
	}
	pledgeBuy, ok := project.Methods["pledgeBuy"]
	if !ok || len(pledgeBuy.Inputs) != 3 || pledgeBuy.Inputs[2].Name != "maxUserPay" {
		t.Fatalf("pledgeBuy must be pledgeBuy(uint256,uint256,uint256 maxUserPay)")
	}
	if _, ok := project.Methods["claimAltToken"]; !ok {
		t.Fatal("claimAltToken missing")
	}
	if _, ok := project.Methods["pledgeCostBasis"]; !ok {
		t.Fatal("pledgeCostBasis missing")
	}
	if _, ok := project.Methods["proposalSnapshotNodeEpoch"]; !ok {
		t.Fatal("proposalSnapshotNodeEpoch missing")
	}

	multisig, err := Multisig()
	if err != nil {
		t.Fatal(err)
	}
	transactions := multisig.Methods["transactions"]
	if len(transactions.Outputs) != 7 || transactions.Outputs[4].Name != "configVersion" {
		t.Fatalf("multisig transactions outputs do not include configVersion: %+v", transactions.Outputs)
	}
	if _, ok := multisig.Methods["replaceSigner"]; !ok {
		t.Fatal("replaceSigner missing")
	}

	adapter, err := GraduationAdapter()
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := adapter.Events["InfinityGraduated"]; !ok {
		t.Fatal("InfinityGraduated event missing")
	}
	if outputs := adapter.Methods["positions"].Outputs; len(outputs) != 8 || outputs[7].Name != "stableDust" {
		t.Fatalf("adapter positions must expose stableDust")
	}
	curve, err := Curve()
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := curve.Methods["pointsHash"]; !ok {
		t.Fatal("curve pointsHash missing")
	}
	if _, err := InfinityHook(); err != nil {
		t.Fatalf("Infinity Hook ABI invalid: %v", err)
	}
}
