package services

import (
	"context"
	"fmt"
	"math/big"
	"regexp"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum/common"
	"golang.org/x/sync/singleflight"

	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/chainabi"
)

type curveProjectionSnapshot struct {
	TenXMarketPrice  *big.Int
	TenXCurveCost    *big.Int
	OpeningLiability *big.Int
	BlockNumber      uint64
}

var scaleTierConfigFlight singleflight.Group

func loadScaleTierConfig(tierID string) (scaleTierConfig, bool) {
	tierID = strings.ToLower(strings.TrimSpace(tierID))
	cacheKey := "scale-tier-chain:" + tierID
	if cached, ok := GlobalCache.Get(cacheKey); ok {
		if config, ok := cached.(scaleTierConfig); ok {
			return config, true
		}
	}
	value, err, _ := scaleTierConfigFlight.Do(cacheKey, func() (interface{}, error) {
		if cached, ok := GlobalCache.Get(cacheKey); ok {
			if config, ok := cached.(scaleTierConfig); ok {
				return config, nil
			}
		}
		config, ok := fetchScaleTierConfigFromChain(tierID)
		if !ok {
			return nil, fmt.Errorf("scale tier is unavailable")
		}
		GlobalCache.Set(cacheKey, config, 5*time.Second)
		return config, nil
	})
	if err != nil {
		return scaleTierConfig{}, false
	}
	return value.(scaleTierConfig), true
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
	versionCallData, err := parsedABI.Pack("scaleTierVersion", tier)
	if err != nil {
		return scaleTierConfig{}, false
	}
	codeHashCallData, err := parsedABI.Pack("curveCodeHashByTier", tier)
	if err != nil {
		return scaleTierConfig{}, false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	client, err := chain.GetSharedClient(chainRPCURL(), chainID())
	if err != nil {
		return scaleTierConfig{}, false
	}
	target := common.HexToAddress(chainPlatformContract())
	blockNumber, err := chain.LatestBlockNumber(ctx, client)
	if err != nil {
		return scaleTierConfig{}, false
	}
	results, err := chain.BatchContractCalls(ctx, client, chainID(), new(big.Int).SetUint64(blockNumber), []chain.ContractCall{
		{Target: target, Data: callData},
		{Target: target, Data: versionCallData},
		{Target: target, Data: codeHashCallData},
	})
	if err != nil || results[0].Err != nil || results[1].Err != nil || results[2].Err != nil {
		return scaleTierConfig{}, false
	}
	values, err := parsedABI.Unpack("scaleTiers", results[0].Data)
	if err != nil || len(values) != 19 {
		return scaleTierConfig{}, false
	}
	versionValues, err := parsedABI.Unpack("scaleTierVersion", results[1].Data)
	if err != nil || len(versionValues) != 1 {
		return scaleTierConfig{}, false
	}
	codeHashValues, err := parsedABI.Unpack("curveCodeHashByTier", results[2].Data)
	if err != nil || len(codeHashValues) != 1 {
		return scaleTierConfig{}, false
	}
	version, okVersion := versionValues[0].(uint64)
	curveCodeHash, okCodeHash := codeHashValues[0].([32]byte)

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
	if !(okVersion && version > 0 && okCodeHash && curveCodeHash != ([32]byte{}) && ok1 && ok2 && ok3 && ok4 && ok5 && ok6 && ok7 && ok8 && ok9 && ok10 && ok11 && ok12 && ok13 && ok14 && ok15 && ok16 && ok17 && ok18 && ok19) || !enabled {
		return scaleTierConfig{}, false
	}

	dependencyIntegrity, err := loadDependencyIntegritySnapshot()
	if err != nil || !dependencyIntegrity.Verified || !strings.EqualFold(adapter.Hex(), dependencyIntegrity.TrustedGraduationAdapter) {
		return scaleTierConfig{}, false
	}
	registryABI, err := chainabi.Registry()
	if err != nil {
		return scaleTierConfig{}, false
	}
	paramsHash := common.BytesToHash(curveHash[:])
	pointsHash := common.BytesToHash(curvePointsHash[:])
	registryTarget := common.HexToAddress(dependencyIntegrity.CurveRegistry)
	registryMethods := []struct {
		name string
		args []interface{}
	}{
		{name: "factoryCreated", args: []interface{}{curveTable}},
		{name: "isRegistered", args: []interface{}{curveTable, curveHash, curvePointsHash}},
		{name: "registrations", args: []interface{}{curveTable}},
	}
	registryCalls := make([]chain.ContractCall, 0, len(registryMethods))
	for _, method := range registryMethods {
		data, packErr := registryABI.Pack(method.name, method.args...)
		if packErr != nil {
			return scaleTierConfig{}, false
		}
		registryCalls = append(registryCalls, chain.ContractCall{Target: registryTarget, Data: data})
	}
	registryResults, err := chain.BatchContractCalls(ctx, client, chainID(), new(big.Int).SetUint64(blockNumber), registryCalls)
	if err != nil {
		return scaleTierConfig{}, false
	}
	registryValues := make([][]interface{}, len(registryMethods))
	for index, method := range registryMethods {
		if registryResults[index].Err != nil {
			return scaleTierConfig{}, false
		}
		registryValues[index], err = registryABI.Unpack(method.name, registryResults[index].Data)
		if err != nil {
			return scaleTierConfig{}, false
		}
	}
	if len(registryValues[0]) != 1 || len(registryValues[1]) != 1 || len(registryValues[2]) != 4 {
		return scaleTierConfig{}, false
	}
	factoryCreated, okFactory := registryValues[0][0].(bool)
	registered, okRegistered := registryValues[1][0].(bool)
	registeredParamsHash, okRegisteredParams := registryValues[2][0].([32]byte)
	registeredPointsHash, okRegisteredPoints := registryValues[2][1].([32]byte)
	registeredCodeHash, okRegisteredCode := registryValues[2][2].([32]byte)
	productionTable, okProduction := registryValues[2][3].(bool)
	curveRuntimeCodeHash, err := contractCodeHashAt(ctx, client, curveTable, new(big.Int).SetUint64(blockNumber))
	if err != nil {
		return scaleTierConfig{}, false
	}
	frozenCodeHash := common.BytesToHash(curveCodeHash[:]).Hex()
	registeredCodeHashHex := common.BytesToHash(registeredCodeHash[:]).Hex()
	if !okFactory || !factoryCreated || !okRegistered || !registered || !okRegisteredParams || !okRegisteredPoints || !okRegisteredCode || !okProduction ||
		registeredParamsHash != curveHash || registeredPointsHash != curvePointsHash || !strings.EqualFold(registeredCodeHashHex, frozenCodeHash) || !strings.EqualFold(curveRuntimeCodeHash, frozenCodeHash) {
		return scaleTierConfig{}, false
	}
	expectedCurveAddress, expectedParamsHash, expectedPointsHash, expectedCodeHash, expectedProduction, ok := canonicalCurveIntegrity(tierID)
	if !ok || !strings.EqualFold(curveTable.Hex(), expectedCurveAddress) || !strings.EqualFold(paramsHash.Hex(), expectedParamsHash) ||
		!strings.EqualFold(pointsHash.Hex(), expectedPointsHash) || !strings.EqualFold(frozenCodeHash, expectedCodeHash) || productionTable != expectedProduction {
		return scaleTierConfig{}, false
	}

	return scaleTierConfig{
		ScaleTier:                    tierID,
		Version:                      version,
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
		CurveCodeHash:                strings.ToLower(frozenCodeHash),
		CurveRuntimeCodeHash:         strings.ToLower(curveRuntimeCodeHash),
		CurveFactoryCreated:          factoryCreated,
		CurveRegistered:              registered,
		CurveProductionTable:         productionTable,
		DependencyIntegrityVerified:  true,
		IntegritySnapshotBlock:       blockNumber,
		Enabled:                      enabled,
	}, true
}

func canonicalCurveIntegrity(tierID string) (address, paramsHash, pointsHash, codeHash string, production bool, ok bool) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return "", "", "", "", false, false
	}
	for _, tier := range deployment.ScaleTiers {
		if !strings.EqualFold(tier.ID, tierID) {
			continue
		}
		switch tier.Name {
		case "standard-debug":
			curve := deployment.DependencyIntegrity.Curves.StandardDebug
			return deployment.Contracts.StandardDebugCurveTable, curve.ParamsHash, curve.PointsHash, curve.CodeHash, curve.ProductionTable, curve.FactoryCreated
		case "standard-prod-sim":
			curve := deployment.DependencyIntegrity.Curves.StandardProdSim
			return deployment.Contracts.StandardProdSimCurveTable, curve.ParamsHash, curve.PointsHash, curve.CodeHash, curve.ProductionTable, curve.FactoryCreated
		default:
			return "", "", "", "", false, false
		}
	}
	return "", "", "", "", false, false
}

func fetchCurveProjectionSnapshot(curveTableAddress string, openingSupply, tenXSupply, floorPrice *big.Int) (curveProjectionSnapshot, error) {
	if !common.IsHexAddress(curveTableAddress) || common.HexToAddress(curveTableAddress) == (common.Address{}) {
		return curveProjectionSnapshot{}, fmt.Errorf("invalid scale tier curve table address")
	}
	if openingSupply == nil || openingSupply.Sign() <= 0 || tenXSupply == nil || tenXSupply.Cmp(openingSupply) <= 0 || floorPrice == nil || floorPrice.Sign() <= 0 {
		return curveProjectionSnapshot{}, fmt.Errorf("invalid curve projection inputs")
	}
	parsedABI, err := chainabi.Curve()
	if err != nil {
		return curveProjectionSnapshot{}, err
	}
	client, err := chain.GetSharedClient(chainRPCURL(), chainID())
	if err != nil {
		return curveProjectionSnapshot{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	blockNumber, err := chain.LatestBlockNumber(ctx, client)
	if err != nil {
		return curveProjectionSnapshot{}, err
	}
	target := common.HexToAddress(curveTableAddress)
	type curveCall struct {
		method string
		args   []interface{}
	}
	calls := []curveCall{
		{method: "rawPriceAtSupply", args: []interface{}{tenXSupply}},
		{method: "buyCost", args: []interface{}{openingSupply, new(big.Int).Sub(tenXSupply, openingSupply), floorPrice}},
		{method: "effectiveAreaBetween", args: []interface{}{big.NewInt(0), openingSupply, floorPrice}},
	}
	contractCalls := make([]chain.ContractCall, len(calls))
	for index, call := range calls {
		data, packErr := parsedABI.Pack(call.method, call.args...)
		if packErr != nil {
			return curveProjectionSnapshot{}, packErr
		}
		contractCalls[index] = chain.ContractCall{Target: target, Data: data}
	}
	results, err := chain.BatchContractCalls(ctx, client, chainID(), new(big.Int).SetUint64(blockNumber), contractCalls)
	if err != nil {
		return curveProjectionSnapshot{}, err
	}
	decoded := make([]*big.Int, len(calls))
	for index, call := range calls {
		if results[index].Err != nil {
			return curveProjectionSnapshot{}, fmt.Errorf("curve %s call failed: %w", call.method, results[index].Err)
		}
		values, unpackErr := parsedABI.Unpack(call.method, results[index].Data)
		if unpackErr != nil || len(values) != 1 {
			if unpackErr == nil {
				unpackErr = fmt.Errorf("unexpected output count %d", len(values))
			}
			return curveProjectionSnapshot{}, fmt.Errorf("decode curve %s: %w", call.method, unpackErr)
		}
		value, ok := values[0].(*big.Int)
		if !ok || value == nil || value.Sign() < 0 {
			return curveProjectionSnapshot{}, fmt.Errorf("curve %s returned an invalid uint256", call.method)
		}
		decoded[index] = new(big.Int).Set(value)
	}
	return curveProjectionSnapshot{
		TenXMarketPrice:  decoded[0],
		TenXCurveCost:    decoded[1],
		OpeningLiability: decoded[2],
		BlockNumber:      blockNumber,
	}, nil
}
