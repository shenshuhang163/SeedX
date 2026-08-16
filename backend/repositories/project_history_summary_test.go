package repositories

import (
	"strings"
	"testing"
)

func TestProjectHistorySummariesAreChineseForCanonicalEvents(t *testing.T) {
	events := []string{
		"AltTokenClaimed", "Approval", "Buy", "CostBasisUpdated", "CreationFeeUpdated",
		"CurveTableCommitmentRegistered", "CurveTableRegistered", "ExternalPoolMigrationCreated",
		"FeePolicyUpdated", "FeesClaimed", "FloorRatchet", "GraduationAnnounced",
		"GraduationExecuted", "LaunchFailed", "LPFeeDistributed", "NativeReceived", "NodeLocked",
		"NodeSubscribed", "PlatformIncomeRecorded", "PledgeCreated", "ProductionCurveCreated",
		"ProfitTaxCharged", "ProjectCreated", "ProposalCreated", "ProposalExecuted", "ProposalTallied",
		"RefundClaimed", "ScaleTierUpdated", "ScaleTierVersionUpdated", "Sell", "SignerAdded",
		"SignerRemoved", "SignerReplaced", "TaxesClaimed", "ThresholdUpdated", "TradingStarted",
		"TransactionApproved", "TransactionExecuted", "TransactionSubmitted", "Transfer",
		"UniswapV4Graduated", "UnlockedClaimed", "Unpledged", "VoteCast",
	}
	for _, event := range events {
		t.Run(event, func(t *testing.T) {
			summary := summarizeProjectHistoryEvent(event, `{}`)
			if summary == "" || summary == event || strings.Contains(summary, event) {
				t.Fatalf("event %s leaked machine code in summary %q", event, summary)
			}
		})
	}

	if got := summarizeProjectHistoryEvent("UnknownEvent", `{}`); got != "已记录其他链上事件。" {
		t.Fatalf("unexpected unknown-event summary: %q", got)
	}
}
