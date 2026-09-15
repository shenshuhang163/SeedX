package services

import (
	"encoding/hex"
	"math/big"
	"strings"
	"testing"

	"seedx-launchpad/backend/chainabi"
	"seedx-launchpad/backend/models"
)

func TestSeedXProjectActions(t *testing.T) {
	tests := []struct {
		req    models.ProjectActionTxParamsRequest
		method string
	}{
		{models.ProjectActionTxParamsRequest{Action: "subscribe_node", NodeAmount: 1}, "subscribeNode"},
		{models.ProjectActionTxParamsRequest{Action: "mark_launch_failed"}, "markLaunchFailed"},
		{models.ProjectActionTxParamsRequest{Action: "claim_refund"}, "claimRefund"},
		{models.ProjectActionTxParamsRequest{Action: "buy", CashIn: "10", MinTokenOut: "1"}, "buy"},
		{models.ProjectActionTxParamsRequest{Action: "sell", TokenIn: "1", MinCashOut: "1"}, "sell"},
		{models.ProjectActionTxParamsRequest{Action: "pledge_buy", PledgeToken: "1", BuyToken: "2", MaxUserPay: "3"}, "pledgeBuy"},
		{models.ProjectActionTxParamsRequest{Action: "unpledge", TokenAmount: "1"}, "unpledge"},
		{models.ProjectActionTxParamsRequest{Action: "claim_fees"}, "claimFees"},
		{models.ProjectActionTxParamsRequest{Action: "claim_taxes"}, "claimTaxes"},
		{models.ProjectActionTxParamsRequest{Action: "lock_node", TokenAmount: "1"}, "lockNode"},
		{models.ProjectActionTxParamsRequest{Action: "claim_unlocked"}, "claimUnlocked"},
		{models.ProjectActionTxParamsRequest{Action: "claim_alt_token"}, "claimAltToken"},
		{models.ProjectActionTxParamsRequest{Action: "create_proposal", ParamID: 1, NewValue: "20000"}, "createProposal"},
		{models.ProjectActionTxParamsRequest{Action: "vote", ProposalID: 1, Support: true}, "vote"},
		{models.ProjectActionTxParamsRequest{Action: "tally_votes", ProposalID: 1}, "tallyVotes"},
		{models.ProjectActionTxParamsRequest{Action: "execute_proposal", ProposalID: 1}, "executeProposal"},
		{models.ProjectActionTxParamsRequest{Action: "trigger_graduation"}, "triggerGraduation"},
		{models.ProjectActionTxParamsRequest{Action: "execute_graduation"}, "executeGraduation"},
		{models.ProjectActionTxParamsRequest{Action: "collect_and_distribute"}, "collectAndDistribute"},
	}
	for _, tc := range tests {
		method, _, _, err := buildProjectActionCalldata(tc.req)
		if err != nil {
			t.Fatalf("%s: %v", tc.req.Action, err)
		}
		if method != tc.method {
			t.Fatalf("%s method = %s, want %s", tc.req.Action, method, tc.method)
		}
	}
}

func TestProjectActionCalldataUsesCurrentSelectorsAndBuyMinOutput(t *testing.T) {
	method, buyData, _, err := buildProjectActionCalldata(models.ProjectActionTxParamsRequest{
		Action: "buy", CashIn: "10", MinTokenOut: "1.25",
	})
	if err != nil {
		t.Fatalf("build buy calldata: %v", err)
	}
	if method != "buy" || !strings.HasPrefix(buyData, "0xd6febde8") {
		t.Fatalf("buy calldata selector = %s, want 0xd6febde8", buyData[:10])
	}
	projectABI, err := chainabi.Project()
	if err != nil {
		t.Fatalf("load project ABI: %v", err)
	}
	decoded, err := projectABI.Methods["buy"].Inputs.Unpack(mustDecodeHex(t, buyData[10:]))
	if err != nil {
		t.Fatalf("decode buy calldata: %v", err)
	}
	if got := decoded[1].(*big.Int).String(); got != "1250000000000000000" {
		t.Fatalf("encoded minTokenOut = %s", got)
	}
	if got := decoded[0].(*big.Int).String(); got != "10000000" {
		t.Fatalf("encoded cashIn = %s, want USDGTest 6-decimal units", got)
	}

	_, graduationData, _, err := buildProjectActionCalldata(models.ProjectActionTxParamsRequest{Action: "execute_graduation"})
	if err != nil {
		t.Fatalf("build executeGraduation calldata: %v", err)
	}
	if graduationData != "0x30e033fe" {
		t.Fatalf("executeGraduation calldata = %s, want 0x30e033fe", graduationData)
	}
}

func TestBuyActionRejectsMissingOrZeroMinTokenOut(t *testing.T) {
	for _, minOut := range []string{"", "0", "0.0", "-1"} {
		_, _, _, err := buildProjectActionCalldata(models.ProjectActionTxParamsRequest{
			Action: "buy", CashIn: "10", MinTokenOut: minOut,
		})
		if err == nil {
			t.Fatalf("minTokenOut %q unexpectedly accepted", minOut)
		}
	}
}

func TestRequiredApprovalSpenderMustMatchTransactionTarget(t *testing.T) {
	target := "0x1111111111111111111111111111111111111111"
	valid := []models.RequiredApproval{{Spender: target}}
	if err := validateApprovalTargets(target, valid); err != nil {
		t.Fatalf("valid approval target rejected: %v", err)
	}
	malicious := []models.RequiredApproval{{Spender: "0x2222222222222222222222222222222222222222"}}
	if err := validateApprovalTargets(target, malicious); err == nil {
		t.Fatal("mismatched approval spender unexpectedly accepted")
	}
}

func TestSetPreflightBlockReturnsActionableReason(t *testing.T) {
	preflight := models.TxPreflight{ReadyToSubmit: true, SimulationStatus: "blocked_by_approval"}
	setPreflightBlock(&preflight, "approval_required", "Token allowance is insufficient.", "submit_required_approval")
	if preflight.ReadyToSubmit || preflight.ReasonCode != "approval_required" || preflight.Reason == "" || preflight.NextAction != "submit_required_approval" {
		t.Fatalf("unexpected blocked preflight: %#v", preflight)
	}
}

func TestNativeBalanceReasonIsChainNeutral(t *testing.T) {
	for _, legacyChainTerm := range []string{"BNB", "BSC"} {
		if strings.Contains(insufficientNativeBalanceReason, legacyChainTerm) {
			t.Fatalf("native balance reason contains legacy chain term %q: %s", legacyChainTerm, insufficientNativeBalanceReason)
		}
	}
	if !strings.Contains(insufficientNativeBalanceReason, "gas-token") {
		t.Fatalf("native balance reason is not actionable: %s", insufficientNativeBalanceReason)
	}
}

func TestLPFeeCollectionPreviewDecodesAdapterAmounts(t *testing.T) {
	adapterABI, err := chainabi.GraduationAdapter()
	if err != nil {
		t.Fatalf("load graduation adapter ABI: %v", err)
	}
	output, err := adapterABI.Methods["collectFees"].Outputs.Pack(big.NewInt(123), big.NewInt(456))
	if err != nil {
		t.Fatalf("pack collectFees output: %v", err)
	}
	stableFees, tokenFees, err := decodeLPFeeCollectionOutput(adapterABI, output)
	if err != nil {
		t.Fatalf("decode collectFees output: %v", err)
	}
	if stableFees.String() != "123" || tokenFees.String() != "456" {
		t.Fatalf("unexpected collectFees amounts: stable=%s token=%s", stableFees, tokenFees)
	}
	if !hasCollectibleLPFees(stableFees, tokenFees) || hasCollectibleLPFees(big.NewInt(0), big.NewInt(0)) {
		t.Fatal("collectible fee availability was calculated incorrectly")
	}
}

func TestLPFeeCollectionRequiresNonZeroPoolID(t *testing.T) {
	if _, err := parsePoolID("0x" + strings.Repeat("0", 64)); err == nil {
		t.Fatal("zero pool ID unexpectedly accepted")
	}
	valid := "0x" + strings.Repeat("1", 64)
	if poolID, err := parsePoolID(valid); err != nil || poolID == ([32]byte{}) {
		t.Fatalf("valid pool ID rejected: %v", err)
	}
}

func TestPledgeBuyEncodesMaxUserPay(t *testing.T) {
	_, data, _, err := buildProjectActionCalldata(models.ProjectActionTxParamsRequest{
		Action: "pledge_buy", PledgeToken: "1", BuyToken: "2", MaxUserPay: "3.5",
	})
	if err != nil {
		t.Fatalf("build pledgeBuy calldata: %v", err)
	}
	projectABI, err := chainabi.Project()
	if err != nil {
		t.Fatal(err)
	}
	decoded, err := projectABI.Methods["pledgeBuy"].Inputs.Unpack(mustDecodeHex(t, data[10:]))
	if err != nil {
		t.Fatalf("decode pledgeBuy calldata: %v", err)
	}
	if len(decoded) != 3 || decoded[2].(*big.Int).String() != "3500000" {
		t.Fatalf("pledgeBuy maxUserPay mismatch: %#v", decoded)
	}
	for _, maxUserPay := range []string{"", "0", "-1"} {
		if _, _, _, err := buildProjectActionCalldata(models.ProjectActionTxParamsRequest{Action: "pledge_buy", PledgeToken: "1", BuyToken: "2", MaxUserPay: maxUserPay}); err == nil {
			t.Fatalf("maxUserPay %q unexpectedly accepted", maxUserPay)
		}
	}
}

func TestProjectActionStableSlippageAmountsAreNormalizedSafely(t *testing.T) {
	sell := models.ProjectActionTxParamsRequest{Action: "sell", TokenIn: "1", MinCashOut: "0.12222144"}
	if err := normalizeProjectActionStableAmounts(&sell); err != nil {
		t.Fatalf("normalize sell minCashOut: %v", err)
	}
	if sell.MinCashOut != "0.122221" {
		t.Fatalf("sell minCashOut = %s, want 0.122221", sell.MinCashOut)
	}
	_, sellData, _, err := buildProjectActionCalldata(sell)
	if err != nil {
		t.Fatalf("build sell calldata: %v", err)
	}
	projectABI, err := chainabi.Project()
	if err != nil {
		t.Fatal(err)
	}
	decodedSell, err := projectABI.Methods["sell"].Inputs.Unpack(mustDecodeHex(t, sellData[10:]))
	if err != nil {
		t.Fatalf("decode sell calldata: %v", err)
	}
	if got := decodedSell[1].(*big.Int).String(); got != "122221" {
		t.Fatalf("encoded minCashOut = %s, want 122221", got)
	}

	pledge := models.ProjectActionTxParamsRequest{Action: "pledge_buy", MaxUserPay: "0.12222144"}
	if err := normalizeProjectActionStableAmounts(&pledge); err != nil {
		t.Fatalf("normalize pledge maxUserPay: %v", err)
	}
	if pledge.MaxUserPay != "0.122222" {
		t.Fatalf("pledge maxUserPay = %s, want 0.122222", pledge.MaxUserPay)
	}
}

func TestGovernanceProposalValueMatchesContractLimits(t *testing.T) {
	state := models.OnChainProjectState{
		FeeFloorBps: "6000", FeeNodeBps: "2000", FeeIssuerBps: "1000", FeePlatformBps: "1000",
		TaxFloorBps: "6000", TaxNodeBps: "2000", TaxIssuerBps: "1000", TaxPlatformBps: "1000",
		LPFeeNodeBps: "5000", LPFeeCreatorBps: "2500", LPFeePlatformBps: "2500",
		RatchetThresholdBps:       "200",
		GraduationTradingDuration: 180 * 24 * 60 * 60, GraduationTurnoverBps: 1_000,
	}
	valid := []struct {
		paramID uint8
		value   string
	}{{4, "6000"}, {5, "1200"}, {6, "1000"}, {7, "6000"}, {8, "1200"}, {9, "1000"}, {10, "3000"}, {11, "3000"}, {12, "240"}, {13, "2505600"}, {13, "1"}}
	for _, tc := range valid {
		if err := validateGovernanceProposalValue(state, tc.paramID, tc.value); err != nil {
			t.Fatalf("paramId=%d value=%s rejected: %v", tc.paramID, tc.value, err)
		}
	}

	invalid := []struct {
		paramID uint8
		value   string
	}{{1, "30000"}, {4, "5000"}, {5, "3001"}, {5, "1300"}, {6, "1300"}, {8, "1300"}, {9, "1300"}, {10, "8000"}, {11, "8000"}, {12, "99"}, {12, "2001"}, {12, "241"}, {13, "0"}, {13, "15552000"}, {13, "15552001"}, {14, "1200"}}
	for _, tc := range invalid {
		if err := validateGovernanceProposalValue(state, tc.paramID, tc.value); err == nil {
			t.Fatalf("paramId=%d value=%s unexpectedly accepted", tc.paramID, tc.value)
		}
	}
}

func TestGovernanceParamIDsMatchContractStates(t *testing.T) {
	trading, tradingRecommended := governanceParamIDsForState("Trading")
	if len(trading) != 8 || !containsGovernanceParamID(trading, 4) || !containsGovernanceParamID(trading, 9) || !containsGovernanceParamID(trading, 12) || !containsGovernanceParamID(trading, 13) || containsGovernanceParamID(trading, 14) || containsGovernanceParamID(trading, 10) || len(tradingRecommended) != 8 {
		t.Fatalf("unexpected Trading governance capabilities: allowed=%v recommended=%v", trading, tradingRecommended)
	}
	graduated, graduatedRecommended := governanceParamIDsForState("Graduated")
	if len(graduated) != 9 || !containsGovernanceParamID(graduated, 4) || !containsGovernanceParamID(graduated, 9) || !containsGovernanceParamID(graduated, 10) || !containsGovernanceParamID(graduated, 11) || !containsGovernanceParamID(graduated, 12) || containsGovernanceParamID(graduated, 13) || containsGovernanceParamID(graduated, 14) {
		t.Fatalf("unexpected Graduated governance capabilities: %v", graduated)
	}
	if len(graduatedRecommended) != 2 || graduatedRecommended[0] != 10 || graduatedRecommended[1] != 11 {
		t.Fatalf("unexpected Graduated recommendations: %v", graduatedRecommended)
	}
	for _, state := range []string{"node_sale", "graduating", "failed", ""} {
		allowed, recommended := governanceParamIDsForState(state)
		if len(allowed) != 0 || len(recommended) != 0 {
			t.Fatalf("state %q unexpectedly allows governance: %v", state, allowed)
		}
	}
}

func TestRecalculatePortfolioClaimablesUsesLivePositions(t *testing.T) {
	portfolio := &models.UserPortfolioSummary{Positions: []models.PortfolioItem{
		{ClaimableFeeStable: "1.25", ClaimableTaxStable: "0.5", ClaimableUnlockedToken: "10", ClaimableAltToken: "2", PledgeCostBasisStable: "7"},
		{ClaimableFeeStable: "2.75", ClaimableTaxStable: "1.5", ClaimableUnlockedToken: "5", ClaimableAltToken: "3", PledgeCostBasisStable: "8"},
	}}
	recalculatePortfolioClaimables(portfolio)
	if portfolio.TotalClaimableFeesStable != "4" || portfolio.TotalClaimableTaxesStable != "2" || portfolio.TotalClaimable != "6" {
		t.Fatalf("unexpected stable claimable totals: %+v", portfolio)
	}
	if portfolio.TotalClaimableUnlockedToken != "15" || portfolio.TotalAltClaimable != "5" {
		t.Fatalf("unexpected token claimable totals: %+v", portfolio)
	}
	if portfolio.TotalPledgeCostBasisStable != "15" {
		t.Fatalf("unexpected pledge cost basis total: %+v", portfolio)
	}
}

func mustDecodeHex(t *testing.T, value string) []byte {
	t.Helper()
	out, err := hex.DecodeString(value)
	if err != nil {
		t.Fatalf("decode hex: %v", err)
	}
	return out
}

func TestOldProjectActionsAreUnsupported(t *testing.T) {
	for _, action := range []string{"deposit", "withdraw", "borrow", "repay", "queue_proposal", "request_graduation", "graduate", "pledgebuy"} {
		if _, _, _, err := buildProjectActionCalldata(models.ProjectActionTxParamsRequest{Action: action}); err == nil {
			t.Fatalf("old action %s unexpectedly accepted", action)
		}
	}
}
