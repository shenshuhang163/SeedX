package chain

import (
	"strings"
	"testing"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"

	"seedx-launchpad/backend/chainabi"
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
