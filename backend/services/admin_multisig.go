package services

import (
	"context"
	"errors"
	"math/big"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/common"

	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/chainabi"
	"seedx-launchpad/backend/models"
)

func (s *AdminService) GetMultisigOverview() (*models.AdminMultisigResponse, error) {
	contract := strings.ToLower(strings.TrimSpace(web.AppConfig.DefaultString("platform_multisig_contract", "")))
	if !common.IsHexAddress(contract) {
		return nil, errors.New("platform_multisig_contract is not configured")
	}
	client, err := chain.GetSharedClient(strings.TrimSpace(web.AppConfig.DefaultString("chain_rpc_url", "")))
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	ab, err := chainabi.Multisig()
	if err != nil {
		return nil, err
	}
	block, err := client.BlockNumber(ctx)
	if err != nil {
		return nil, err
	}
	call := func(method string, args ...interface{}) ([]interface{}, error) {
		data, err := ab.Pack(method, args...)
		if err != nil {
			return nil, err
		}
		out, err := client.CallContract(ctx, ethereum.CallMsg{To: multisigAddressPtr(common.HexToAddress(contract)), Data: data}, new(big.Int).SetUint64(block))
		if err != nil {
			return nil, err
		}
		return ab.Unpack(method, out)
	}
	signerValues, err := call("getSigners")
	if err != nil {
		return nil, err
	}
	thresholdValues, err := call("threshold")
	if err != nil {
		return nil, err
	}
	countValues, err := call("transactionCount")
	if err != nil {
		return nil, err
	}
	signerAddresses, _ := signerValues[0].([]common.Address)
	signers := make([]string, 0, len(signerAddresses))
	for _, signer := range signerAddresses {
		signers = append(signers, strings.ToLower(signer.Hex()))
	}
	threshold := thresholdValues[0].(*big.Int).Uint64()
	count := countValues[0].(*big.Int).Uint64()
	start := uint64(0)
	if count > 100 {
		start = count - 100
	}
	items := make([]models.MultisigTransactionItem, 0, count-start)
	for id := start; id < count; id++ {
		values, callErr := call("transactions", new(big.Int).SetUint64(id))
		if callErr != nil {
			return nil, callErr
		}
		item := models.MultisigTransactionItem{ID: id, Target: strings.ToLower(values[0].(common.Address).Hex()), Value: values[1].(*big.Int).String(), Calldata: "0x" + common.Bytes2Hex(values[2].([]byte)), ApprovalCount: values[3].(*big.Int).Uint64(), CreatedAt: values[4].(*big.Int).Uint64(), Executed: values[5].(bool), ApprovedBy: []string{}}
		for _, signer := range signerAddresses {
			approved, approveErr := call("approvedBy", new(big.Int).SetUint64(id), signer)
			if approveErr != nil {
				return nil, approveErr
			}
			if approved[0].(bool) {
				item.ApprovedBy = append(item.ApprovedBy, strings.ToLower(signer.Hex()))
			}
		}
		items = append(items, item)
	}
	return &models.AdminMultisigResponse{Policy: models.MultisigPolicy{ContractAddress: contract, Signers: signers, Threshold: threshold}, Transactions: items, SnapshotBlock: block}, nil
}

func (s *AdminService) BuildMultisigTxParams(req models.MultisigTxParamsRequest) (*models.MultisigTxParamsResponse, error) {
	overview, err := s.GetMultisigOverview()
	if err != nil {
		return nil, err
	}
	ab, err := chainabi.Multisig()
	if err != nil {
		return nil, err
	}
	action := strings.TrimSpace(req.Action)
	args := map[string]string{}
	var data []byte
	switch action {
	case "submit":
		if !common.IsHexAddress(req.Target) {
			return nil, errors.New("target must be a valid EVM address")
		}
		value, ok := new(big.Int).SetString(strings.TrimSpace(req.Value), 10)
		if !ok || value.Sign() < 0 {
			return nil, errors.New("value must be a non-negative integer string")
		}
		payload := common.FromHex(req.Calldata)
		if len(payload) == 0 && req.Calldata != "0x" {
			return nil, errors.New("calldata must be hex")
		}
		data, err = ab.Pack("submit", common.HexToAddress(req.Target), value, payload)
		args = map[string]string{"target": strings.ToLower(req.Target), "value": value.String(), "calldata": "0x" + common.Bytes2Hex(payload)}
	case "approve", "execute":
		data, err = ab.Pack(action, new(big.Int).SetUint64(req.TransactionID))
		args["transactionId"] = new(big.Int).SetUint64(req.TransactionID).String()
	default:
		return nil, errors.New("action must be submit, approve, or execute")
	}
	if err != nil {
		return nil, err
	}
	return &models.MultisigTxParamsResponse{Target: overview.Policy.ContractAddress, Method: action, Calldata: "0x" + common.Bytes2Hex(data), Value: "0", ChainID: chainID(), Args: args, RequiredApprovals: []models.RequiredApproval{}, BalanceChecks: []models.BalanceCheck{}, Warnings: []string{}, SnapshotBlock: overview.SnapshotBlock}, nil
}

func multisigAddressPtr(value common.Address) *common.Address { return &value }
