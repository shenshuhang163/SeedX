package services

import (
	"context"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"
	"golang.org/x/sync/singleflight"

	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/chainabi"
	"seedx-launchpad/backend/models"
)

var dependencyIntegrityFlight singleflight.Group

func loadDependencyIntegritySnapshot() (models.DependencyIntegritySnapshot, error) {
	const cacheKey = "deployment-dependency-integrity"
	if cached, ok := GlobalCache.Get(cacheKey); ok {
		if snapshot, ok := cached.(models.DependencyIntegritySnapshot); ok {
			return snapshot, nil
		}
	}
	value, err, _ := dependencyIntegrityFlight.Do(cacheKey, func() (interface{}, error) {
		if cached, ok := GlobalCache.Get(cacheKey); ok {
			if snapshot, ok := cached.(models.DependencyIntegritySnapshot); ok {
				return snapshot, nil
			}
		}
		snapshot, fetchErr := fetchDependencyIntegritySnapshot()
		if fetchErr != nil {
			return nil, fetchErr
		}
		GlobalCache.Set(cacheKey, snapshot, 30*time.Second)
		return snapshot, nil
	})
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	return value.(models.DependencyIntegritySnapshot), nil
}

func fetchDependencyIntegritySnapshot() (models.DependencyIntegritySnapshot, error) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	if !strings.EqualFold(chainPlatformContract(), deployment.Contracts.SeedXPlatform) {
		return models.DependencyIntegritySnapshot{}, errors.New("configured platform does not match the canonical deployment")
	}
	client, err := chain.GetSharedClient(chainRPCURL(), chainID())
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	blockNumber, err := chain.LatestBlockNumber(ctx, client)
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	block := new(big.Int).SetUint64(blockNumber)

	platformABI, err := chainabi.Platform()
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	platform := common.HexToAddress(deployment.Contracts.SeedXPlatform)
	platformMethods := []string{"curveRegistry", "trustedGraduationAdapter", "trustedGraduationAdapterCodeHash"}
	platformCalls := make([]chain.ContractCall, 0, len(platformMethods))
	for _, method := range platformMethods {
		data, packErr := platformABI.Pack(method)
		if packErr != nil {
			return models.DependencyIntegritySnapshot{}, packErr
		}
		platformCalls = append(platformCalls, chain.ContractCall{Target: platform, Data: data})
	}
	platformResults, err := chain.BatchContractCalls(ctx, client, chainID(), block, platformCalls)
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	registry, err := unpackAddressResult(platformABI, platformMethods[0], platformResults[0])
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	adapter, err := unpackAddressResult(platformABI, platformMethods[1], platformResults[1])
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	adapterCodeHash, err := unpackBytes32Result(platformABI, platformMethods[2], platformResults[2])
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	if !strings.EqualFold(registry.Hex(), deployment.Contracts.CurveTableRegistry) ||
		!strings.EqualFold(adapter.Hex(), deployment.Contracts.UniswapV4GraduationAdapter) ||
		!strings.EqualFold(adapterCodeHash.Hex(), deployment.DependencyIntegrity.TrustedGraduationAdapterCodeHash) {
		return models.DependencyIntegritySnapshot{}, errors.New("platform dependency integrity does not match the canonical deployment")
	}

	adapterABI, err := chainabi.GraduationAdapter()
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	adapterMethods := []string{"positionManager", "poolManager", "permit2", "dependencyCodeHashes"}
	adapterCalls := make([]chain.ContractCall, 0, len(adapterMethods))
	for _, method := range adapterMethods {
		data, packErr := adapterABI.Pack(method)
		if packErr != nil {
			return models.DependencyIntegritySnapshot{}, packErr
		}
		adapterCalls = append(adapterCalls, chain.ContractCall{Target: adapter, Data: data})
	}
	adapterResults, err := chain.BatchContractCalls(ctx, client, chainID(), block, adapterCalls)
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	positionManager, err := unpackAddressResult(adapterABI, adapterMethods[0], adapterResults[0])
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	poolManager, err := unpackAddressResult(adapterABI, adapterMethods[1], adapterResults[1])
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	permit2, err := unpackAddressResult(adapterABI, adapterMethods[2], adapterResults[2])
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	if adapterResults[3].Err != nil {
		return models.DependencyIntegritySnapshot{}, adapterResults[3].Err
	}
	dependencyHashes, err := adapterABI.Unpack(adapterMethods[3], adapterResults[3].Data)
	if err != nil || len(dependencyHashes) != 3 {
		return models.DependencyIntegritySnapshot{}, errors.New("invalid adapter dependencyCodeHashes response")
	}
	positionManagerCodeHash, ok1 := dependencyHashes[0].([32]byte)
	poolManagerCodeHash, ok2 := dependencyHashes[1].([32]byte)
	permit2CodeHash, ok3 := dependencyHashes[2].([32]byte)
	if !ok1 || !ok2 || !ok3 {
		return models.DependencyIntegritySnapshot{}, errors.New("invalid adapter dependency code hash types")
	}
	if !strings.EqualFold(positionManager.Hex(), deployment.Contracts.UniswapV4PositionManager) ||
		!strings.EqualFold(poolManager.Hex(), deployment.Contracts.UniswapV4PoolManager) ||
		!strings.EqualFold(permit2.Hex(), deployment.Contracts.UniswapV4Permit2) {
		return models.DependencyIntegritySnapshot{}, errors.New("adapter dependency addresses do not match the canonical deployment")
	}

	adapterRuntimeHash, err := contractCodeHashAt(ctx, client, adapter, block)
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	platformRuntimeHash, err := contractCodeHashAt(ctx, client, platform, block)
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	hook := common.HexToAddress(deployment.Contracts.SeedXUniswapV4Hook)
	hookRuntimeHash, err := contractCodeHashAt(ctx, client, hook, block)
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	positionManagerRuntimeHash, err := contractCodeHashAt(ctx, client, positionManager, block)
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	poolManagerRuntimeHash, err := contractCodeHashAt(ctx, client, poolManager, block)
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	permit2RuntimeHash, err := contractCodeHashAt(ctx, client, permit2, block)
	if err != nil {
		return models.DependencyIntegritySnapshot{}, err
	}
	positionManagerExpected := common.BytesToHash(positionManagerCodeHash[:]).Hex()
	poolManagerExpected := common.BytesToHash(poolManagerCodeHash[:]).Hex()
	permit2Expected := common.BytesToHash(permit2CodeHash[:]).Hex()
	if !strings.EqualFold(platformRuntimeHash, deployment.DependencyIntegrity.SeedXPlatformCodeHash) ||
		!strings.EqualFold(hookRuntimeHash, deployment.DependencyIntegrity.SeedXUniswapV4HookCodeHash) ||
		!strings.EqualFold(adapterRuntimeHash, adapterCodeHash.Hex()) ||
		!strings.EqualFold(positionManagerExpected, positionManagerRuntimeHash) ||
		!strings.EqualFold(poolManagerExpected, poolManagerRuntimeHash) ||
		!strings.EqualFold(permit2Expected, permit2RuntimeHash) ||
		!strings.EqualFold(positionManagerExpected, deployment.DependencyIntegrity.PositionManagerCodeHash) ||
		!strings.EqualFold(poolManagerExpected, deployment.DependencyIntegrity.PoolManagerCodeHash) ||
		!strings.EqualFold(permit2Expected, deployment.DependencyIntegrity.Permit2CodeHash) {
		return models.DependencyIntegritySnapshot{}, errors.New("adapter dependency runtime code hash mismatch")
	}

	externalSpecs := []struct {
		name, address, expectedHash string
	}{
		{"stableToken", deployment.Contracts.StableToken, deployment.DependencyIntegrity.StableTokenCodeHash},
		{"stateView", deployment.OfficialUniswapV4.StateView, deployment.DependencyIntegrity.OfficialUniswapV4CodeHashes.StateView},
		{"quoter", deployment.OfficialUniswapV4.Quoter, deployment.DependencyIntegrity.OfficialUniswapV4CodeHashes.Quoter},
		{"universalRouter", deployment.OfficialUniswapV4.UniversalRouter, deployment.DependencyIntegrity.OfficialUniswapV4CodeHashes.UniversalRouter},
		{"weth", deployment.OfficialUniswapV4.WETH, deployment.DependencyIntegrity.WETHCodeHash},
	}
	externalDependencies := make(map[string]models.DependencyRuntimeSnapshot, len(externalSpecs)+1)
	for _, spec := range externalSpecs {
		if !common.IsHexAddress(spec.address) || !isBytes32Hex(spec.expectedHash) {
			return models.DependencyIntegritySnapshot{}, fmt.Errorf("invalid canonical %s dependency", spec.name)
		}
		runtimeHash, hashErr := contractCodeHashAt(ctx, client, common.HexToAddress(spec.address), block)
		if hashErr != nil {
			return models.DependencyIntegritySnapshot{}, hashErr
		}
		verified := strings.EqualFold(runtimeHash, spec.expectedHash)
		externalDependencies[spec.name] = models.DependencyRuntimeSnapshot{
			Address: strings.ToLower(spec.address), ExpectedCodeHash: strings.ToLower(spec.expectedHash),
			RuntimeCodeHash: strings.ToLower(runtimeHash), Verified: verified,
		}
		if !verified {
			return models.DependencyIntegritySnapshot{}, fmt.Errorf("%s runtime code hash mismatch", spec.name)
		}
	}

	stableToken := common.HexToAddress(deployment.Contracts.StableToken)
	pausedSelector := crypto.Keccak256([]byte("paused()"))[:4]
	pausedResults, err := chain.BatchContractCalls(ctx, client, chainID(), block, []chain.ContractCall{{Target: stableToken, Data: pausedSelector}})
	if err != nil || len(pausedResults) != 1 || pausedResults[0].Err != nil || len(pausedResults[0].Data) != 32 {
		return models.DependencyIntegritySnapshot{}, errors.New("unable to verify USDG paused state")
	}
	stablePaused := new(big.Int).SetBytes(pausedResults[0].Data).Sign() != 0
	if stablePaused {
		return models.DependencyIntegritySnapshot{}, errors.New("USDG is paused")
	}

	implementationSlot := common.HexToHash("0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc")
	implementationWord, err := client.StorageAt(ctx, stableToken, implementationSlot, block)
	if err != nil || len(implementationWord) != 32 {
		return models.DependencyIntegritySnapshot{}, errors.New("unable to verify USDG implementation")
	}
	stableImplementation := common.BytesToAddress(implementationWord[12:])
	if !strings.EqualFold(stableImplementation.Hex(), deployment.DependencyIntegrity.StableTokenImplementation) {
		return models.DependencyIntegritySnapshot{}, errors.New("USDG implementation address mismatch")
	}
	implementationRuntimeHash, err := contractCodeHashAt(ctx, client, stableImplementation, block)
	if err != nil || !strings.EqualFold(implementationRuntimeHash, deployment.DependencyIntegrity.StableTokenImplementationCodeHash) {
		return models.DependencyIntegritySnapshot{}, errors.New("USDG implementation runtime code hash mismatch")
	}
	externalDependencies["stableTokenImplementation"] = models.DependencyRuntimeSnapshot{
		Address:          strings.ToLower(stableImplementation.Hex()),
		ExpectedCodeHash: strings.ToLower(deployment.DependencyIntegrity.StableTokenImplementationCodeHash),
		RuntimeCodeHash:  strings.ToLower(implementationRuntimeHash), Verified: true,
	}

	return models.DependencyIntegritySnapshot{
		Verified:                                true,
		SnapshotBlock:                           blockNumber,
		PlatformCodeHash:                        strings.ToLower(deployment.DependencyIntegrity.SeedXPlatformCodeHash),
		PlatformRuntimeCodeHash:                 strings.ToLower(platformRuntimeHash),
		HookAddress:                             strings.ToLower(hook.Hex()),
		HookCodeHash:                            strings.ToLower(deployment.DependencyIntegrity.SeedXUniswapV4HookCodeHash),
		HookRuntimeCodeHash:                     strings.ToLower(hookRuntimeHash),
		CurveRegistry:                           strings.ToLower(registry.Hex()),
		TrustedGraduationAdapter:                strings.ToLower(adapter.Hex()),
		TrustedGraduationAdapterCodeHash:        strings.ToLower(adapterCodeHash.Hex()),
		TrustedGraduationAdapterRuntimeCodeHash: strings.ToLower(adapterRuntimeHash),
		ExternalDependencies:                    externalDependencies,
		StableTokenPaused:                       stablePaused,
		StableTokenImplementation:               strings.ToLower(stableImplementation.Hex()),
		AdapterDependencies: models.AdapterDependencyIntegritySnapshot{
			Verified:                       true,
			PositionManagerCodeHash:        strings.ToLower(positionManagerExpected),
			PositionManagerRuntimeCodeHash: strings.ToLower(positionManagerRuntimeHash),
			PoolManagerCodeHash:            strings.ToLower(poolManagerExpected),
			PoolManagerRuntimeCodeHash:     strings.ToLower(poolManagerRuntimeHash),
			Permit2CodeHash:                strings.ToLower(permit2Expected),
			Permit2RuntimeCodeHash:         strings.ToLower(permit2RuntimeHash),
		},
	}, nil
}

func unpackAddressResult(contractABI interface {
	Unpack(string, []byte) ([]interface{}, error)
}, method string, result chain.ContractCallResult) (common.Address, error) {
	if result.Err != nil {
		return common.Address{}, result.Err
	}
	values, err := contractABI.Unpack(method, result.Data)
	if err != nil || len(values) != 1 {
		return common.Address{}, fmt.Errorf("invalid %s response", method)
	}
	value, ok := values[0].(common.Address)
	if !ok || value == (common.Address{}) {
		return common.Address{}, fmt.Errorf("invalid %s address", method)
	}
	return value, nil
}

func unpackBytes32Result(contractABI interface {
	Unpack(string, []byte) ([]interface{}, error)
}, method string, result chain.ContractCallResult) (common.Hash, error) {
	if result.Err != nil {
		return common.Hash{}, result.Err
	}
	values, err := contractABI.Unpack(method, result.Data)
	if err != nil || len(values) != 1 {
		return common.Hash{}, fmt.Errorf("invalid %s response", method)
	}
	value, ok := values[0].([32]byte)
	if !ok || value == ([32]byte{}) {
		return common.Hash{}, fmt.Errorf("invalid %s code hash", method)
	}
	return common.BytesToHash(value[:]), nil
}

func contractCodeHashAt(ctx context.Context, client interface {
	CodeAt(context.Context, common.Address, *big.Int) ([]byte, error)
}, address common.Address, blockNumber *big.Int) (string, error) {
	code, err := client.CodeAt(ctx, address, blockNumber)
	if err != nil {
		return "", err
	}
	if len(code) == 0 {
		return "", fmt.Errorf("contract %s has no runtime code", address.Hex())
	}
	return crypto.Keccak256Hash(code).Hex(), nil
}
