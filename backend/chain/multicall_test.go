package chain

import (
	"context"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/ethclient"
	"github.com/ethereum/go-ethereum/rpc"
)

func TestBatchContractCallsUsesOneMulticallOnRobinhoodMainnet(t *testing.T) {
	parsed, err := abi.JSON(strings.NewReader(multicall3ABIJSON))
	if err != nil {
		t.Fatalf("parse Multicall3 ABI: %v", err)
	}
	requestCount := 0
	target := common.HexToAddress("0x1111111111111111111111111111111111111111")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		requestCount++
		var rpcRequest struct {
			JSONRPC string            `json:"jsonrpc"`
			ID      json.RawMessage   `json:"id"`
			Method  string            `json:"method"`
			Params  []json.RawMessage `json:"params"`
		}
		if err := json.NewDecoder(request.Body).Decode(&rpcRequest); err != nil {
			t.Errorf("decode request: %v", err)
			return
		}
		if rpcRequest.Method != "eth_call" {
			t.Errorf("method = %s, want eth_call", rpcRequest.Method)
		}
		var callArg struct {
			To    string `json:"to"`
			Data  string `json:"data"`
			Input string `json:"input"`
		}
		if err := json.Unmarshal(rpcRequest.Params[0], &callArg); err != nil {
			t.Errorf("decode call: %v", err)
			return
		}
		if !strings.EqualFold(callArg.To, multicall3Address) {
			t.Errorf("target = %s, want Multicall3", callArg.To)
		}
		callData := callArg.Data
		if callData == "" {
			callData = callArg.Input
		}
		data := common.FromHex(callData)
		if len(data) < 4 || string(data[:4]) != string(parsed.Methods["aggregate3"].ID) {
			t.Errorf("unexpected Multicall3 calldata")
			return
		}
		inputValues, err := parsed.Methods["aggregate3"].Inputs.Unpack(data[4:])
		if err != nil || len(inputValues) != 1 {
			t.Errorf("decode Multicall3 inputs: %v", err)
			return
		}
		converted := abi.ConvertType(inputValues[0], new([]multicall3Call)).(*[]multicall3Call)
		if len(*converted) != 2 || (*converted)[0].Target != target || (*converted)[1].Target != target {
			t.Errorf("unexpected subcalls: %#v", converted)
			return
		}
		output, err := parsed.Methods["aggregate3"].Outputs.Pack([]multicall3Result{
			{Success: true, ReturnData: big.NewInt(11).FillBytes(make([]byte, 32))},
			{Success: true, ReturnData: big.NewInt(22).FillBytes(make([]byte, 32))},
		})
		if err != nil {
			t.Errorf("pack response: %v", err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"jsonrpc": "2.0", "id": json.RawMessage(rpcRequest.ID), "result": hexutil.Encode(output),
		})
	}))
	defer server.Close()

	rpcClient, err := rpc.DialHTTP(server.URL)
	if err != nil {
		t.Fatalf("dial mock RPC: %v", err)
	}
	defer rpcClient.Close()
	multicallUnavailableCache = newBoundedTTLCache[bool](16)
	_ = rpcMulticallSnapshot(true)
	results, err := BatchContractCalls(context.Background(), ethclient.NewClient(rpcClient), 4663, big.NewInt(123), []ContractCall{
		{Target: target, Data: []byte{0x01}},
		{Target: target, Data: []byte{0x02}},
	})
	if err != nil {
		t.Fatalf("batch calls: %v", err)
	}
	if requestCount != 1 {
		t.Fatalf("request count = %d, want one Multicall3 eth_call", requestCount)
	}
	if len(results) != 2 || new(big.Int).SetBytes(results[0].Data).Cmp(big.NewInt(11)) != 0 || new(big.Int).SetBytes(results[1].Data).Cmp(big.NewInt(22)) != 0 {
		t.Fatalf("unexpected results: %#v", results)
	}
	stats := rpcMulticallSnapshot(true)
	if stats.AggregatedBatches != 1 || stats.AggregatedCalls != 2 || stats.EstimatedMethodsSaved != 1 || stats.FallbackBatches != 0 {
		t.Fatalf("unexpected Multicall3 stats: %#v", stats)
	}
}

func TestBatchContractCallsFallsBackWhenMulticallFails(t *testing.T) {
	requestCount := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		requestCount++
		var raw json.RawMessage
		if err := json.NewDecoder(request.Body).Decode(&raw); err != nil {
			t.Errorf("decode request: %v", err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if len(raw) > 0 && raw[0] == '{' {
			var call struct {
				ID json.RawMessage `json:"id"`
			}
			_ = json.Unmarshal(raw, &call)
			_ = json.NewEncoder(w).Encode(map[string]interface{}{
				"jsonrpc": "2.0", "id": json.RawMessage(call.ID),
				"error": map[string]interface{}{"code": -32000, "message": "multicall unavailable"},
			})
			return
		}
		var calls []struct {
			ID json.RawMessage `json:"id"`
		}
		if err := json.Unmarshal(raw, &calls); err != nil {
			t.Errorf("decode fallback batch: %v", err)
			return
		}
		responses := make([]map[string]interface{}, len(calls))
		for index, call := range calls {
			responses[index] = map[string]interface{}{
				"jsonrpc": "2.0", "id": json.RawMessage(call.ID), "result": hexutil.Encode(big.NewInt(int64(index + 1)).FillBytes(make([]byte, 32))),
			}
		}
		_ = json.NewEncoder(w).Encode(responses)
	}))
	defer server.Close()

	rpcClient, err := rpc.DialHTTP(server.URL)
	if err != nil {
		t.Fatalf("dial mock RPC: %v", err)
	}
	defer rpcClient.Close()
	multicallUnavailableCache = newBoundedTTLCache[bool](16)
	_ = rpcMulticallSnapshot(true)
	target := common.HexToAddress("0x1111111111111111111111111111111111111111")
	results, err := BatchContractCalls(context.Background(), ethclient.NewClient(rpcClient), 11155111, big.NewInt(123), []ContractCall{
		{Target: target, Data: []byte{0x01}},
		{Target: target, Data: []byte{0x02}},
	})
	if err != nil {
		t.Fatalf("fallback calls: %v", err)
	}
	if requestCount != 2 || len(results) != 2 || new(big.Int).SetBytes(results[1].Data).Cmp(big.NewInt(2)) != 0 {
		t.Fatalf("request count=%d results=%#v", requestCount, results)
	}
	stats := rpcMulticallSnapshot(true)
	if stats.AggregateErrors != 1 || stats.FallbackBatches != 1 || stats.AggregatedBatches != 0 {
		t.Fatalf("unexpected fallback stats: %#v", stats)
	}
}

func TestBatchContractCallsUsesMulticallOnSepolia(t *testing.T) {
	multicallUnavailableCache = newBoundedTTLCache[bool](16)
	_ = rpcMulticallSnapshot(true)
	parsed, err := abi.JSON(strings.NewReader(multicall3ABIJSON))
	if err != nil {
		t.Fatalf("parse Multicall3 ABI: %v", err)
	}
	requestCount := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		requestCount++
		var rpcRequest struct {
			ID     json.RawMessage   `json:"id"`
			Method string            `json:"method"`
			Params []json.RawMessage `json:"params"`
		}
		if err := json.NewDecoder(request.Body).Decode(&rpcRequest); err != nil {
			t.Errorf("decode request: %v", err)
			return
		}
		var callArg struct {
			To    string `json:"to"`
			Data  string `json:"data"`
			Input string `json:"input"`
		}
		if err := json.Unmarshal(rpcRequest.Params[0], &callArg); err != nil {
			t.Errorf("decode call: %v", err)
			return
		}
		if !strings.EqualFold(callArg.To, multicall3Address) {
			t.Errorf("target = %s, want Multicall3", callArg.To)
		}
		callData := callArg.Data
		if callData == "" {
			callData = callArg.Input
		}
		data := common.FromHex(callData)
		if len(data) < 4 {
			t.Errorf("invalid Multicall3 calldata")
			return
		}
		values, err := parsed.Methods["aggregate3"].Inputs.Unpack(data[4:])
		if err != nil {
			t.Errorf("decode Multicall3 inputs: %v", err)
			return
		}
		calls := abi.ConvertType(values[0], new([]multicall3Call)).(*[]multicall3Call)
		results := make([]multicall3Result, len(*calls))
		for index := range results {
			results[index] = multicall3Result{
				Success:    true,
				ReturnData: big.NewInt(int64(index + 1)).FillBytes(make([]byte, 32)),
			}
		}
		output, err := parsed.Methods["aggregate3"].Outputs.Pack(results)
		if err != nil {
			t.Errorf("pack response: %v", err)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"jsonrpc": "2.0", "id": json.RawMessage(rpcRequest.ID), "result": hexutil.Encode(output),
		})
	}))
	defer server.Close()

	rpcClient, err := rpc.DialHTTP(server.URL)
	if err != nil {
		t.Fatalf("dial mock RPC: %v", err)
	}
	defer rpcClient.Close()
	target := common.HexToAddress("0x1111111111111111111111111111111111111111")
	calls := make([]ContractCall, 7)
	for index := range calls {
		calls[index] = ContractCall{Target: target, Data: []byte{byte(index + 1)}}
	}
	results, err := BatchContractCalls(context.Background(), ethclient.NewClient(rpcClient), 11155111, nil, calls)
	if err != nil {
		t.Fatalf("batch calls: %v", err)
	}
	if requestCount != 1 || len(results) != len(calls) {
		t.Fatalf("request count=%d results=%d", requestCount, len(results))
	}
}

func TestRPCBatchContractCallsChunksProviderBatches(t *testing.T) {
	requestCount := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		requestCount++
		var calls []struct {
			ID json.RawMessage `json:"id"`
		}
		if err := json.NewDecoder(request.Body).Decode(&calls); err != nil {
			t.Errorf("decode batch: %v", err)
			return
		}
		if len(calls) > rpcBatchMaxEntries {
			t.Errorf("batch size = %d, max = %d", len(calls), rpcBatchMaxEntries)
		}
		responses := make([]map[string]interface{}, len(calls))
		for index, call := range calls {
			responses[index] = map[string]interface{}{
				"jsonrpc": "2.0",
				"id":      json.RawMessage(call.ID),
				"result":  hexutil.Encode(big.NewInt(int64(requestCount*10 + index)).FillBytes(make([]byte, 32))),
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(responses)
	}))
	defer server.Close()

	rpcClient, err := rpc.DialHTTP(server.URL)
	if err != nil {
		t.Fatalf("dial mock RPC: %v", err)
	}
	defer rpcClient.Close()
	target := common.HexToAddress("0x1111111111111111111111111111111111111111")
	calls := make([]ContractCall, 7)
	for index := range calls {
		calls[index] = ContractCall{Target: target, Data: []byte{byte(index + 1)}}
	}
	results, err := rpcBatchContractCalls(context.Background(), ethclient.NewClient(rpcClient), nil, calls)
	if err != nil {
		t.Fatalf("batch calls: %v", err)
	}
	if requestCount != 3 || len(results) != len(calls) {
		t.Fatalf("request count=%d results=%d", requestCount, len(results))
	}
}
