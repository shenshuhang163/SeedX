package chain

import (
	"context"
	"encoding/json"
	"errors"
	"math/big"
	"reflect"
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

type EventScanner struct {
	client      *ethclient.Client
	chainID     int64
	platformABI abi.ABI
	projectABI  abi.ABI
	multisigABI abi.ABI
	adapterABI  abi.ABI
}

func NewEventScanner(rpcURL string, chainID int64) (*EventScanner, error) {
	rpcURL = strings.TrimSpace(rpcURL)
	if rpcURL == "" {
		return nil, errors.New("chain rpc url is required")
	}
	platformABI, err := chainabi.Platform()
	if err != nil {
		return nil, err
	}
	projectABI, err := chainabi.Project()
	if err != nil {
		return nil, err
	}
	multisigABI, err := chainabi.Multisig()
	if err != nil {
		return nil, err
	}
	adapterABI, err := chainabi.GraduationAdapter()
	if err != nil {
		return nil, err
	}
	client, err := GetSharedClient(rpcURL)
	if err != nil {
		return nil, err
	}
	return &EventScanner{client: client, chainID: chainID, platformABI: platformABI, projectABI: projectABI, multisigABI: multisigABI, adapterABI: adapterABI}, nil
}

func (s *EventScanner) LatestBlock(ctx context.Context) (uint64, error) {
	return s.client.BlockNumber(ctx)
}

func (s *EventScanner) BlockHash(ctx context.Context, blockNumber uint64) (string, error) {
	header, err := s.client.HeaderByNumber(ctx, new(big.Int).SetUint64(blockNumber))
	if err != nil {
		return "", err
	}
	return strings.ToLower(header.Hash().Hex()), nil
}

func (s *EventScanner) Scan(ctx context.Context, contractAddresses []string, fromBlock uint64, toBlock uint64) ([]models.IndexedChainEvent, error) {
	addresses := make([]common.Address, 0, len(contractAddresses))
	for _, address := range contractAddresses {
		if common.IsHexAddress(address) {
			addresses = append(addresses, common.HexToAddress(address))
		}
	}
	if len(addresses) == 0 {
		return nil, nil
	}
	logs, err := s.client.FilterLogs(ctx, ethereum.FilterQuery{
		FromBlock: new(big.Int).SetUint64(fromBlock),
		ToBlock:   new(big.Int).SetUint64(toBlock),
		Addresses: addresses,
	})
	if err != nil {
		return nil, err
	}

	blockTimes := map[uint64]string{}
	events := make([]models.IndexedChainEvent, 0, len(logs))
	for _, logEntry := range logs {
		event, ok := s.parseLog(logEntry)
		if !ok {
			continue
		}
		if _, exists := blockTimes[logEntry.BlockNumber]; !exists {
			block, blockErr := s.client.BlockByNumber(ctx, new(big.Int).SetUint64(logEntry.BlockNumber))
			if blockErr != nil {
				blockTimes[logEntry.BlockNumber] = time.Now().Format("2006-01-02 15:04:05.000")
			} else {
				blockTimes[logEntry.BlockNumber] = time.Unix(int64(block.Time()), 0).Format("2006-01-02 15:04:05.000")
			}
		}
		event.BlockTime = blockTimes[logEntry.BlockNumber]
		if event.EventName == "ProjectCreated" {
			_ = s.enrichProjectCreated(ctx, &event, logEntry.TxHash)
		}
		if isMultisigEvent(event.EventName) {
			_ = s.enrichMultisigConfigVersion(ctx, &event, logEntry.BlockNumber)
		}
		if event.EventName == "NodeSubscribed" || event.EventName == "AltTokenClaimed" {
			_ = s.enrichAltTokenDecimals(ctx, &event, logEntry.BlockNumber)
		}
		if event.EventName == "ProposalCreated" {
			_ = s.enrichProposalSnapshotEpoch(ctx, &event, logEntry.BlockNumber)
		}
		events = append(events, event)
	}
	return events, nil
}

func (s *EventScanner) enrichProposalSnapshotEpoch(ctx context.Context, event *models.IndexedChainEvent, blockNumber uint64) error {
	if event == nil || !common.IsHexAddress(event.ProjectAddress) {
		return nil
	}
	payload := map[string]interface{}{}
	if err := json.Unmarshal([]byte(event.RawJSON), &payload); err != nil {
		return err
	}
	proposalIDText, _ := payload["proposalId"].(string)
	proposalID, ok := new(big.Int).SetString(strings.TrimSpace(proposalIDText), 10)
	if !ok || proposalID.Sign() <= 0 {
		return errors.New("ProposalCreated missing proposalId")
	}
	data, err := s.projectABI.Pack("proposalSnapshotNodeEpoch", proposalID)
	if err != nil {
		return err
	}
	target := common.HexToAddress(event.ProjectAddress)
	out, err := s.client.CallContract(ctx, ethereum.CallMsg{To: &target, Data: data}, new(big.Int).SetUint64(blockNumber))
	if err != nil {
		return err
	}
	values, err := s.projectABI.Unpack("proposalSnapshotNodeEpoch", out)
	if err != nil || len(values) != 1 {
		return errors.New("unexpected proposalSnapshotNodeEpoch response")
	}
	payload["snapshotNodeEpoch"] = valueAsBigInt(values[0]).String()
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	event.RawJSON = string(raw)
	return nil
}

func (s *EventScanner) enrichAltTokenDecimals(ctx context.Context, event *models.IndexedChainEvent, blockNumber uint64) error {
	if event == nil || !common.IsHexAddress(event.ProjectAddress) {
		return nil
	}
	projectTarget := common.HexToAddress(event.ProjectAddress)
	data, err := s.projectABI.Pack("altToken")
	if err != nil {
		return err
	}
	out, err := s.client.CallContract(ctx, ethereum.CallMsg{To: &projectTarget, Data: data}, new(big.Int).SetUint64(blockNumber))
	if err != nil {
		return err
	}
	values, err := s.projectABI.Unpack("altToken", out)
	if err != nil {
		return err
	}
	if len(values) != 1 {
		return errors.New("unexpected altToken response")
	}
	token := valueAsAddress(values[0])
	decimals := uint8(18)
	if token != (common.Address{}) {
		metadataABI, parseErr := abi.JSON(strings.NewReader(erc20DecimalsABI))
		if parseErr != nil {
			return parseErr
		}
		metadataData, packErr := metadataABI.Pack("decimals")
		if packErr != nil {
			return packErr
		}
		metadataOut, callErr := s.client.CallContract(ctx, ethereum.CallMsg{To: &token, Data: metadataData}, new(big.Int).SetUint64(blockNumber))
		if callErr != nil {
			return callErr
		}
		metadataValues, unpackErr := metadataABI.Unpack("decimals", metadataOut)
		if unpackErr != nil {
			return unpackErr
		}
		if len(metadataValues) != 1 {
			return errors.New("unexpected alt token decimals response")
		}
		if value, ok := metadataValues[0].(uint8); ok {
			decimals = value
		}
	}
	payload := map[string]interface{}{}
	if err := json.Unmarshal([]byte(event.RawJSON), &payload); err != nil {
		return err
	}
	payload["altTokenDecimals"] = decimals
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	event.RawJSON = string(raw)
	return nil
}

func isMultisigEvent(eventName string) bool {
	switch eventName {
	case "TransactionSubmitted", "TransactionApproved", "TransactionExecuted", "SignerAdded", "SignerRemoved", "SignerReplaced", "ThresholdUpdated":
		return true
	default:
		return false
	}
}

func (s *EventScanner) enrichMultisigConfigVersion(ctx context.Context, event *models.IndexedChainEvent, blockNumber uint64) error {
	if event == nil || !common.IsHexAddress(event.ContractAddress) {
		return nil
	}
	payload := map[string]interface{}{}
	if err := json.Unmarshal([]byte(event.RawJSON), &payload); err != nil {
		return err
	}
	method := "configVersion"
	outputIndex := 0
	args := []interface{}{}
	if strings.HasPrefix(event.EventName, "Transaction") {
		transactionIDText, _ := payload["transactionId"].(string)
		transactionID, ok := new(big.Int).SetString(strings.TrimSpace(transactionIDText), 10)
		if !ok || transactionID.Sign() < 0 {
			return errors.New("multisig transaction event missing transactionId")
		}
		method = "transactions"
		outputIndex = 4
		args = append(args, transactionID)
	}
	data, err := s.multisigABI.Pack(method, args...)
	if err != nil {
		return err
	}
	target := common.HexToAddress(event.ContractAddress)
	out, err := s.client.CallContract(ctx, ethereum.CallMsg{To: &target, Data: data}, new(big.Int).SetUint64(blockNumber))
	if err != nil {
		return err
	}
	values, err := s.multisigABI.Unpack(method, out)
	if err != nil {
		return err
	}
	if len(values) <= outputIndex {
		return errors.New("unexpected multisig configVersion response")
	}
	version := valueAsBigInt(values[outputIndex])
	payload["configVersion"] = version.String()
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	event.RawJSON = string(raw)
	return nil
}

func (s *EventScanner) parseLog(logEntry types.Log) (models.IndexedChainEvent, bool) {
	if len(logEntry.Topics) == 0 {
		return models.IndexedChainEvent{}, false
	}
	selectedABI := &s.projectABI
	event, err := selectedABI.EventByID(logEntry.Topics[0])
	if err != nil {
		selectedABI = &s.platformABI
		event, err = selectedABI.EventByID(logEntry.Topics[0])
		if err != nil {
			selectedABI = &s.multisigABI
			event, err = selectedABI.EventByID(logEntry.Topics[0])
			if err != nil {
				selectedABI = &s.adapterABI
				event, err = selectedABI.EventByID(logEntry.Topics[0])
				if err != nil {
					return models.IndexedChainEvent{}, false
				}
			}
		}
	}

	values := map[string]interface{}{}
	if err := selectedABI.UnpackIntoMap(values, event.Name, logEntry.Data); err != nil {
		return models.IndexedChainEvent{}, false
	}
	indexed := map[string]interface{}{}
	if err := abi.ParseTopicsIntoMap(indexed, indexedInputs(event.Inputs), logEntry.Topics[1:]); err != nil {
		return models.IndexedChainEvent{}, false
	}
	for key, value := range indexed {
		values[key] = value
	}

	eventName := event.RawName
	if eventName == "" {
		eventName = event.Name
	}
	contractAddress := strings.ToLower(logEntry.Address.Hex())
	projectAddress := contractAddress
	userAddress := ""
	if eventName == "ProjectCreated" {
		if project, ok := values["project"].(common.Address); ok {
			projectAddress = strings.ToLower(project.Hex())
			values["projectAddress"] = projectAddress
		}
	}
	if project, ok := values["project"].(common.Address); ok && project != (common.Address{}) {
		projectAddress = strings.ToLower(project.Hex())
		values["project"] = projectAddress
		values["projectAddress"] = projectAddress
	}
	if eventName == "Transfer" {
		from, _ := values["from"].(common.Address)
		to, _ := values["to"].(common.Address)
		values["from"] = strings.ToLower(from.Hex())
		values["to"] = strings.ToLower(to.Hex())
		if to != (common.Address{}) {
			userAddress = strings.ToLower(to.Hex())
		} else if from != (common.Address{}) {
			userAddress = strings.ToLower(from.Hex())
		}
	}
	for _, key := range []string{"issuer", "buyer", "seller", "user", "proposer", "voter", "caller", "payer"} {
		if address, ok := values[key].(common.Address); ok {
			values[key] = strings.ToLower(address.Hex())
			if userAddress == "" {
				userAddress = strings.ToLower(address.Hex())
			}
		}
	}
	values["contractAddress"] = contractAddress
	values["txHash"] = logEntry.TxHash.Hex()
	values["blockNumber"] = logEntry.BlockNumber
	values["logIndex"] = logEntry.Index

	raw, _ := json.Marshal(stringifyBigInts(values))
	return models.IndexedChainEvent{
		ChainID:         s.chainID,
		ContractAddress: contractAddress,
		EventName:       eventName,
		TxHash:          logEntry.TxHash.Hex(),
		LogIndex:        logEntry.Index,
		BlockNumber:     logEntry.BlockNumber,
		ProjectAddress:  projectAddress,
		UserAddress:     userAddress,
		RawJSON:         string(raw),
	}, true
}

func (s *EventScanner) enrichProjectCreated(ctx context.Context, event *models.IndexedChainEvent, txHash common.Hash) error {
	if event == nil {
		return nil
	}
	tx, _, err := s.client.TransactionByHash(ctx, txHash)
	if err != nil || len(tx.Data()) < 4 {
		return err
	}
	method, err := s.platformABI.MethodById(tx.Data()[:4])
	if err != nil || method.Name != "createProject" {
		return err
	}
	values, err := method.Inputs.Unpack(tx.Data()[4:])
	if err != nil || len(values) != 1 {
		return err
	}
	tuple := method.Inputs[0].Type
	reflected := reflect.Indirect(reflect.ValueOf(values[0]))
	if reflected.Kind() != reflect.Struct || reflected.NumField() != len(tuple.TupleRawNames) {
		return errors.New("unexpected createProject tuple")
	}
	params := make(map[string]interface{}, reflected.NumField())
	for i, name := range tuple.TupleRawNames {
		params[name] = stringifyABIValue(reflected.Field(i).Interface())
	}
	payload := map[string]interface{}{}
	_ = json.Unmarshal([]byte(event.RawJSON), &payload)
	payload["createParams"] = params
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	event.RawJSON = string(raw)
	return nil
}

func stringifyABIValue(value interface{}) interface{} {
	switch typed := value.(type) {
	case *big.Int:
		return typed.String()
	case common.Address:
		return strings.ToLower(typed.Hex())
	case [32]byte:
		return "0x" + common.Bytes2Hex(typed[:])
	default:
		return typed
	}
}

func indexedInputs(inputs abi.Arguments) abi.Arguments {
	out := make(abi.Arguments, 0, len(inputs))
	for _, input := range inputs {
		if input.Indexed {
			out = append(out, input)
		}
	}
	return out
}

func stringifyBigInts(input map[string]interface{}) map[string]interface{} {
	output := make(map[string]interface{}, len(input))
	for key, value := range input {
		switch typed := value.(type) {
		case *big.Int:
			output[key] = typed.String()
		case [32]byte:
			output[key] = "0x" + common.Bytes2Hex(typed[:])
		case common.Address:
			output[key] = strings.ToLower(typed.Hex())
		case []byte:
			output[key] = "0x" + common.Bytes2Hex(typed)
		default:
			output[key] = typed
		}
	}
	return output
}
