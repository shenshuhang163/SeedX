package chain

import (
	"context"
	"encoding/json"
	"errors"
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

type EventScanner struct {
	client      *ethclient.Client
	chainID     int64
	platformABI abi.ABI
	projectABI  abi.ABI
	multisigABI abi.ABI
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
	client, err := GetSharedClient(rpcURL)
	if err != nil {
		return nil, err
	}
	return &EventScanner{client: client, chainID: chainID, platformABI: platformABI, projectABI: projectABI, multisigABI: multisigABI}, nil
}

func (s *EventScanner) LatestBlock(ctx context.Context) (uint64, error) {
	return s.client.BlockNumber(ctx)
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
		events = append(events, event)
	}
	return events, nil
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
				return models.IndexedChainEvent{}, false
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
		default:
			output[key] = typed
		}
	}
	return output
}
