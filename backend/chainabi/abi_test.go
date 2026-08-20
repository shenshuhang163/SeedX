package chainabi

import "testing"

func TestSeedX20260815FinalABIShape(t *testing.T) {
	platform, err := Platform()
	if err != nil {
		t.Fatal(err)
	}
	createProject, ok := platform.Methods["createProject"]
	if !ok || len(createProject.Inputs) != 1 {
		t.Fatalf("createProject ABI mismatch: found=%v inputs=%d", ok, len(createProject.Inputs))
	}
	params := createProject.Inputs[0].Type.TupleRawNames
	if len(params) != 23 {
		t.Fatalf("CreateProjectParams components=%d want=23", len(params))
	}
	for _, name := range params {
		if name == "nodeSaleDuration" {
			t.Fatal("CreateProjectParams must not contain nodeSaleDuration")
		}
	}
	for index, name := range []string{"maxCreationFee", "expectedTierVersion", "deadline"} {
		if params[20+index] != name {
			t.Fatalf("CreateProjectParams component[%d]=%q want=%q", 20+index, params[20+index], name)
		}
	}
	if _, ok := platform.Methods["scaleTierVersion"]; !ok {
		t.Fatal("scaleTierVersion getter missing")
	}
	if _, ok := platform.Events["ScaleTierVersionUpdated"]; !ok {
		t.Fatal("ScaleTierVersionUpdated event missing")
	}
	for _, name := range []string{"curveRegistry", "trustedGraduationAdapter", "trustedGraduationAdapterCodeHash", "curveCodeHashByTier"} {
		if _, ok := platform.Methods[name]; !ok {
			t.Fatalf("platform dependency-integrity getter %s missing", name)
		}
	}
	if len(platform.Constructor.Inputs) != 14 {
		t.Fatalf("platform constructor inputs=%d want=14", len(platform.Constructor.Inputs))
	}
	for _, name := range []string{"stableDecimals", "stableUnit", "graduationVenue"} {
		if _, ok := platform.Methods[name]; !ok {
			t.Fatalf("platform getter %s missing", name)
		}
	}
	for _, name := range []string{"ContractCaller", "CreationFeeSlippage", "LaunchNotFeasible", "ScaleTierChanged", "StableTransferMismatch", "TransactionExpired"} {
		if _, ok := platform.Errors[name]; !ok {
			t.Fatalf("platform error %s missing", name)
		}
	}

	scaleTiers, ok := platform.Methods["scaleTiers"]
	if !ok {
		t.Fatal("scaleTiers getter missing")
	}
	if len(scaleTiers.Outputs) != 20 {
		t.Fatalf("scaleTiers outputs=%d want=20", len(scaleTiers.Outputs))
	}
	// maxNodePurchaseBps / maxSingleTradeBps were removed from the tier along with the
	// per-trade cap; nodeSaleDuration now follows the fee fields directly.
	for _, removed := range []string{"maxNodePurchaseBps", "maxSingleTradeBps"} {
		for _, out := range scaleTiers.Outputs {
			if out.Name == removed {
				t.Fatalf("scale tier still exposes removed field %s", removed)
			}
		}
	}
	// Assert by name, not by index: the tier tuple has already shifted twice (maxNodePurchaseBps
	// and maxSingleTradeBps were removed), and index-based checks fail in a cascade that hides
	// which field actually changed.
	tierFields := make(map[string]int, len(scaleTiers.Outputs))
	for i, out := range scaleTiers.Outputs {
		tierFields[out.Name] = i
	}
	for _, required := range []string{
		"nodeSaleDuration", "nodeVestingCliffDuration", "nodeVestingTotalDuration",
		"governanceVotingPeriod", "governanceTimelock", "curveTable", "curveParamsHash",
		"curvePointsHash",
	} {
		if _, ok := tierFields[required]; !ok {
			t.Fatalf("scale tier is missing %s", required)
		}
	}
	if tierFields["nodeVestingCliffDuration"] >= tierFields["nodeVestingTotalDuration"] {
		t.Fatal("scaleTiers vesting durations are out of order")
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
	if got := "0x" + stringHex(executeGraduation.ID); got != "0x30e033fe" {
		t.Fatalf("executeGraduation selector=%s", got)
	}
	if buy, ok := project.Methods["buy"]; !ok || "0x"+stringHex(buy.ID) != "0xd6febde8" {
		t.Fatal("buy(uint256,uint256) selector mismatch")
	}
	pledgeBuy, ok := project.Methods["pledgeBuy"]
	if !ok || len(pledgeBuy.Inputs) != 3 || pledgeBuy.Inputs[2].Name != "maxUserPay" {
		t.Fatalf("pledgeBuy must be pledgeBuy(uint256,uint256,uint256 maxUserPay)")
	}
	if _, ok := project.Methods["claimAltToken"]; !ok {
		t.Fatal("claimAltToken missing")
	}
	if outputs := project.Methods["pledgePosition"].Outputs; len(outputs) != 3 {
		t.Fatal("pledgePosition aggregate getter missing")
	}
	// The per-trade cap was removed, so tradeAndVestingConfig became vestingConfig and dropped
	// maxSingleTradeBps; only the two vesting durations remain.
	if outputs := project.Methods["vestingConfig"].Outputs; len(outputs) != 2 {
		t.Fatal("vestingConfig getter missing")
	}
	for _, removed := range []string{"pledgedAmount", "pledgeDebt", "pledgeCostBasis", "accFeePerNode", "claimableNodeFees", "tradeAndVestingConfig", "maxSingleBuy", "maxNodePurchaseBps"} {
		if _, ok := project.Methods[removed]; ok {
			t.Fatalf("removed legacy getter %s is still present", removed)
		}
	}
	if _, ok := project.Methods["zeroCostBalance"]; !ok {
		t.Fatal("zeroCostBalance getter missing")
	}
	if _, ok := project.Methods["proposalSnapshotNodeEpoch"]; !ok {
		t.Fatal("proposalSnapshotNodeEpoch missing")
	}
	if invariant, ok := project.Errors["InvariantViolation"]; !ok || len(invariant.Inputs) != 1 || invariant.Inputs[0].Type.String() != "uint8" {
		t.Fatal("InvariantViolation(uint8) missing")
	}
	if _, ok := project.Errors["AltTokenTransferMismatch"]; !ok {
		t.Fatal("AltTokenTransferMismatch missing")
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
	if _, ok := adapter.Events["UniswapV4Graduated"]; !ok {
		t.Fatal("UniswapV4Graduated event missing")
	}
	if outputs := adapter.Methods["positions"].Outputs; len(outputs) != 8 || outputs[7].Name != "stableDust" {
		t.Fatalf("adapter positions must expose stableDust")
	}
	if outputs := adapter.Methods["dependencyCodeHashes"].Outputs; len(outputs) != 3 {
		t.Fatalf("adapter dependencyCodeHashes outputs=%d want=3", len(outputs))
	}
	registry, err := Registry()
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"factoryCreated", "isRegistered", "registrations", "tableByCommitment", "createProductionCurve", "registerProductionCurve"} {
		if _, ok := registry.Methods[name]; !ok {
			t.Fatalf("registry method %s missing", name)
		}
	}
	curve, err := Curve()
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"pointsHash", "pointCount", "finalized", "appendPoints", "finalize"} {
		if _, ok := curve.Methods[name]; !ok {
			t.Fatalf("chunked curve method %s missing", name)
		}
	}
	if _, ok := project.Errors["Unauthorized"]; !ok {
		t.Fatal("project Unauthorized error missing")
	}
	if _, err := UniswapV4Hook(); err != nil {
		t.Fatalf("Uniswap v4 hook ABI invalid: %v", err)
	}
}

func stringHex(value []byte) string {
	const digits = "0123456789abcdef"
	encoded := make([]byte, len(value)*2)
	for index, item := range value {
		encoded[index*2] = digits[item>>4]
		encoded[index*2+1] = digits[item&0x0f]
	}
	return string(encoded)
}
