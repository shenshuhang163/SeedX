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
				TokenName:        "Rise AI Network",
				TokenSymbol:      "RISEAI",
				ScaleTier:        "0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4",
				NodeCount:        100,
				NodePrice:        "100",
				BuyFeeRatePPM:    20_000,
				SellFeeRatePPM:   20_000,
				ProfitTaxRatePPM: 100_000,
				MinSingleBuy:     "1",
				MaxSingleBuy:     "100000",
				AltTokenAddress:  tc.address,
				AltTokenPerNode:  tc.amount,
				FeeFloorBps:      7_000,
				FeeNodeBps:       1_500,
				FeeIssuerBps:     750,
				FeePlatformBps:   750,
				TaxFloorBps:      7_000,
				TaxNodeBps:       1_500,
				TaxIssuerBps:     750,
				TaxPlatformBps:   750,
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
			if !ok || nodePrice.String() != "100000000" {
				t.Fatalf("nodePrice = %v, want USDGTest 6-decimal units", nodePrice)
			}
			minSingleBuy, ok := params.FieldByName("MinSingleBuy").Interface().(*big.Int)
			if !ok || minSingleBuy.String() != "1000000" {
				t.Fatalf("minSingleBuy = %v, want USDGTest 6-decimal units", minSingleBuy)
			}
			// maxSingleBuy no longer exists on the contract; the tuple carries the per-address
			// node cap in its place, defaulting to nodeCount when the request omits it.
			maxNodes, ok := params.FieldByName("MaxNodesPerAddress").Interface().(*big.Int)
			if !ok || maxNodes.Sign() <= 0 {
				t.Fatalf("maxNodesPerAddress = %v, want a positive node count", maxNodes)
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
		NodeCount: 100, NodePrice: "100", BuyFeeRatePPM: 20_000, SellFeeRatePPM: 20_000,
		MinSingleBuy: "1", MaxSingleBuy: "100", FeeFloorBps: 7_000, FeeNodeBps: 1_500,
		FeeIssuerBps: 750, FeePlatformBps: 750, TaxFloorBps: 7_000, TaxNodeBps: 1_500,
		TaxIssuerBps: 750, TaxPlatformBps: 750,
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
