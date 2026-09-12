package chainabi

import "testing"

func TestSeedX20260822ABIShape(t *testing.T) {
	platform, err := Platform()
	if err != nil {
		t.Fatal(err)
	}
	createProject, ok := platform.Methods["createProject"]
	if !ok || len(createProject.Inputs) != 1 {
		t.Fatalf("createProject ABI mismatch: found=%v inputs=%d", ok, len(createProject.Inputs))
	}
	params := createProject.Inputs[0].Type.TupleRawNames
	if len(params) != 16 {
		t.Fatalf("CreateProjectParams components=%d want=16", len(params))
	}
	for _, name := range params {
		if name == "nodeSaleDuration" || name == "maxSingleBuy" {
			t.Fatalf("CreateProjectParams must not contain %s", name)
		}
	}
	if params[5] != "maxNodesPerAddress" {
		t.Fatalf("CreateProjectParams component[5]=%q want=maxNodesPerAddress", params[5])
	}
	for index, name := range []string{"maxCreationFee", "expectedTierVersion", "deadline"} {
		if params[13+index] != name {
			t.Fatalf("CreateProjectParams component[%d]=%q want=%q", 13+index, params[13+index], name)
		}
	}
	for _, removed := range []string{"buyFeeRate", "sellFeeRate", "profitTaxRate", "feeFloorBps", "feePlatformBps", "taxFloorBps", "taxPlatformBps"} {
		for _, name := range params {
			if name == removed {
				t.Fatalf("CreateProjectParams must not contain %s", removed)
			}
		}
	}
	for _, name := range []string{"tierEconomicPolicy", "setTierEconomicPolicy", "tierDistributionPolicy", "setTierDistributionPolicy"} {
		if _, ok := platform.Methods[name]; !ok {
			t.Fatalf("platform method %s missing", name)
		}
	}
	if _, ok := platform.Methods["scaleTierVersion"]; !ok {
		t.Fatal("scaleTierVersion getter missing")
	}
	if _, ok := platform.Events["ScaleTierVersionUpdated"]; !ok {
		t.Fatal("ScaleTierVersionUpdated event missing")
	}
	if _, ok := platform.Events["TierDistributionPolicyUpdated"]; !ok {
		t.Fatal("TierDistributionPolicyUpdated event missing")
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
	if len(scaleTiers.Outputs) != 21 {
		t.Fatalf("scaleTiers outputs=%d want=21", len(scaleTiers.Outputs))
	}
	if scaleTiers.Outputs[9].Name != "nodeSaleDuration" {
		t.Fatalf("scaleTiers nodeSaleDuration is out of order")
	}
	if scaleTiers.Outputs[10].Name != "nodeVestingCliffDuration" || scaleTiers.Outputs[11].Name != "nodeVestingTotalDuration" || scaleTiers.Outputs[17].Name != "graduationTurnoverThresholdBps" || scaleTiers.Outputs[19].Name != "curvePointsHash" {
		t.Fatalf("scaleTiers vesting/integrity fields are out of order")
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
	if outputs := project.Methods["vestingConfig"].Outputs; len(outputs) != 2 {
		t.Fatal("vestingConfig getter missing")
	}
	graduationConfig, ok := project.Methods["graduationConfig"]
	if !ok || len(graduationConfig.Outputs) != 4 || graduationConfig.Outputs[3].Name != "turnoverThresholdBps" {
		t.Fatal("graduationConfig aggregate getter missing")
	}
	for _, removed := range []string{"maxSingleBuy", "maxSingleTradeBps", "maxNodePurchaseBps", "tradeAndVestingConfig"} {
		if _, ok := project.Methods[removed]; ok {
			t.Fatalf("removed project getter %s is still present", removed)
		}
	}
	for _, name := range []string{"maxNodesPerAddress", "nodeSoldBy"} {
		if _, ok := project.Methods[name]; !ok {
			t.Fatalf("project getter %s missing", name)
		}
	}
	for _, name := range []string{"floorAllocationBps", "ratchetThresholdBps", "taxPolicy"} {
		if _, ok := project.Methods[name]; !ok {
			t.Fatalf("project getter %s missing", name)
		}
	}
	for _, removed := range []string{"pledgedAmount", "pledgeDebt", "pledgeCostBasis", "accFeePerNode", "claimableNodeFees"} {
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
	if method, ok := multisig.Methods["batchClaimPlatformRevenue"]; !ok || len(method.Inputs) != 1 {
		t.Fatal("batchClaimPlatformRevenue missing")
	}
	for _, eventName := range []string{"PlatformRevenueClaimProcessed", "PlatformRevenueBatchCompleted"} {
		if _, ok := multisig.Events[eventName]; !ok {
			t.Fatalf("multisig event %s missing", eventName)
		}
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
