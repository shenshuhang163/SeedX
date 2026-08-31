package chain

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"reflect"
	"strconv"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/ethereum/go-ethereum/ethclient"

	"seedx-launchpad/backend/chainabi"
	"seedx-launchpad/backend/internal/timeutil"
	"seedx-launchpad/backend/models"
)

type EventScanner struct {
	client      *ethclient.Client
	chainID     int64
	platformABI abi.ABI
	projectABI  abi.ABI
	multisigABI abi.ABI
	adapterABI  abi.ABI
	registryABI abi.ABI
	curveABI    abi.ABI
}

var eventAltTokenDecimalsCache = newBoundedTTLCache[uint8](4096)
var eventReceiptCache = newBoundedTTLCache[*types.Receipt](4096)
var eventTransactionCache = newBoundedTTLCache[*types.Transaction](4096)
var multisigConfigVersionCache = newBoundedTTLCache[*big.Int](4096)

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
	registryABI, err := chainabi.Registry()
	if err != nil {
		return nil, err
	}
	curveABI, err := chainabi.Curve()
	if err != nil {
		return nil, err
	}
	client, err := GetSharedClient(rpcURL, chainID)
	if err != nil {
		return nil, err
	}
	return &EventScanner{client: client, chainID: chainID, platformABI: platformABI, projectABI: projectABI, multisigABI: multisigABI, adapterABI: adapterABI, registryABI: registryABI, curveABI: curveABI}, nil
}

func (s *EventScanner) LatestBlock(ctx context.Context) (uint64, error) {
	return LatestBlockNumber(ctx, s.client)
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
			header, blockErr := s.client.HeaderByNumber(ctx, new(big.Int).SetUint64(logEntry.BlockNumber))
			if blockErr != nil {
				return nil, fmt.Errorf("read timestamp for block %d: %w", logEntry.BlockNumber, blockErr)
			}
			blockTimes[logEntry.BlockNumber] = timeutil.FormatBeijing(time.Unix(int64(header.Time), 0), "2006-01-02 15:04:05.000")
		}
		event.BlockTime = blockTimes[logEntry.BlockNumber]
		if event.EventName == "ScaleTierUpdated" {
			if err := s.enrichScaleTierVersion(ctx, &event, logEntry.TxHash); err != nil {
				return nil, fmt.Errorf("enrich ScaleTierUpdated %s: %w", logEntry.TxHash.Hex(), err)
			}
		}
		if event.EventName == "ProjectCreated" {
			if err := s.enrichProjectCreated(ctx, &event, logEntry.TxHash); err != nil {
				return nil, fmt.Errorf("enrich ProjectCreated %s: %w", logEntry.TxHash.Hex(), err)
			}
		}
		if isMultisigEvent(event.EventName) {
			if err := s.enrichMultisigConfigVersion(ctx, &event, logEntry.TxHash); err != nil {
				return nil, fmt.Errorf("enrich %s %s: %w", event.EventName, logEntry.TxHash.Hex(), err)
			}
		}
		if event.EventName == "NodeSubscribed" || event.EventName == "AltTokenClaimed" {
			if err := s.enrichAltTokenDecimals(ctx, &event); err != nil {
				return nil, fmt.Errorf("enrich %s alt-token metadata %s: %w", event.EventName, logEntry.TxHash.Hex(), err)
			}
		}
		if event.EventName == "ProposalCreated" {
			if err := s.enrichProposalSnapshotEpoch(ctx, &event); err != nil {
				return nil, fmt.Errorf("enrich ProposalCreated %s: %w", logEntry.TxHash.Hex(), err)
			}
		}
		events = append(events, event)
	}
	return events, nil
}

func (s *EventScanner) enrichScaleTierVersion(ctx context.Context, event *models.IndexedChainEvent, txHash common.Hash) error {
	if event == nil || !common.IsHexAddress(event.ContractAddress) {
		return errors.New("ScaleTierUpdated has invalid contract address")
	}
	payload := map[string]interface{}{}
	if err := json.Unmarshal([]byte(event.RawJSON), &payload); err != nil {
		return err
	}
	tierID, _ := payload["scaleTier"].(string)
	if len(tierID) != 66 || !strings.HasPrefix(tierID, "0x") {
		return errors.New("ScaleTierUpdated missing scaleTier")
	}
	if _, err := hex.DecodeString(tierID[2:]); err != nil {
		return errors.New("ScaleTierUpdated has invalid scaleTier")
	}
	receipt, err := s.transactionReceipt(ctx, txHash)
	if err != nil {
		return err
	}
	version, err := findScaleTierVersionInReceipt(s.platformABI, receipt, common.HexToAddress(event.ContractAddress), common.HexToHash(tierID), event.LogIndex)
	if err != nil {
		return err
	}
	payload["version"] = version.String()
	if err := s.enrichScaleTierDependencyIntegrity(ctx, event, payload, common.HexToHash(tierID)); err != nil {
		return err
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	event.RawJSON = string(raw)
	return nil
}

func (s *EventScanner) enrichScaleTierDependencyIntegrity(ctx context.Context, event *models.IndexedChainEvent, payload map[string]interface{}, tierID common.Hash) error {
	if event == nil || event.BlockNumber == 0 {
		return errors.New("ScaleTierUpdated missing block number")
	}
	// ScaleTierUpdated and ScaleTierVersionUpdated in the event receipt are the
	// immutable historical facts. Dependency integrity is a separate snapshot of
	// the currently deployed contracts. Some RPC providers prune historical state,
	// so read the latest block and persist its height with the integrity snapshot.
	latest, err := LatestBlockNumber(ctx, s.client)
	if err != nil {
		return fmt.Errorf("read latest block for dependency-integrity snapshot: %w", err)
	}
	block := new(big.Int).SetUint64(latest)
	integritySnapshotBlock := latest
	platform := common.HexToAddress(event.ContractAddress)
	platformCalls := []struct {
		method string
		args   []interface{}
	}{
		{method: "curveCodeHashByTier", args: []interface{}{tierID}},
		{method: "curveRegistry"},
		{method: "trustedGraduationAdapter"},
		{method: "trustedGraduationAdapterCodeHash"},
	}
	results, err := s.batchABIViews(ctx, s.platformABI, platform, block, platformCalls)
	if err != nil {
		return err
	}
	frozenCurveHash, okFrozen := results[0][0].([32]byte)
	registry, okRegistry := results[1][0].(common.Address)
	trustedAdapter, okAdapter := results[2][0].(common.Address)
	trustedAdapterHash, okAdapterHash := results[3][0].([32]byte)
	if !okFrozen || !okRegistry || registry == (common.Address{}) || !okAdapter || trustedAdapter == (common.Address{}) || !okAdapterHash || trustedAdapterHash == ([32]byte{}) {
		return errors.New("invalid platform dependency-integrity getters")
	}
	payload["curveCodeHash"] = common.BytesToHash(frozenCurveHash[:]).Hex()
	payload["integritySnapshotBlock"] = strconv.FormatUint(integritySnapshotBlock, 10)
	enabled, _ := payload["enabled"].(bool)
	if !enabled {
		payload["curveRuntimeCodeHash"] = common.Hash{}.Hex()
		payload["curveFactoryCreated"] = false
		payload["curveRegistered"] = false
		payload["curveProductionTable"] = false
		payload["dependencyIntegrityVerified"] = false
		return nil
	}

	curveAddressText, _ := payload["curveTable"].(string)
	adapterAddressText, _ := payload["graduationAdapter"].(string)
	paramsHashText, _ := payload["curveParamsHash"].(string)
	pointsHashText, _ := payload["curvePointsHash"].(string)
	if !common.IsHexAddress(curveAddressText) || !common.IsHexAddress(adapterAddressText) || len(paramsHashText) != 66 || len(pointsHashText) != 66 {
		return errors.New("ScaleTierUpdated has invalid dependency fields")
	}
	curveTable := common.HexToAddress(curveAddressText)
	adapter := common.HexToAddress(adapterAddressText)
	paramsHash := common.HexToHash(paramsHashText)
	pointsHash := common.HexToHash(pointsHashText)
	curveRuntimeHash, err := runtimeCodeHash(ctx, s.client, curveTable, block)
	if err != nil {
		return err
	}
	adapterRuntimeHash, err := runtimeCodeHash(ctx, s.client, adapter, block)
	if err != nil {
		return err
	}

	registryCalls := []struct {
		method string
		args   []interface{}
	}{
		{method: "factoryCreated", args: []interface{}{curveTable}},
		{method: "isRegistered", args: []interface{}{curveTable, paramsHash, pointsHash}},
		{method: "registrations", args: []interface{}{curveTable}},
	}
	registryResults, err := s.batchABIViews(ctx, s.registryABI, registry, block, registryCalls)
	if err != nil {
		return err
	}
	factoryCreated, okFactory := registryResults[0][0].(bool)
	registered, okRegistered := registryResults[1][0].(bool)
	registeredParamsHash, okParams := registryResults[2][0].([32]byte)
	registeredPointsHash, okPoints := registryResults[2][1].([32]byte)
	registeredCodeHash, okCodeHash := registryResults[2][2].([32]byte)
	productionTable, okProduction := registryResults[2][3].(bool)
	curveResults, err := s.batchABIViews(ctx, s.curveABI, curveTable, block, []struct {
		method string
		args   []interface{}
	}{
		{method: "finalized"},
		{method: "pointCount"},
		{method: "productionTable"},
		{method: "paramsHash"},
		{method: "pointsHash"},
	})
	if err != nil {
		return err
	}
	curveFinalized, okFinalized := curveResults[0][0].(bool)
	curvePointCount, okPointCount := curveResults[1][0].(*big.Int)
	curveProductionTable, okCurveProduction := curveResults[2][0].(bool)
	curveParamsHash, okCurveParams := curveResults[3][0].([32]byte)
	curvePointsHash, okCurvePoints := curveResults[4][0].([32]byte)

	adapterCalls := []struct {
		method string
		args   []interface{}
	}{
		{method: "positionManager"},
		{method: "poolManager"},
		{method: "permit2"},
		{method: "dependencyCodeHashes"},
	}
	adapterResults, err := s.batchABIViews(ctx, s.adapterABI, adapter, block, adapterCalls)
	if err != nil {
		return err
	}
	positionManager, okPositionManager := adapterResults[0][0].(common.Address)
	poolManager, okPoolManager := adapterResults[1][0].(common.Address)
	permit2, okPermit2 := adapterResults[2][0].(common.Address)
	positionManagerHash, okPositionHash := adapterResults[3][0].([32]byte)
	poolManagerHash, okPoolHash := adapterResults[3][1].([32]byte)
	permit2Hash, okPermit2Hash := adapterResults[3][2].([32]byte)
	if !okPositionManager || !okPoolManager || !okPermit2 || !okPositionHash || !okPoolHash || !okPermit2Hash {
		return errors.New("invalid adapter dependency-integrity getters")
	}
	positionRuntimeHash, err := runtimeCodeHash(ctx, s.client, positionManager, block)
	if err != nil {
		return err
	}
	poolRuntimeHash, err := runtimeCodeHash(ctx, s.client, poolManager, block)
	if err != nil {
		return err
	}
	permit2RuntimeHash, err := runtimeCodeHash(ctx, s.client, permit2, block)
	if err != nil {
		return err
	}

	frozenCurveHashHex := common.BytesToHash(frozenCurveHash[:]).Hex()
	registeredCodeHashHex := common.BytesToHash(registeredCodeHash[:]).Hex()
	trustedAdapterHashHex := common.BytesToHash(trustedAdapterHash[:]).Hex()
	integrityVerified := okFactory && factoryCreated && okRegistered && registered && okParams && okPoints && okCodeHash && okProduction &&
		okFinalized && curveFinalized && okPointCount && curvePointCount != nil && curvePointCount.Cmp(big.NewInt(513)) == 0 &&
		okCurveProduction && curveProductionTable == productionTable && okCurveParams && curveParamsHash == paramsHash && okCurvePoints && curvePointsHash == pointsHash &&
		registeredParamsHash == paramsHash && registeredPointsHash == pointsHash && strings.EqualFold(registeredCodeHashHex, frozenCurveHashHex) &&
		strings.EqualFold(curveRuntimeHash, frozenCurveHashHex) && adapter == trustedAdapter && strings.EqualFold(adapterRuntimeHash, trustedAdapterHashHex) &&
		strings.EqualFold(positionRuntimeHash, common.BytesToHash(positionManagerHash[:]).Hex()) &&
		strings.EqualFold(poolRuntimeHash, common.BytesToHash(poolManagerHash[:]).Hex()) &&
		strings.EqualFold(permit2RuntimeHash, common.BytesToHash(permit2Hash[:]).Hex())
	if !integrityVerified {
		return errors.New("ScaleTierUpdated dependency integrity verification failed")
	}
	payload["curveRuntimeCodeHash"] = curveRuntimeHash
	payload["curveFactoryCreated"] = factoryCreated
	payload["curveRegistered"] = registered
	payload["curveProductionTable"] = productionTable
	payload["dependencyIntegrityVerified"] = true
	return nil
}

func (s *EventScanner) batchABIViews(ctx context.Context, contractABI abi.ABI, target common.Address, block *big.Int, calls []struct {
	method string
	args   []interface{}
}) ([][]interface{}, error) {
	contractCalls := make([]ContractCall, 0, len(calls))
	for _, call := range calls {
		data, err := contractABI.Pack(call.method, call.args...)
		if err != nil {
			return nil, err
		}
		contractCalls = append(contractCalls, ContractCall{Target: target, Data: data})
	}
	results, err := BatchContractCalls(ctx, s.client, s.chainID, block, contractCalls)
	if err != nil {
		return nil, err
	}
	decoded := make([][]interface{}, len(calls))
	for index, call := range calls {
		if results[index].Err != nil {
			return nil, fmt.Errorf("%s call failed: %w", call.method, results[index].Err)
		}
		decoded[index], err = contractABI.Unpack(call.method, results[index].Data)
		if err != nil || len(decoded[index]) == 0 {
			return nil, fmt.Errorf("invalid %s response", call.method)
		}
	}
	return decoded, nil
}

func runtimeCodeHash(ctx context.Context, client *ethclient.Client, address common.Address, block *big.Int) (string, error) {
	code, err := client.CodeAt(ctx, address, block)
	if err != nil {
		return "", err
	}
	if len(code) == 0 {
		return "", fmt.Errorf("contract %s has no runtime code", address.Hex())
	}
	return crypto.Keccak256Hash(code).Hex(), nil
}

func findScaleTierVersionInReceipt(platformABI abi.ABI, receipt *types.Receipt, target common.Address, tierID common.Hash, afterLogIndex uint) (*big.Int, error) {
	if receipt == nil {
		return nil, errors.New("ScaleTierUpdated transaction receipt is nil")
	}
	versionEvent, ok := platformABI.Events["ScaleTierVersionUpdated"]
	if !ok {
		return nil, errors.New("ScaleTierVersionUpdated event missing from platform ABI")
	}
	for _, entry := range receipt.Logs {
		if entry == nil || entry.Address != target || entry.Index <= afterLogIndex || len(entry.Topics) < 2 || entry.Topics[0] != versionEvent.ID || entry.Topics[1] != tierID {
			continue
		}
		values := map[string]interface{}{}
		if err := platformABI.UnpackIntoMap(values, versionEvent.Name, entry.Data); err != nil {
			return nil, err
		}
		version := valueAsBigInt(values["version"])
		if version.Sign() <= 0 {
			return nil, errors.New("ScaleTierVersionUpdated has invalid version")
		}
		return version, nil
	}
	return nil, errors.New("ScaleTierUpdated transaction is missing matching ScaleTierVersionUpdated")
}

func (s *EventScanner) enrichProposalSnapshotEpoch(ctx context.Context, event *models.IndexedChainEvent) error {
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
	// The mapping entry is assigned once when the proposal is created and never changes.
	out, err := s.client.CallContract(ctx, ethereum.CallMsg{To: &target, Data: data}, nil)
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

func (s *EventScanner) enrichAltTokenDecimals(ctx context.Context, event *models.IndexedChainEvent) error {
	if event == nil || !common.IsHexAddress(event.ProjectAddress) {
		return nil
	}
	cacheKey := fmt.Sprintf("%d:%s", s.chainID, strings.ToLower(event.ProjectAddress))
	if decimals, ok := eventAltTokenDecimalsCache.get(cacheKey); ok {
		return setEventAltTokenDecimals(event, decimals)
	}
	projectTarget := common.HexToAddress(event.ProjectAddress)
	data, err := s.projectABI.Pack("altToken")
	if err != nil {
		return err
	}
	// altToken is fixed during project initialization, so an archive-node call is unnecessary.
	out, err := s.client.CallContract(ctx, ethereum.CallMsg{To: &projectTarget, Data: data}, nil)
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
		metadataOut, callErr := s.client.CallContract(ctx, ethereum.CallMsg{To: &token, Data: metadataData}, nil)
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
	eventAltTokenDecimalsCache.set(cacheKey, decimals, 24*time.Hour)
	return setEventAltTokenDecimals(event, decimals)
}

func setEventAltTokenDecimals(event *models.IndexedChainEvent, decimals uint8) error {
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
	case "TransactionSubmitted", "TransactionApproved", "TransactionExecuted", "SignerAdded", "SignerRemoved", "SignerReplaced", "ThresholdUpdated", "RevenueRecipientUpdated":
		return true
	default:
		return false
	}
}

func (s *EventScanner) enrichMultisigConfigVersion(ctx context.Context, event *models.IndexedChainEvent, txHash common.Hash) error {
	if event == nil || !common.IsHexAddress(event.ContractAddress) {
		return nil
	}
	payload := map[string]interface{}{}
	if err := json.Unmarshal([]byte(event.RawJSON), &payload); err != nil {
		return err
	}
	var version *big.Int
	if strings.HasPrefix(event.EventName, "Transaction") {
		transactionIDText, _ := payload["transactionId"].(string)
		transactionID, ok := new(big.Int).SetString(strings.TrimSpace(transactionIDText), 10)
		if !ok || transactionID.Sign() < 0 {
			return errors.New("multisig transaction event missing transactionId")
		}
		var err error
		version, err = s.multisigTransactionConfigVersion(ctx, common.HexToAddress(event.ContractAddress), transactionID)
		if err != nil {
			return err
		}
	} else {
		transaction, err := s.transaction(ctx, txHash)
		if err != nil {
			return err
		}
		if transaction.To() == nil {
			// Constructor signer and threshold events happen before configVersion ever increments.
			version = new(big.Int)
		} else {
			transactionID, err := s.multisigConfigTransactionID(ctx, common.HexToAddress(event.ContractAddress), txHash)
			if err != nil {
				return err
			}
			version, err = s.multisigTransactionConfigVersion(ctx, common.HexToAddress(event.ContractAddress), transactionID)
			if err != nil {
				return err
			}
			version = new(big.Int).Add(version, big.NewInt(1))
		}
	}
	payload["configVersion"] = version.String()
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	event.RawJSON = string(raw)
	return nil
}

func (s *EventScanner) multisigTransactionConfigVersion(ctx context.Context, target common.Address, transactionID *big.Int) (*big.Int, error) {
	cacheKey := fmt.Sprintf("%d:%s:%s", s.chainID, strings.ToLower(target.Hex()), transactionID.String())
	if cached, ok := multisigConfigVersionCache.get(cacheKey); ok && cached != nil {
		return new(big.Int).Set(cached), nil
	}
	data, err := s.multisigABI.Pack("transactions", transactionID)
	if err != nil {
		return nil, err
	}
	out, err := s.client.CallContract(ctx, ethereum.CallMsg{To: &target, Data: data}, nil)
	if err != nil {
		return nil, err
	}
	values, err := s.multisigABI.Unpack("transactions", out)
	if err != nil {
		return nil, err
	}
	if len(values) <= 4 {
		return nil, errors.New("unexpected multisig transaction response")
	}
	version := valueAsBigInt(values[4])
	multisigConfigVersionCache.set(cacheKey, new(big.Int).Set(version), 24*time.Hour)
	return version, nil
}

func (s *EventScanner) multisigConfigTransactionID(ctx context.Context, target common.Address, txHash common.Hash) (*big.Int, error) {
	receipt, err := s.transactionReceipt(ctx, txHash)
	if err != nil {
		return nil, err
	}
	executedEvent, ok := s.multisigABI.Events["TransactionExecuted"]
	if !ok {
		return nil, errors.New("TransactionExecuted event missing from multisig ABI")
	}
	for _, entry := range receipt.Logs {
		if entry == nil || entry.Address != target || len(entry.Topics) < 2 || entry.Topics[0] != executedEvent.ID {
			continue
		}
		return new(big.Int).SetBytes(entry.Topics[1].Bytes()), nil
	}
	return nil, errors.New("multisig config event missing TransactionExecuted in receipt")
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
	params, source, err := s.createProjectParamsFromTransaction(ctx, txHash)
	if err != nil || params == nil {
		params, err = s.createProjectParamsFromSnapshot(ctx, event.ProjectAddress, event.BlockNumber)
		if err != nil {
			return fmt.Errorf("resolve ProjectCreated parameters from project snapshot: %w", err)
		}
		source = "project_snapshot"
	}
	payload := map[string]interface{}{}
	_ = json.Unmarshal([]byte(event.RawJSON), &payload)
	payload["createParams"] = params
	payload["createParamsSource"] = source
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	event.RawJSON = string(raw)
	return nil
}

func (s *EventScanner) createProjectParamsFromTransaction(ctx context.Context, txHash common.Hash) (map[string]interface{}, string, error) {
	tx, err := s.transaction(ctx, txHash)
	if err != nil || len(tx.Data()) < 4 {
		return nil, "", err
	}
	method, err := s.platformABI.MethodById(tx.Data()[:4])
	if err != nil || method.Name != "createProject" {
		return nil, "", nil
	}
	values, err := method.Inputs.Unpack(tx.Data()[4:])
	if err != nil {
		return nil, "", err
	}
	if len(values) != 1 {
		return nil, "", fmt.Errorf("unexpected createProject argument count %d", len(values))
	}
	tuple := method.Inputs[0].Type
	reflected := reflect.Indirect(reflect.ValueOf(values[0]))
	if reflected.Kind() != reflect.Struct || reflected.NumField() != len(tuple.TupleRawNames) {
		return nil, "", errors.New("unexpected createProject tuple")
	}
	params := make(map[string]interface{}, reflected.NumField())
	for i, name := range tuple.TupleRawNames {
		params[name] = stringifyABIValue(reflected.Field(i).Interface())
	}
	return params, "transaction_calldata", nil
}

func (s *EventScanner) createProjectParamsFromSnapshot(ctx context.Context, projectAddress string, blockNumber uint64) (map[string]interface{}, error) {
	if !common.IsHexAddress(projectAddress) {
		return nil, errors.New("ProjectCreated project address is invalid")
	}
	calls := []struct {
		method string
		args   []interface{}
	}{
		{method: "nodeCount"},
		{method: "nodePrice"},
		{method: "maxNodesPerAddress"},
		{method: "altToken"},
		{method: "altTokenPerNode"},
		{method: "minSingleBuy"},
		{method: "feeNodeBps"},
		{method: "feeIssuerBps"},
		{method: "taxPolicy"},
	}
	values, err := s.batchABIViews(
		ctx,
		s.projectABI,
		common.HexToAddress(projectAddress),
		new(big.Int).SetUint64(blockNumber),
		calls,
	)
	if err != nil {
		return nil, err
	}
	if len(values) != len(calls) || len(values[8]) != 4 {
		return nil, errors.New("unexpected project creation snapshot")
	}
	params := make(map[string]interface{}, 10)
	for index, name := range []string{
		"nodeCount",
		"nodePrice",
		"maxNodesPerAddress",
		"altToken",
		"altTokenPerNode",
		"minSingleBuy",
		"feeNodeBps",
		"feeIssuerBps",
	} {
		params[name] = stringifyABIValue(values[index][0])
	}
	params["taxNodeBps"] = stringifyABIValue(values[8][1])
	params["taxIssuerBps"] = stringifyABIValue(values[8][2])
	return params, nil
}

func (s *EventScanner) transactionReceipt(ctx context.Context, hash common.Hash) (*types.Receipt, error) {
	cacheKey := fmt.Sprintf("%d:%s", s.chainID, strings.ToLower(hash.Hex()))
	if cached, ok := eventReceiptCache.get(cacheKey); ok && cached != nil {
		return cached, nil
	}
	receipt, err := s.client.TransactionReceipt(ctx, hash)
	if err != nil {
		return nil, err
	}
	eventReceiptCache.set(cacheKey, receipt, 30*time.Minute)
	return receipt, nil
}

func (s *EventScanner) transaction(ctx context.Context, hash common.Hash) (*types.Transaction, error) {
	cacheKey := fmt.Sprintf("%d:%s", s.chainID, strings.ToLower(hash.Hex()))
	if cached, ok := eventTransactionCache.get(cacheKey); ok && cached != nil {
		return cached, nil
	}
	transaction, pending, err := s.client.TransactionByHash(ctx, hash)
	if err != nil {
		return nil, err
	}
	if pending {
		return nil, errors.New("indexed transaction is still pending")
	}
	eventTransactionCache.set(cacheKey, transaction, 30*time.Minute)
	return transaction, nil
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
		case uint64:
			output[key] = strconv.FormatUint(typed, 10)
		case uint32:
			output[key] = strconv.FormatUint(uint64(typed), 10)
		case uint16:
			output[key] = strconv.FormatUint(uint64(typed), 10)
		case uint8:
			output[key] = strconv.FormatUint(uint64(typed), 10)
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
