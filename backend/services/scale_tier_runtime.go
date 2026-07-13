package services

import (
	"context"
	"math/big"
	"regexp"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/common"

	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/chainabi"
)

func loadScaleTierConfig(tierID string) (scaleTierConfig, bool) {
	return fetchScaleTierConfigFromChain(strings.ToLower(strings.TrimSpace(tierID)))
}

func fetchScaleTierConfigFromChain(tierID string) (scaleTierConfig, bool) {
	if !regexp.MustCompile(`^0x[0-9a-fA-F]{64}$`).MatchString(tierID) || !chainEnabled() || chainRPCURL() == "" || !common.IsHexAddress(chainPlatformContract()) || isZeroAddress(chainPlatformContract()) {
		return scaleTierConfig{}, false
	}
	parsedABI, err := chainabi.Platform()
	if err != nil {
		return scaleTierConfig{}, false
	}
	var tier [32]byte
	copy(tier[:], common.HexToHash(tierID).Bytes())
	callData, err := parsedABI.Pack("scaleTiers", tier)
	if err != nil {
		return scaleTierConfig{}, false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	client, err := chain.GetSharedClient(chainRPCURL())
	if err != nil {
		return scaleTierConfig{}, false
	}
	target := common.HexToAddress(chainPlatformContract())
	output, err := client.CallContract(ctx, ethereum.CallMsg{To: &target, Data: callData}, nil)
	if err != nil {
		return scaleTierConfig{}, false
	}
	values, err := parsedABI.Unpack("scaleTiers", output)
	if err != nil || len(values) != 19 {
		return scaleTierConfig{}, false
	}

	curveTable, ok1 := values[0].(common.Address)
	adapter, ok2 := values[1].(common.Address)
	fOpen, ok3 := values[2].(*big.Int)
	minNodeCount, ok4 := values[3].(*big.Int)
	defaultNodeCount, ok5 := values[4].(*big.Int)
	maxNodeCount, ok6 := values[5].(*big.Int)
	minNodePrice, ok7 := values[6].(*big.Int)
	defaultNodePrice, ok8 := values[7].(*big.Int)
	maxNodePrice, ok9 := values[8].(*big.Int)
	maxNodePurchaseBps, ok10 := values[9].(uint16)
	nodeSaleDuration, ok11 := values[10].(*big.Int)
	governanceVotingPeriod, ok12 := values[11].(*big.Int)
	governanceTimelock, ok13 := values[12].(*big.Int)
	graduationMinTradingDuration, ok14 := values[13].(*big.Int)
	graduationNotice, ok15 := values[14].(*big.Int)
	graduationVolumeWindow, ok16 := values[15].(*big.Int)
	curveHash, ok17 := values[16].([32]byte)
	curvePointsHash, ok18 := values[17].([32]byte)
	enabled, ok19 := values[18].(bool)
	if !(ok1 && ok2 && ok3 && ok4 && ok5 && ok6 && ok7 && ok8 && ok9 && ok10 && ok11 && ok12 && ok13 && ok14 && ok15 && ok16 && ok17 && ok18 && ok19) || !enabled {
		return scaleTierConfig{}, false
	}

	return scaleTierConfig{
		ScaleTier:                    tierID,
		CurveTableAddress:            strings.ToLower(curveTable.Hex()),
		GraduationAdapter:            strings.ToLower(adapter.Hex()),
		FOpen:                        formatDecimalUnits(fOpen, 18),
		MinNodeCount:                 minNodeCount.String(),
		DefaultNodeCount:             defaultNodeCount.String(),
		MaxNodeCount:                 maxNodeCount.String(),
		MinNodePrice:                 formatDecimalUnits(minNodePrice, 18),
		DefaultNodePrice:             formatDecimalUnits(defaultNodePrice, 18),
		MaxNodePrice:                 formatDecimalUnits(maxNodePrice, 18),
		MaxNodePurchaseBps:           maxNodePurchaseBps,
		NodeSaleDuration:             nodeSaleDuration.Uint64(),
		GovernanceVotingPeriod:       governanceVotingPeriod.Uint64(),
		GovernanceTimelock:           governanceTimelock.Uint64(),
		GraduationMinTradingDuration: graduationMinTradingDuration.Uint64(),
		GraduationNotice:             graduationNotice.Uint64(),
		GraduationVolumeWindow:       graduationVolumeWindow.Uint64(),
		CurveParamsHash:              common.BytesToHash(curveHash[:]).Hex(),
		CurvePointsHash:              common.BytesToHash(curvePointsHash[:]).Hex(),
		Enabled:                      enabled,
	}, true
}
