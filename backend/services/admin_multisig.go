package services

import (
	"context"
	"errors"
	"math/big"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum/common"

	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/chainabi"
	"seedx-launchpad/backend/models"
)

func (s *AdminService) GetMultisigOverview(limit int, offset int) (*models.AdminMultisigResponse, error) {
	contract := strings.ToLower(strings.TrimSpace(web.AppConfig.DefaultString("platform_multisig_contract", "")))
	if !common.IsHexAddress(contract) {
		return nil, errors.New("platform_multisig_contract is not configured")
	}
	client, err := chain.GetSharedClient(strings.TrimSpace(web.AppConfig.DefaultString("chain_rpc_url", "")), chainID())
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	ab, err := chainabi.Multisig()
	if err != nil {
		return nil, err
	}
	block, err := chain.LatestBlockNumber(ctx, client)
	if err != nil {
		return nil, err
	}
	methods := []string{"getSigners", "threshold", "configVersion"}
	target := common.HexToAddress(contract)
	calls := make([]chain.ContractCall, len(methods))
	for index, method := range methods {
		data, packErr := ab.Pack(method)
		if packErr != nil {
			return nil, packErr
		}
		calls[index] = chain.ContractCall{Target: target, Data: data}
	}
	results, err := chain.BatchContractCalls(ctx, client, chainID(), new(big.Int).SetUint64(block), calls)
	if err != nil {
		return nil, err
	}
	for index, method := range methods {
		if results[index].Err != nil {
			return nil, errors.New("cannot read multisig " + method + ": " + results[index].Err.Error())
		}
	}
	signerValues, err := ab.Unpack("getSigners", results[0].Data)
	if err != nil {
		return nil, err
	}
	thresholdValues, err := ab.Unpack("threshold", results[1].Data)
	if err != nil {
		return nil, err
	}
	configVersionValues, err := ab.Unpack("configVersion", results[2].Data)
	if err != nil {
		return nil, err
	}
	signerAddresses, _ := signerValues[0].([]common.Address)
	signers := make([]string, 0, len(signerAddresses))
	for _, signer := range signerAddresses {
		signers = append(signers, strings.ToLower(signer.Hex()))
	}
	threshold := thresholdValues[0].(*big.Int).Uint64()
	configVersion := configVersionValues[0].(*big.Int).Uint64()
	limit, offset = normalizePage(limit, offset, 30, 200)
	page := models.NewPagedResponse([]models.MultisigTransactionItem{}, 0, limit, offset)
	repo := s.repo()
	if repo.IsAvailable() {
		page, err = repo.ListMultisigTransactions(contract, limit, offset)
		if err != nil {
			return nil, err
		}
	}
	return &models.AdminMultisigResponse{
		Policy: models.MultisigPolicy{ContractAddress: contract, Signers: signers, Threshold: threshold, ConfigVersion: configVersion},
		Items:  page.Items, Total: page.Total, Limit: page.Limit, Offset: page.Offset, SnapshotBlock: block,
	}, nil
}

func (s *AdminService) BuildMultisigTxParams(userAddress string, req models.MultisigTxParamsRequest) (*models.MultisigTxParamsResponse, error) {
	overview, err := s.GetMultisigOverview(1, 0)
	if err != nil {
		return nil, err
	}
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	isSigner := false
	for _, signer := range overview.Policy.Signers {
		if strings.EqualFold(signer, userAddress) {
			isSigner = true
			break
		}
	}
	if !isSigner {
		return nil, errors.New("authenticated wallet is not a multisig signer")
	}
	ab, err := chainabi.Multisig()
	if err != nil {
		return nil, err
	}
	action := strings.ToLower(strings.TrimSpace(req.Action))
	args := map[string]string{}
	var data []byte
	packSelfCall := func(method string, values ...interface{}) error {
		inner, packErr := ab.Pack(method, values...)
		if packErr != nil {
			return packErr
		}
		data, packErr = ab.Pack("submit", common.HexToAddress(overview.Policy.ContractAddress), big.NewInt(0), inner)
		if packErr == nil {
			args["nestedMethod"] = method
			args["nestedCalldata"] = "0x" + common.Bytes2Hex(inner)
		}
		return packErr
	}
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
	case "add_signer", "remove_signer":
		if !common.IsHexAddress(req.Signer) || strings.EqualFold(req.Signer, zeroHexAddress) {
			return nil, errors.New("signer must be a non-zero EVM address")
		}
		method := map[string]string{"add_signer": "addSigner", "remove_signer": "removeSigner"}[action]
		err = packSelfCall(method, common.HexToAddress(req.Signer))
		args["signer"] = strings.ToLower(req.Signer)
	case "replace_signer":
		if !common.IsHexAddress(req.OldSigner) || !common.IsHexAddress(req.NewSigner) || strings.EqualFold(req.NewSigner, zeroHexAddress) {
			return nil, errors.New("oldSigner and newSigner must be valid non-zero EVM addresses")
		}
		err = packSelfCall("replaceSigner", common.HexToAddress(req.OldSigner), common.HexToAddress(req.NewSigner))
		args["oldSigner"] = strings.ToLower(req.OldSigner)
		args["newSigner"] = strings.ToLower(req.NewSigner)
	case "update_threshold":
		if req.NewThreshold == 0 {
			return nil, errors.New("newThreshold must be positive")
		}
		err = packSelfCall("updateThreshold", new(big.Int).SetUint64(req.NewThreshold))
		args["newThreshold"] = new(big.Int).SetUint64(req.NewThreshold).String()
	default:
		return nil, errors.New("unsupported multisig action")
	}
	if err != nil {
		return nil, err
	}
	calldata := "0x" + common.Bytes2Hex(data)
	preflight, err := evaluateTxPreflight(userAddress, overview.Policy.ContractAddress, calldata, false, nil, nil)
	if err != nil {
		return nil, err
	}
	method := action
	if strings.Contains(action, "signer") || action == "update_threshold" {
		method = "submit"
	}
	return &models.MultisigTxParamsResponse{Target: overview.Policy.ContractAddress, Method: method, Calldata: calldata, Value: "0", ChainID: chainID(), Args: args, RequiredApprovals: []models.RequiredApproval{}, BalanceChecks: []models.BalanceCheck{}, Warnings: []string{}, SnapshotBlock: overview.SnapshotBlock, Preflight: preflight}, nil
}

func multisigAddressPtr(value common.Address) *common.Address { return &value }
