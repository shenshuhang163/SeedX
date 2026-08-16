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
	scanner := EventScanner{chainID: 11155111, platformABI: platformABI, projectABI: projectABI}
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

func TestPlatformABIRecognizesDeployedProjectCreatedTopic(t *testing.T) {
	platformABI, err := chainabi.Platform()
	if err != nil {
		t.Fatal(err)
	}
	projectABI, err := chainabi.Project()
	if err != nil {
		t.Fatal(err)
	}

	topic := common.HexToHash("0x7a6f9ca87f53663f433cb13fec52a54d67d2321b0f94166e39f01d60f82dbffd")
	event, err := platformABI.EventByID(topic)
	if err != nil {
		t.Fatalf("deployed ProjectCreated topic missing from platform ABI: %v", err)
	}
	if event.Name != "ProjectCreated" {
		t.Fatalf("topic resolved to %s", event.Name)
	}
	if _, err := projectABI.EventByID(topic); err == nil {
		t.Fatal("deployed ProjectCreated topic unexpectedly resolves in project ABI")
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
	if err := scanner.enrichMultisigConfigVersion(context.Background(), &event, common.Hash{}); err != nil {
		t.Fatalf("enrich config version: %v", err)
	}
	if !strings.Contains(event.RawJSON, `"configVersion":"3"`) {
		t.Fatalf("unexpected enriched payload: %s", event.RawJSON)
	}
}

func TestImmutableEventEnrichmentsUseLatestState(t *testing.T) {
	projectABI, err := chainabi.Project()
	if err != nil {
		t.Fatal(err)
	}
	altTokenCall, err := projectABI.Pack("altToken")
	if err != nil {
		t.Fatal(err)
	}
	proposalCall, err := projectABI.Pack("proposalSnapshotNodeEpoch", big.NewInt(1))
	if err != nil {
		t.Fatal(err)
	}
	altTokenOutput, err := projectABI.Methods["altToken"].Outputs.Pack(common.Address{})
	if err != nil {
		t.Fatal(err)
	}
	proposalOutput, err := projectABI.Methods["proposalSnapshotNodeEpoch"].Outputs.Pack(uint64(2))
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
		var blockTag string
		if call.Method != "eth_call" || len(call.Params) != 2 || json.Unmarshal(call.Params[0], &callArg) != nil || json.Unmarshal(call.Params[1], &blockTag) != nil {
			t.Errorf("unexpected RPC request: method=%s params=%s", call.Method, call.Params)
			return
		}
		if blockTag != "latest" {
			t.Errorf("block tag=%q, want latest", blockTag)
		}
		calldata := callArg.Data
		if calldata == "" {
			calldata = callArg.Input
		}
		var output []byte
		switch strings.ToLower(strings.TrimPrefix(calldata, "0x")) {
		case common.Bytes2Hex(altTokenCall):
			output = altTokenOutput
		case common.Bytes2Hex(proposalCall):
			output = proposalOutput
		default:
			t.Errorf("unexpected calldata %s", calldata)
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
	scanner := EventScanner{client: ethclient.NewClient(rpcClient), projectABI: projectABI}
	projectAddress := "0x2222222222222222222222222222222222222222"
	altTokenEvent := models.IndexedChainEvent{ProjectAddress: projectAddress, RawJSON: `{}`}
	if err := scanner.enrichAltTokenDecimals(context.Background(), &altTokenEvent); err != nil {
		t.Fatalf("enrich alt token decimals: %v", err)
	}
	if !strings.Contains(altTokenEvent.RawJSON, `"altTokenDecimals":18`) {
		t.Fatalf("unexpected alt-token payload: %s", altTokenEvent.RawJSON)
	}
	proposalEvent := models.IndexedChainEvent{ProjectAddress: projectAddress, RawJSON: `{"proposalId":"1"}`}
	if err := scanner.enrichProposalSnapshotEpoch(context.Background(), &proposalEvent); err != nil {
		t.Fatalf("enrich proposal snapshot: %v", err)
	}
	if !strings.Contains(proposalEvent.RawJSON, `"snapshotNodeEpoch":"2"`) {
		t.Fatalf("unexpected proposal payload: %s", proposalEvent.RawJSON)
	}
}

func TestFindScaleTierVersionInReceipt(t *testing.T) {
	platformABI, err := chainabi.Platform()
	if err != nil {
		t.Fatal(err)
	}
	versionEvent := platformABI.Events["ScaleTierVersionUpdated"]
	tierID := common.HexToHash("0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4")
	target := common.HexToAddress("0x4810c17427eE96ef030824Cb913677159FA3d840")
	data, err := versionEvent.Inputs.NonIndexed().Pack(uint64(7))
	if err != nil {
		t.Fatal(err)
	}
	receipt := &types.Receipt{Logs: []*types.Log{{
		Address: target,
		Topics:  []common.Hash{versionEvent.ID, tierID},
		Data:    data,
		Index:   12,
	}}}
	version, err := findScaleTierVersionInReceipt(platformABI, receipt, target, tierID, 11)
	if err != nil {
		t.Fatal(err)
	}
	if version.Uint64() != 7 {
		t.Fatalf("version=%s, want 7", version)
	}
}

func TestStringifyBigIntsPreservesUint64Precision(t *testing.T) {
	value := uint64(1<<63 + 17)
	result := stringifyBigInts(map[string]interface{}{"version": value})
	if got := result["version"]; got != "9223372036854775825" {
		t.Fatalf("expected exact uint64 string, got %#v", got)
	}
}
