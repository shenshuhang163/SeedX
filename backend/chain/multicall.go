package chain

import (
	"context"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"sync"
	"time"

	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/ethclient"
	"github.com/ethereum/go-ethereum/rpc"
)

const (
	multicall3Address  = "0xcA11bde05977b3631167028862bE2a173976CA11"
	rpcBatchMaxEntries = 3
)

const multicall3ABIJSON = `[{"inputs":[{"components":[{"internalType":"address","name":"target","type":"address"},{"internalType":"bool","name":"allowFailure","type":"bool"},{"internalType":"bytes","name":"callData","type":"bytes"}],"internalType":"struct Multicall3.Call3[]","name":"calls","type":"tuple[]"}],"name":"aggregate3","outputs":[{"components":[{"internalType":"bool","name":"success","type":"bool"},{"internalType":"bytes","name":"returnData","type":"bytes"}],"internalType":"struct Multicall3.Result[]","name":"returnData","type":"tuple[]"}],"stateMutability":"payable","type":"function"}]`

type ContractCall struct {
	Target common.Address
	Data   []byte
}

type ContractCallResult struct {
	Data []byte
	Err  error
}

type RPCMulticallSnapshot struct {
	EligibleBatches       int64 `json:"eligibleBatches"`
	AggregatedBatches     int64 `json:"aggregatedBatches"`
	AggregatedCalls       int64 `json:"aggregatedCalls"`
	EstimatedMethodsSaved int64 `json:"estimatedMethodsSaved"`
	FallbackBatches       int64 `json:"fallbackBatches"`
	AggregateErrors       int64 `json:"aggregateErrors"`
	SubcallErrors         int64 `json:"subcallErrors"`
}

type rpcMulticallCounters struct {
	mu       sync.Mutex
	snapshot RPCMulticallSnapshot
}

type multicall3Call struct {
	Target       common.Address
	AllowFailure bool
	CallData     []byte
}

type multicall3Result struct {
	Success    bool
	ReturnData []byte
}

var (
	multicallUnavailableCache = newBoundedTTLCache[bool](16)
	multicallABIOnce          sync.Once
	multicallABI              abi.ABI
	multicallABIErr           error
	multicallCounters         rpcMulticallCounters
)

// BatchContractCalls executes independent read-only calls through Multicall3 on
// configured EVM networks. It falls back to a JSON-RPC batch if Multicall3 is
// temporarily unavailable, preserving availability without multiplying normal
// provider method usage.
func BatchContractCalls(ctx context.Context, client *ethclient.Client, chainID int64, blockNumber *big.Int, calls []ContractCall) ([]ContractCallResult, error) {
	if client == nil {
		return nil, errors.New("RPC client is required")
	}
	if len(calls) == 0 {
		return []ContractCallResult{}, nil
	}
	if len(calls) > 1 && supportsMulticall3(chainID) {
		disabledKey := fmt.Sprintf("%d", chainID)
		aggregateFailed := false
		if _, disabled := multicallUnavailableCache.get(disabledKey); !disabled {
			results, err := aggregateContractCalls(ctx, client, blockNumber, calls)
			if err == nil {
				subcallErrors := int64(0)
				for _, result := range results {
					if result.Err != nil {
						subcallErrors++
					}
				}
				multicallCounters.recordAggregated(int64(len(calls)), subcallErrors)
				return results, nil
			}
			aggregateFailed = true
			multicallUnavailableCache.set(disabledKey, true, 30*time.Second)
		}
		multicallCounters.recordFallback(aggregateFailed)
	}
	return rpcBatchContractCalls(ctx, client, blockNumber, calls)
}

func rpcMulticallSnapshot(reset bool) RPCMulticallSnapshot {
	multicallCounters.mu.Lock()
	defer multicallCounters.mu.Unlock()
	snapshot := multicallCounters.snapshot
	if reset {
		multicallCounters.snapshot = RPCMulticallSnapshot{}
	}
	return snapshot
}

func (c *rpcMulticallCounters) recordAggregated(callCount, subcallErrors int64) {
	c.mu.Lock()
	c.snapshot.EligibleBatches++
	c.snapshot.AggregatedBatches++
	c.snapshot.AggregatedCalls += callCount
	c.snapshot.EstimatedMethodsSaved += callCount - 1
	c.snapshot.SubcallErrors += subcallErrors
	c.mu.Unlock()
}

func (c *rpcMulticallCounters) recordFallback(aggregateFailed bool) {
	c.mu.Lock()
	c.snapshot.EligibleBatches++
	c.snapshot.FallbackBatches++
	if aggregateFailed {
		c.snapshot.AggregateErrors++
	}
	c.mu.Unlock()
}

func supportsMulticall3(chainID int64) bool {
	return chainID == 56 || chainID == 97 || chainID == 4663 || chainID == 11155111
}

func aggregateContractCalls(ctx context.Context, client *ethclient.Client, blockNumber *big.Int, calls []ContractCall) ([]ContractCallResult, error) {
	parsed, err := parsedMulticall3ABI()
	if err != nil {
		return nil, err
	}
	packedCalls := make([]multicall3Call, len(calls))
	for index, call := range calls {
		packedCalls[index] = multicall3Call{Target: call.Target, AllowFailure: true, CallData: call.Data}
	}
	data, err := parsed.Pack("aggregate3", packedCalls)
	if err != nil {
		return nil, err
	}
	target := common.HexToAddress(multicall3Address)
	output, err := client.CallContract(ctx, ethereum.CallMsg{To: &target, Data: data}, blockNumber)
	if err != nil {
		return nil, err
	}
	values, err := parsed.Unpack("aggregate3", output)
	if err != nil || len(values) != 1 {
		if err == nil {
			err = errors.New("unexpected Multicall3 response")
		}
		return nil, err
	}
	converted := abi.ConvertType(values[0], new([]multicall3Result))
	results, ok := converted.(*[]multicall3Result)
	if !ok || results == nil || len(*results) != len(calls) {
		return nil, errors.New("invalid Multicall3 result count")
	}
	outputResults := make([]ContractCallResult, len(*results))
	for index, result := range *results {
		outputResults[index].Data = append([]byte(nil), result.ReturnData...)
		if !result.Success {
			outputResults[index].Err = errors.New("contract call reverted")
		}
	}
	return outputResults, nil
}

func parsedMulticall3ABI() (abi.ABI, error) {
	multicallABIOnce.Do(func() {
		multicallABI, multicallABIErr = abi.JSON(strings.NewReader(multicall3ABIJSON))
	})
	return multicallABI, multicallABIErr
}

func rpcBatchContractCalls(ctx context.Context, client *ethclient.Client, blockNumber *big.Int, calls []ContractCall) ([]ContractCallResult, error) {
	blockTag := interface{}("latest")
	if blockNumber != nil {
		blockTag = hexutil.EncodeBig(blockNumber)
	}
	outputs := make([]hexutil.Bytes, len(calls))
	batch := make([]rpc.BatchElem, len(calls))
	for index, call := range calls {
		batch[index] = rpc.BatchElem{Method: "eth_call", Args: []interface{}{
			map[string]interface{}{"to": call.Target, "data": hexutil.Bytes(call.Data)}, blockTag,
		}, Result: &outputs[index]}
	}
	for start := 0; start < len(batch); start += rpcBatchMaxEntries {
		end := start + rpcBatchMaxEntries
		if end > len(batch) {
			end = len(batch)
		}
		if err := client.Client().BatchCallContext(ctx, batch[start:end]); err != nil {
			return nil, err
		}
	}
	results := make([]ContractCallResult, len(calls))
	for index := range calls {
		results[index] = ContractCallResult{Data: append([]byte(nil), outputs[index]...), Err: batch[index].Error}
	}
	return results, nil
}
