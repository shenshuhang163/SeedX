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
	"github.com/ethereum/go-ethereum/core/types"
	"github.com/ethereum/go-ethereum/ethclient"
	"github.com/ethereum/go-ethereum/rpc"

	"seedx-launchpad/backend/chainabi"
	"seedx-launchpad/backend/models"
)

func TestParseLogHandlesSeedXPlatformProjectCreated(t *testing.T) {
	platformABI, err := chainabi.Platform()
	if err != nil {
		t.Fatal(err)
	}
	projectABI, err := chainabi.Project()
	if err != nil {
		t.Fatal(err)
	}
	eventABI := platformABI.Events["ProjectCreated"]
	issuer := common.HexToAddress("0x1111111111111111111111111111111111111111")
	project := common.HexToAddress("0x2222222222222222222222222222222222222222")
	scaleTier := common.HexToHash("0x478d756bb22d71bdc5edc92355dddf6a14f2cf4824f978ced7de55b760d354d4")
	curveHash := common.HexToHash("0xccdaeabf14f35971709b60281263b850dfc27d9f251191e9dd4273720c22cc64")
	data, err := eventABI.Inputs.NonIndexed().Pack("SeedX Demo Test", "SDXT", curveHash)
	if err != nil {
		t.Fatal(err)
	}
	scanner := EventScanner{chainID: 97, platformABI: platformABI, projectABI: projectABI}
	event, ok := scanner.parseLog(types.Log{
		Address: common.HexToAddress("0x03C77316D7f6Ce6f746Eedca4f8323fcDA2646f3"),
		Topics:  []common.Hash{eventABI.ID, common.BytesToHash(project.Bytes()), common.BytesToHash(issuer.Bytes()), scaleTier},
		Data:    data, BlockNumber: 115103592, TxHash: common.HexToHash("0xabcdef"), Index: 7,
	})
	if !ok {
		t.Fatal("parseLog returned false")
	}
	if event.ProjectAddress != strings.ToLower(project.Hex()) {
		t.Fatalf("project=%s", event.ProjectAddress)
	}
	if event.UserAddress != strings.ToLower(issuer.Hex()) {
		t.Fatalf("issuer=%s", event.UserAddress)
	}
	if !strings.Contains(event.RawJSON, `"tokenSymbol":"SDXT"`) || !strings.Contains(event.RawJSON, `"scaleTier":"0x478d`) {
		t.Fatalf("unexpected raw json: %s", event.RawJSON)
	}
}

func TestEnrichMultisigTransactionUsesSubmittedConfigVersion(t *testing.T) {
	multisigABI, err := chainabi.Multisig()
	if err != nil {
		t.Fatal(err)
	}
	transactionID := big.NewInt(7)
	expectedCall, err := multisigABI.Pack("transactions", transactionID)
	if err != nil {
		t.Fatal(err)
	}
	output, err := multisigABI.Methods["transactions"].Outputs.Pack(
		common.HexToAddress("0x1111111111111111111111111111111111111111"), big.NewInt(0), []byte{0x12},
		big.NewInt(1), big.NewInt(3), big.NewInt(100), false,
	)
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		var call struct {
			ID     json.RawMessage   `json:"id"`
			Method string            `json:"method"`
			Params []json.RawMessage `json:"params"`
		}
		if err := json.NewDecoder(request.Body).Decode(&call); err != nil {
			t.Errorf("decode RPC request: %v", err)
			return
		}
		var callArg struct {
			Data  string `json:"data"`
			Input string `json:"input"`
		}
		if call.Method != "eth_call" || len(call.Params) == 0 || json.Unmarshal(call.Params[0], &callArg) != nil {
			t.Errorf("unexpected RPC request: method=%s params=%s", call.Method, call.Params)
			return
		}
		calldata := callArg.Data
		if calldata == "" {
			calldata = callArg.Input
		}
		if !strings.EqualFold(calldata, common.Bytes2Hex(expectedCall)) && !strings.EqualFold(calldata, "0x"+common.Bytes2Hex(expectedCall)) {
			t.Errorf("calldata=%s, want transactions(7) %x", calldata, expectedCall)
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]interface{}{
			"jsonrpc": "2.0", "id": json.RawMessage(call.ID), "result": "0x" + common.Bytes2Hex(output),
		})
	}))
	defer server.Close()

	rpcClient, err := rpc.DialHTTP(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer rpcClient.Close()
	scanner := EventScanner{client: ethclient.NewClient(rpcClient), multisigABI: multisigABI}
	event := models.IndexedChainEvent{
		EventName: "TransactionSubmitted", ContractAddress: "0x2222222222222222222222222222222222222222",
		RawJSON: `{"transactionId":"7"}`,
	}
	if err := scanner.enrichMultisigConfigVersion(context.Background(), &event, 123); err != nil {
		t.Fatalf("enrich config version: %v", err)
	}
	if !strings.Contains(event.RawJSON, `"configVersion":"3"`) {
		t.Fatalf("unexpected enriched payload: %s", event.RawJSON)
	}
}
