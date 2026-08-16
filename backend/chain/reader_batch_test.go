package chain

import (
	"context"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/ethclient"
	"github.com/ethereum/go-ethereum/rpc"

	"seedx-launchpad/backend/chainabi"
)

func TestBatchProjectViewsUsesSingleJSONRPCBatch(t *testing.T) {
	parsedABI, err := chainabi.Project()
	if err != nil {
		t.Fatalf("parse ABI: %v", err)
	}
	requestCount := 0
	itemCount := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		requestCount++
		var calls []struct {
			JSONRPC string            `json:"jsonrpc"`
			ID      json.RawMessage   `json:"id"`
			Method  string            `json:"method"`
			Params  []json.RawMessage `json:"params"`
		}
		if err := json.NewDecoder(request.Body).Decode(&calls); err != nil {
			t.Errorf("decode batch: %v", err)
			return
		}
		itemCount = len(calls)
		responses := make([]map[string]interface{}, 0, len(calls))
		for _, call := range calls {
			var callArg struct {
				Data string `json:"data"`
			}
			_ = json.Unmarshal(call.Params[0], &callArg)
			var output []byte
			switch callArg.Data {
			case hexutil.Encode(parsedABI.Methods["projectState"].ID):
				output, _ = parsedABI.Methods["projectState"].Outputs.Pack(uint8(2))
			case hexutil.Encode(parsedABI.Methods["currentPrice"].ID):
				output, _ = parsedABI.Methods["currentPrice"].Outputs.Pack(big.NewInt(123))
			default:
				t.Errorf("unexpected calldata: %s", callArg.Data)
			}
			responses = append(responses, map[string]interface{}{
				"jsonrpc": "2.0",
				"id":      json.RawMessage(call.ID),
				"result":  hexutil.Encode(output),
			})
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
	reader := &RPCProjectChainReader{client: ethclient.NewClient(rpcClient), chainID: 1, abi: parsedABI}
	values, err := reader.batchProjectViews(context.Background(), "0x1111111111111111111111111111111111111111", 123, []string{"projectState", "currentPrice"})
	if err != nil {
		t.Fatalf("batch views: %v", err)
	}
	if requestCount != 1 || itemCount != 2 {
		t.Fatalf("requests=%d items=%d, want one request with two calls", requestCount, itemCount)
	}
	if values["projectState"][0].(uint8) != 2 || values["currentPrice"][0].(*big.Int).Cmp(big.NewInt(123)) != 0 {
		t.Fatalf("unexpected decoded values: %#v", values)
	}
}

func TestBatchProjectViewsRejectsPartialRPCFailure(t *testing.T) {
	parsedABI, err := chainabi.Project()
	if err != nil {
		t.Fatalf("parse ABI: %v", err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		var calls []struct {
			ID json.RawMessage `json:"id"`
		}
		if err := json.NewDecoder(request.Body).Decode(&calls); err != nil {
			t.Errorf("decode batch: %v", err)
			return
		}
		responses := []map[string]interface{}{
			{"jsonrpc": "2.0", "id": json.RawMessage(calls[0].ID), "error": map[string]interface{}{"code": -32000, "message": "upstream read failed"}},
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
	reader := &RPCProjectChainReader{client: ethclient.NewClient(rpcClient), chainID: 1, abi: parsedABI}
	_, err = reader.batchProjectViews(context.Background(), "0x1111111111111111111111111111111111111111", 123, []string{"projectState"})
	if err == nil || !strings.Contains(err.Error(), "projectState eth_call failed") {
		t.Fatalf("partial RPC failure was not propagated: %v", err)
	}
}

func TestBatchProjectCallsPacksAddressArgumentsInSingleBatch(t *testing.T) {
	parsedABI, err := chainabi.Project()
	if err != nil {
		t.Fatalf("parse ABI: %v", err)
	}
	user := common.HexToAddress("0x2222222222222222222222222222222222222222")
	feesCall, err := parsedABI.Pack("claimableFees", user)
	if err != nil {
		t.Fatalf("pack claimableFees: %v", err)
	}
	positionCall, err := parsedABI.Pack("pledgePosition", user)
	if err != nil {
		t.Fatalf("pack pledgePosition: %v", err)
	}
	requestCount := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		requestCount++
		var calls []struct {
			ID     json.RawMessage   `json:"id"`
			Params []json.RawMessage `json:"params"`
		}
		if err := json.NewDecoder(request.Body).Decode(&calls); err != nil {
			t.Errorf("decode batch: %v", err)
			return
		}
		if len(calls) != 2 {
			t.Errorf("batch item count = %d, want 2", len(calls))
		}
		responses := make([]map[string]interface{}, 0, len(calls))
		for _, call := range calls {
			var callArg struct {
				Data string `json:"data"`
			}
			_ = json.Unmarshal(call.Params[0], &callArg)
			var output []byte
			switch callArg.Data {
			case hexutil.Encode(feesCall):
				output, _ = parsedABI.Methods["claimableFees"].Outputs.Pack(big.NewInt(25))
			case hexutil.Encode(positionCall):
				output, _ = parsedABI.Methods["pledgePosition"].Outputs.Pack(big.NewInt(7), big.NewInt(3), big.NewInt(2))
			default:
				t.Errorf("unexpected calldata: %s", callArg.Data)
			}
			responses = append(responses, map[string]interface{}{
				"jsonrpc": "2.0",
				"id":      json.RawMessage(call.ID),
				"result":  hexutil.Encode(output),
			})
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
	reader := &RPCProjectChainReader{client: ethclient.NewClient(rpcClient), chainID: 1, abi: parsedABI}
	values, err := reader.batchProjectCalls(context.Background(), "0x1111111111111111111111111111111111111111", 123, []projectViewCall{
		{method: "claimableFees", args: []interface{}{user}},
		{method: "pledgePosition", args: []interface{}{user}},
	})
	if err != nil {
		t.Fatalf("batch calls: %v", err)
	}
	if requestCount != 1 {
		t.Fatalf("request count = %d, want 1", requestCount)
	}
	if values["claimableFees"][0].(*big.Int).Cmp(big.NewInt(25)) != 0 || values["pledgePosition"][0].(*big.Int).Cmp(big.NewInt(7)) != 0 {
		t.Fatalf("unexpected decoded values: %#v", values)
	}
}
