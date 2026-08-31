package chain

import (
	"context"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"
	"github.com/ethereum/go-ethereum/ethclient"

	"seedx-launchpad/backend/chainabi"
	"seedx-launchpad/backend/models"
)

type RPCTransactionReader struct {
	client  *ethclient.Client
	chainID int64
}

func NewRPCTransactionReader(rpcURL string, chainID int64) (*RPCTransactionReader, error) {
	rpcURL = strings.TrimSpace(rpcURL)
	if rpcURL == "" {
		return nil, errors.New("chain rpc url is required")
	}
	client, err := GetSharedClient(rpcURL, chainID)
	if err != nil {
		return nil, err
	}
	return &RPCTransactionReader{client: client, chainID: chainID}, nil
}

func (r *RPCTransactionReader) GetTransactionStatus(txHash string) (*models.TransactionStatusResponse, error) {
	txHash = strings.ToLower(strings.TrimSpace(txHash))
	if !isHexHash(txHash) {
		return nil, errors.New("invalid transaction hash")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()

	resp := &models.TransactionStatusResponse{
		TxHash:     txHash,
		ChainID:    r.chainID,
		Status:     "unknown",
		DataSource: "chain-rpc",
	}

	latestBlock, err := LatestBlockNumber(ctx, r.client)
	if err == nil {
		resp.LatestBlock = latestBlock
	}

	hash := common.HexToHash(txHash)
	tx, pending, err := r.client.TransactionByHash(ctx, hash)
	if errors.Is(err, ethereum.NotFound) {
		return resp, nil
	}
	if err != nil {
		return nil, err
	}
	if pending {
		resp.Status = "pending"
		return resp, nil
	}

	receipt, err := r.client.TransactionReceipt(ctx, hash)
	if errors.Is(err, ethereum.NotFound) {
		resp.Status = "pending"
		return resp, nil
	}
	if err != nil {
		return nil, err
	}

	resp.ReceiptFound = true
	if receipt.BlockNumber != nil {
		resp.BlockNumber = receipt.BlockNumber.Uint64()
	}
	if resp.LatestBlock >= resp.BlockNumber && resp.BlockNumber > 0 {
		resp.Confirmations = resp.LatestBlock - resp.BlockNumber + 1
	}

	switch receipt.Status {
	case types.ReceiptStatusSuccessful:
		resp.Status = "confirmed"
		resp.ReceiptStatus = "success"
	case types.ReceiptStatusFailed:
		resp.Status = "reverted"
		resp.ReceiptStatus = "reverted"
		if reason, reasonErr := r.decodeFailureReason(ctx, tx, receipt.BlockNumber.Uint64()); reasonErr == nil {
			resp.FailureReason = reason
		}
	default:
		resp.Status = "confirmed"
		resp.ReceiptStatus = "unknown"
	}
	return resp, nil
}

func (r *RPCTransactionReader) decodeFailureReason(ctx context.Context, tx *types.Transaction, blockNumber uint64) (string, error) {
	if tx == nil {
		return "", errors.New("transaction is unavailable")
	}
	msg := ethereum.CallMsg{
		Value: tx.Value(),
		Data:  tx.Data(),
		Gas:   tx.Gas(),
	}
	if to := tx.To(); to != nil {
		msg.To = to
	}
	if sender, err := types.Sender(types.LatestSignerForChainID(big.NewInt(r.chainID)), tx); err == nil {
		msg.From = sender
	}
	if gasPrice := tx.GasPrice(); gasPrice != nil {
		msg.GasPrice = gasPrice
	}

	callBlock := big.NewInt(0)
	if blockNumber > 0 {
		callBlock = new(big.Int).SetUint64(blockNumber - 1)
	}

	output, err := r.client.CallContract(ctx, msg, callBlock)
	if err == nil && len(output) > 0 {
		if reason := decodeRevertBytes(output); reason != "" {
			return reason, nil
		}
	}
	if err != nil {
		if reason := decodeRevertText(err.Error()); reason != "" {
			return reason, nil
		}
		return "", err
	}
	return "", nil
}

func decodeRevertBytes(output []byte) string {
	if len(output) < 4 {
		return ""
	}
	if output[0] == 0x08 && output[1] == 0xc3 && output[2] == 0x79 && output[3] == 0xa0 {
		if len(output) < 4+32+32 {
			return "Contract reverted."
		}
		lengthOffset := 4 + 32
		byteLength := new(big.Int).SetBytes(output[lengthOffset : lengthOffset+32]).Uint64()
		start := lengthOffset + 32
		end := start + int(byteLength)
		if end > len(output) {
			end = len(output)
		}
		reason := strings.TrimSpace(string(output[start:end]))
		if reason != "" {
			return formatContractFailureReason(reason)
		}
		return "Contract reverted."
	}
	if output[0] == 0x4e && output[1] == 0x48 && output[2] == 0x7b && output[3] == 0x71 {
		return "Contract panic."
	}
	if reason := decodeSeedXCustomError(output); reason != "" {
		return "Contract reverted: " + reason
	}
	return ""
}

func decodeSeedXCustomError(output []byte) string {
	if len(output) < 4 {
		return ""
	}
	selector := output[:4]
	parsers := []func() (abi.ABI, error){chainabi.Platform, chainabi.Project, chainabi.Curve, chainabi.Multisig, chainabi.Registry, chainabi.GraduationAdapter, chainabi.UniswapV4Hook}
	for _, parse := range parsers {
		contractABI, err := parse()
		if err != nil {
			continue
		}
		for _, contractError := range contractABI.Errors {
			id := contractError.ID.Bytes()
			if string(id[:4]) == string(selector) {
				if contractError.Name == "InvariantViolation" {
					values, unpackErr := contractError.Inputs.Unpack(output[4:])
					if unpackErr == nil && len(values) == 1 {
						if invariantID, ok := values[0].(uint8); ok {
							return invariantViolationReason(invariantID)
						}
					}
					return "a core accounting invariant failed"
				}
				if reason, ok := seedXErrorReasons[contractError.Name]; ok {
					return reason
				}
				return contractError.Name
			}
		}
	}
	return ""
}

func invariantViolationReason(invariantID uint8) string {
	switch invariantID {
	case 2:
		return "core invariant 2 failed: floor pool lower bound or rounding remainder is invalid"
	case 3:
		return "core invariant 3 failed: reserve cash is below recorded liabilities"
	case 5:
		return "core invariant 5 failed: token supply classification does not equal total supply"
	case 7:
		return "core invariant 7 failed: pledged supply exceeds the 70% limit"
	default:
		return fmt.Sprintf("core accounting invariant %d failed", invariantID)
	}
}

var seedXErrorReasons = map[string]string{
	"InvalidState":             "operation is not allowed in the current project state",
	"InvalidTradeAmount":       "trade amount is outside the contract limits",
	"SlippageExceeded":         "minimum output was not met",
	"SingleTradeLimit":         "single trade exceeds the project's configured supply-percentage limit",
	"InvalidPledgeAmount":      "pledge amount or post-trade pledge ratio is invalid",
	"SelfPayTooLow":            "pledge-buy self-pay is below the 20% minimum",
	"InsufficientReserve":      "project reserve is insufficient",
	"NothingToClaim":           "there is currently nothing to claim",
	"NoVotingPower":            "wallet has no governance voting power",
	"VotingStillActive":        "voting period has not ended",
	"VotingClosed":             "voting period has closed",
	"ProposalNotPassed":        "proposal did not pass",
	"TimelockNotReady":         "proposal timelock has not elapsed",
	"GraduationNotReady":       "graduation conditions or notice period are not complete",
	"PerAddressNodeLimit":      "node subscription exceeds the per-address limit",
	"NodeSaleEnded":            "node sale has ended",
	"NodeSoldOut":              "node allocation is sold out",
	"NoRefundAvailable":        "no node-sale refund is available",
	"StableTransferMismatch":   "stable token transfer amount does not match the requested amount",
	"AltTokenTransferMismatch": "alternative token release changed the project balance by an unexpected amount",
	"CreationFeeSlippage":      "current project creation fee exceeds the signed maximum; refresh and confirm again",
	"ScaleTierChanged":         "scale tier configuration changed after signing; refresh and confirm again",
	"TransactionExpired":       "project creation transaction expired; request fresh transaction parameters",
	"ContractCaller":           "legacy ContractCaller revert indicates stale or mixed deployment configuration",
	"LaunchNotFeasible":        "the selected curve and project settings cannot produce a valid launch",
	"InvalidProposal":          "proposal parameter or value is invalid",
	"AdjustmentTooLarge":       "proposal changes the current value by more than the allowed 20%",
	"StaleTransaction":         "multisig transaction belongs to an obsolete signer configuration",
	"InvalidSignerSet":         "multisig signer set is invalid",
	"InvalidThreshold":         "multisig threshold must satisfy the two-thirds rule",
	"StableAmountMismatch":     "graduation adapter stable amount does not match",
	"NonMaximalLiquidity":      "graduation liquidity is not maximal for the supplied stable amount",
}

func decodeRevertText(text string) string {
	text = strings.TrimSpace(text)
	if text == "" {
		return ""
	}
	lower := strings.ToLower(text)
	if idx := strings.Index(lower, "execution reverted"); idx >= 0 {
		trimmed := strings.TrimSpace(text[idx+len("execution reverted"):])
		trimmed = strings.TrimSpace(strings.TrimPrefix(trimmed, ":"))
		if trimmed != "" {
			return formatContractFailureReason(trimmed)
		}
		return "Contract reverted."
	}
	if idx := strings.Index(lower, "reverted"); idx >= 0 {
		trimmed := strings.TrimSpace(text[idx+len("reverted"):])
		trimmed = strings.TrimSpace(strings.TrimPrefix(trimmed, ":"))
		if trimmed != "" {
			return formatContractFailureReason(trimmed)
		}
		return "Contract reverted."
	}
	return ""
}

// DecodeCallError converts RPC revert data into the same user-facing reason used
// for mined transaction failures.
func DecodeCallError(err error) string {
	if err == nil {
		return ""
	}
	type rpcDataError interface {
		ErrorData() interface{}
	}
	if dataErr, ok := err.(rpcDataError); ok {
		if raw, ok := dataErr.ErrorData().(string); ok {
			if reason := decodeRevertBytes(common.FromHex(raw)); reason != "" {
				return reason
			}
		}
	}
	if reason := decodeRevertText(err.Error()); reason != "" {
		return reason
	}
	return err.Error()
}

func formatContractFailureReason(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "Contract reverted."
	}
	if strings.EqualFold(raw, "contract reverted.") {
		return raw
	}
	if strings.HasPrefix(raw, "E") {
		if decoded := decodeContractErrorCode(raw); decoded != "" {
			return "Contract reverted: " + decoded
		}
	}
	return "Contract reverted: " + raw
}

func decodeContractErrorCode(code string) string {
	code = strings.TrimSpace(strings.ToUpper(code))
	if code == "" {
		return ""
	}
	reasons := map[string]string{
		"E1":   "ERC-20 allowance is insufficient",
		"E2":   "transfer target address is zero",
		"E3":   "sender balance is insufficient",
		"E4":   "mint target address is zero",
		"E5":   "burn balance is insufficient",
		"E6":   "issuer address is missing",
		"E7":   "platform payout address is missing",
		"E8":   "stable token address is missing",
		"E9":   "project is not in node sale",
		"E10":  "node purchase amount is out of range",
		"E11":  "node sale would exceed configured supply",
		"E12":  "stable token transfer failed",
		"E13":  "alt-token transfer failed",
		"E14":  "project is not in trading state",
		"E15":  "trade amount is outside allowed bounds",
		"E16":  "buy quote resolved to zero output",
		"E17":  "sell amount must be positive",
		"E18":  "sell gross output cannot cover fee and tax",
		"E19":  "reserve cash is insufficient for payout",
		"E20":  "pledge-buy amount must be positive",
		"E21":  "wallet balance is insufficient for pledge",
		"E22":  "pledge-buy output resolved to zero",
		"E23":  "unpledge amount is invalid",
		"E24":  "node locking requires trading or graduated state",
		"E25":  "node lock amount is below minimum unit",
		"E26":  "wallet already has a locked node position",
		"E27":  "wallet balance is insufficient for node lock",
		"E28":  "no unlocked tokens are claimable",
		"E29":  "no alt tokens are claimable",
		"E30":  "no fees are claimable",
		"E31":  "no taxes are claimable",
		"E32":  "governance action is not allowed in the current state",
		"E33":  "proposal action length is invalid",
		"E34":  "voting power is required",
		"E35":  "proposal does not exist",
		"E36":  "proposal has already been executed",
		"E37":  "caller has already voted on this proposal",
		"E38":  "proposal does not have enough support",
		"E39":  "voting window has not closed yet or caller is not issuer",
		"E40":  "governance quorum was not reached or project is not graduating",
		"E41":  "External Pool address is required",
		"E42":  "graduation request requires trading state",
		"E43":  "reserve cash is below graduation threshold",
		"E44":  "token transfer to self is not allowed",
		"E45":  "token amount must be positive",
		"E46":  "wallet balance is insufficient",
		"E47":  "alt-token transfer to user failed",
		"E48":  "denominator must be positive",
		"E49":  "core supply invariant is broken",
		"E50":  "floor pool is below redeemable floor backing",
		"E51":  "reserve cash is below floor pool",
		"E52":  "contracts cannot call project creation",
		"E53":  "symbol is already registered",
		"E54":  "platform fee transfer failed",
		"E55":  "token name length is invalid",
		"E56":  "token symbol length is invalid",
		"E57":  "token symbol contains invalid characters",
		"E58":  "scale tier is invalid",
		"E59":  "fee or tax rate is out of bounds",
		"E60":  "node count is below the minimum",
		"E61":  "node price is below the minimum",
		"E62":  "alt-token configuration is invalid",
		"E63":  "alt token cannot equal stable token",
		"E64":  "alt token contract is missing",
		"E65":  "creation fee is missing or zero",
		"E69":  "proposal has already been queued",
		"E70":  "proposal must be queued before execution",
		"E71":  "proposal timelock delay has not elapsed",
		"E72":  "graduation announcement delay has not elapsed",
		"E77":  "only full nodes can create governance proposals",
		"E78":  "operation requires trading or graduating state",
		"E94":  "proposal action or value is invalid",
		"E95":  "proposal target value is outside allowed bounds",
		"E96":  "proposal adjustment exceeds the 20 percent governance limit",
		"E97":  "operation requires graduated state",
		"E98":  "voting window has already closed",
		"E99":  "graduation requires all pledged positions to be cleared",
		"E100": "graduation requires total pledge debt to be zero",
	}
	return reasons[code]
}

func isHexHash(value string) bool {
	if len(value) != 66 || !strings.HasPrefix(value, "0x") {
		return false
	}
	for _, ch := range value[2:] {
		if (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F') {
			continue
		}
		return false
	}
	return true
}
