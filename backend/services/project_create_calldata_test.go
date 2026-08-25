package services

import (
	"bytes"
	"math/big"
	"reflect"
	"strings"
	"testing"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"

	"seedx-launchpad/backend/chainabi"
	"seedx-launchpad/backend/models"
)

func TestBuildCreateProjectCalldataAcceptsDisabledAltToken(t *testing.T) {
	tests := []struct {
		name    string
		address string
		amount  string
	}{
		{name: "empty address and empty amount"},
		{name: "empty address and zero amount", amount: "0"},
		{name: "zero address and zero amount", address: zeroHexAddress, amount: "0"},
		{name: "zero address and decimal zero amount", address: zeroHexAddress, amount: "0.0"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			req := models.CreateTxParamsRequest{ProjectPreviewRequest: models.ProjectPreviewRequest{
				TokenName:          "Rise AI Network",
				TokenSymbol:        "RISEAI",
				ScaleTier:          "0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4",
				NodeCount:          100,
				NodePrice:          "300",
				MaxNodesPerAddress: 25,
				MinSingleBuy:       "1",
				FeeNodeBps:         2003,
				FeeIssuerBps:       997,
				TaxNodeBps:         2000,
				TaxIssuerBps:       1000,
				AltTokenAddress:    tc.address,
				AltTokenPerNode:    tc.amount,
			}}

			calldata, err := buildCreateProjectCalldata(req, big.NewInt(100_000_000_000_000_000), 7, 1_800_000_000)
			if err != nil {
				t.Fatalf("build create project calldata: %v", err)
			}
			if !strings.HasPrefix(calldata, "0x") || len(calldata) <= 10 {
				t.Fatalf("unexpected calldata: %q", calldata)
			}
			parsedABI, err := chainabi.Platform()
			if err != nil {
				t.Fatalf("parse platform ABI: %v", err)
			}
			method := parsedABI.Methods["createProject"]
			raw, err := hexutil.Decode(calldata)
			if err != nil {
				t.Fatalf("decode calldata: %v", err)
			}
			if len(raw) < 4 || !bytes.Equal(raw[:4], method.ID) {
				t.Fatalf("unexpected createProject selector: %x", raw[:4])
			}
			values, err := method.Inputs.Unpack(raw[4:])
			if err != nil || len(values) != 1 {
				t.Fatalf("unpack createProject params: values=%d err=%v", len(values), err)
			}
			params := reflect.ValueOf(values[0])
			if params.Kind() == reflect.Ptr {
				params = params.Elem()
			}
			altToken, ok := params.FieldByName("AltToken").Interface().(common.Address)
			if !ok || altToken != (common.Address{}) {
				t.Fatalf("altToken = %v, want zero address", altToken)
			}
			altTokenPerNode, ok := params.FieldByName("AltTokenPerNode").Interface().(*big.Int)
			if !ok || altTokenPerNode.Sign() != 0 {
				t.Fatalf("altTokenPerNode = %v, want 0", altTokenPerNode)
			}
			nodePrice, ok := params.FieldByName("NodePrice").Interface().(*big.Int)
			if !ok || nodePrice.String() != "300000000" {
				t.Fatalf("nodePrice = %v, want USDGTest 6-decimal units", nodePrice)
			}
			minSingleBuy, ok := params.FieldByName("MinSingleBuy").Interface().(*big.Int)
			if !ok || minSingleBuy.String() != "1000000" {
				t.Fatalf("minSingleBuy = %v, want USDGTest 6-decimal units", minSingleBuy)
			}
			maxNodesPerAddress, ok := params.FieldByName("MaxNodesPerAddress").Interface().(*big.Int)
			if !ok || maxNodesPerAddress.String() != "25" {
				t.Fatalf("maxNodesPerAddress = %v, want 25", maxNodesPerAddress)
			}
			for field, want := range map[string]uint64{"FeeNodeBps": 2003, "FeeIssuerBps": 997, "TaxNodeBps": 2000, "TaxIssuerBps": 1000} {
				if value := params.FieldByName(field).Uint(); value != want {
					t.Fatalf("%s = %d, want %d", field, value, want)
				}
			}
			maxCreationFee, ok := params.FieldByName("MaxCreationFee").Interface().(*big.Int)
			if !ok || maxCreationFee.String() != "100000000000000000" {
				t.Fatalf("maxCreationFee = %v", maxCreationFee)
			}
			if version := params.FieldByName("ExpectedTierVersion").Uint(); version != 7 {
				t.Fatalf("expectedTierVersion = %d, want 7", version)
			}
			deadline, ok := params.FieldByName("Deadline").Interface().(*big.Int)
			if !ok || deadline.String() != "1800000000" {
				t.Fatalf("deadline = %v", deadline)
			}
		})
	}
}

func TestBuildCreateProjectCalldataRequiresFreshChainGuards(t *testing.T) {
	req := models.CreateTxParamsRequest{ProjectPreviewRequest: models.ProjectPreviewRequest{
		TokenName: "Test", TokenSymbol: "TEST", ScaleTier: "0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4",
		NodeCount: 100, NodePrice: "100", MaxNodesPerAddress: 20, MinSingleBuy: "1",
	}}
	for _, tc := range []struct {
		fee      *big.Int
		version  uint64
		deadline uint64
	}{{nil, 1, 1}, {big.NewInt(0), 0, 1}, {big.NewInt(0), 1, 0}} {
		if _, err := buildCreateProjectCalldata(req, tc.fee, tc.version, tc.deadline); err == nil {
			t.Fatalf("invalid guards unexpectedly accepted: %+v", tc)
		}
	}
}

func TestBuildAltTokenConfigSnapshotDisabled(t *testing.T) {
	for _, amount := range []string{"", "0", "0.0"} {
		snapshot, err := buildAltTokenConfigSnapshot("0x0000000000000000000000000000000000000000", amount)
		if err != nil {
			t.Fatalf("amount %q: %v", amount, err)
		}
		if snapshot.Enabled || snapshot.Address != zeroHexAddress || snapshot.AmountPerNode != "0" || snapshot.AmountPerNodeWei != "0" {
			t.Fatalf("amount %q produced unexpected snapshot: %+v", amount, snapshot)
		}
	}
	if _, err := buildAltTokenConfigSnapshot("", "1"); err == nil {
		t.Fatal("altTokenPerNode without altTokenAddress was accepted")
	}
}

func TestBuildCreateProjectCalldataRejectsInvalidNodeLimits(t *testing.T) {
	base := models.CreateTxParamsRequest{ProjectPreviewRequest: models.ProjectPreviewRequest{
		TokenName: "Test", TokenSymbol: "TEST", ScaleTier: "0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4",
		NodeCount: 100, NodePrice: "300", MaxNodesPerAddress: 20, MinSingleBuy: "1",
	}}

	invalidTarget := base
	invalidTarget.NodePrice = "299"
	if _, err := buildCreateProjectCalldata(invalidTarget, big.NewInt(100_000_000), 1, 1_800_000_000); err == nil || !strings.Contains(err.Error(), "nodeRaiseTarget") {
		t.Fatalf("invalid node raise target error = %v", err)
	}

	invalidAddressLimit := base
	invalidAddressLimit.MaxNodesPerAddress = 101
	if _, err := buildCreateProjectCalldata(invalidAddressLimit, big.NewInt(100_000_000), 1, 1_800_000_000); err == nil || !strings.Contains(err.Error(), "maxNodesPerAddress") {
		t.Fatalf("invalid per-address node limit error = %v", err)
	}
}

func TestValidateCommunityURL(t *testing.T) {
	for _, value := range []string{"", "https://x.com/seedx", "http://t.me/seedx"} {
		if err := validateCommunityURL(value, "community"); err != nil {
			t.Fatalf("valid community URL %q rejected: %v", value, err)
		}
	}
	for _, value := range []string{"javascript:alert(1)", "https://user:pass@example.com/path", "//example.com/path", "https://" + strings.Repeat("a", 500)} {
		if err := validateCommunityURL(value, "community"); err == nil {
			t.Fatalf("invalid community URL %q accepted", value)
		}
	}
}
