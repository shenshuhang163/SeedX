package services

import (
	"testing"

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
		{models.ProjectActionTxParamsRequest{Action: "pledge_buy", PledgeToken: "1", BuyToken: "2"}, "pledgeBuy"},
		{models.ProjectActionTxParamsRequest{Action: "unpledge", TokenAmount: "1"}, "unpledge"},
		{models.ProjectActionTxParamsRequest{Action: "claim_fees"}, "claimFees"},
		{models.ProjectActionTxParamsRequest{Action: "claim_taxes"}, "claimTaxes"},
		{models.ProjectActionTxParamsRequest{Action: "lock_node", TokenAmount: "1"}, "lockNode"},
		{models.ProjectActionTxParamsRequest{Action: "claim_unlocked"}, "claimUnlocked"},
		{models.ProjectActionTxParamsRequest{Action: "create_proposal", ParamID: 1, NewValue: "20000"}, "createProposal"},
		{models.ProjectActionTxParamsRequest{Action: "vote", ProposalID: 1, Support: true}, "vote"},
		{models.ProjectActionTxParamsRequest{Action: "tally_votes", ProposalID: 1}, "tallyVotes"},
		{models.ProjectActionTxParamsRequest{Action: "execute_proposal", ProposalID: 1}, "executeProposal"},
		{models.ProjectActionTxParamsRequest{Action: "trigger_graduation"}, "triggerGraduation"},
		{models.ProjectActionTxParamsRequest{Action: "execute_graduation", SqrtPriceX96: "79228162514264337593543950336"}, "executeGraduation"},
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

func TestOldProjectActionsAreUnsupported(t *testing.T) {
	for _, action := range []string{"deposit", "withdraw", "borrow", "repay", "queue_proposal", "request_graduation", "graduate", "pledgebuy"} {
		if _, _, _, err := buildProjectActionCalldata(models.ProjectActionTxParamsRequest{Action: action}); err == nil {
			t.Fatalf("old action %s unexpectedly accepted", action)
		}
	}
}
