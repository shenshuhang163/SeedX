package services

import (
	"errors"
	"math/big"
	"regexp"
	"strconv"
	"strings"

	"github.com/ethereum/go-ethereum/common"

	"seedx-launchpad/backend/chainabi"
	"seedx-launchpad/backend/models"
)

func (s *AdminService) GetChainPlatformConfig() (*models.PublicConfigResponse, error) {
	return NewConfigService().GetPublicConfig()
}

func (s *AdminService) BuildScaleTierTxParams(userAddress string, req models.ScaleTierTxParamsRequest) (*models.PlatformTxParamsResponse, error) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return nil, err
	}
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	platformAdmin := strings.ToLower(deployment.Roles.PlatformAdmin)
	multisigAddress := strings.ToLower(deployment.Contracts.PlatformMultisig)
	usesMultisig := common.IsHexAddress(multisigAddress) && strings.EqualFold(platformAdmin, multisigAddress)
	if !usesMultisig && !strings.EqualFold(userAddress, platformAdmin) {
		return nil, errors.New("authenticated wallet is not platformAdmin")
	}
	if !regexp.MustCompile(`^0x[0-9a-fA-F]{64}$`).MatchString(req.ScaleTier) || common.HexToHash(req.ScaleTier) == (common.Hash{}) || !common.IsHexAddress(req.CurveTableAddress) || !common.IsHexAddress(req.GraduationAdapter) {
		return nil, errors.New("invalid scale tier or contract address")
	}
	if req.Enabled {
		integrity, integrityErr := loadDependencyIntegritySnapshot()
		if integrityErr != nil {
			return nil, integrityErr
		}
		if !integrity.Verified || !strings.EqualFold(req.GraduationAdapter, integrity.TrustedGraduationAdapter) {
			return nil, errors.New("enabled scale tier must use the platform's fixed trusted graduation adapter")
		}
	}
	parseInteger := func(value, name string) (*big.Int, error) {
		parsed, ok := new(big.Int).SetString(strings.TrimSpace(value), 10)
		if !ok || parsed.Sign() < 0 {
			return nil, errors.New("invalid " + name)
		}
		return parsed, nil
	}
	fOpen, err := parseDecimalToUnits(req.FOpen, protocolStableDecimals())
	if err != nil || fOpen.Sign() < 0 {
		return nil, errors.New("invalid fOpen")
	}
	minCount, err := parseInteger(req.MinNodeCount, "minNodeCount")
	if err != nil {
		return nil, err
	}
	defaultCount, err := parseInteger(req.DefaultNodeCount, "defaultNodeCount")
	if err != nil {
		return nil, err
	}
	maxCount, err := parseInteger(req.MaxNodeCount, "maxNodeCount")
	if err != nil {
		return nil, err
	}
	minPrice, err := parseDecimalToUnits(req.MinNodePrice, protocolStableDecimals())
	if err != nil {
		return nil, errors.New("invalid minNodePrice")
	}
	defaultPrice, err := parseDecimalToUnits(req.DefaultNodePrice, protocolStableDecimals())
	if err != nil {
		return nil, errors.New("invalid defaultNodePrice")
	}
	maxPrice, err := parseDecimalToUnits(req.MaxNodePrice, protocolStableDecimals())
	if err != nil {
		return nil, errors.New("invalid maxNodePrice")
	}
	var tierID, curveHash, curvePointsHash [32]byte
	copy(tierID[:], common.HexToHash(req.ScaleTier).Bytes())
	if !regexp.MustCompile(`^0x[0-9a-fA-F]{64}$`).MatchString(req.CurveParamsHash) {
		return nil, errors.New("invalid curveParamsHash")
	}
	copy(curveHash[:], common.HexToHash(req.CurveParamsHash).Bytes())
	if !regexp.MustCompile(`^0x[0-9a-fA-F]{64}$`).MatchString(req.CurvePointsHash) {
		return nil, errors.New("invalid curvePointsHash")
	}
	copy(curvePointsHash[:], common.HexToHash(req.CurvePointsHash).Bytes())
	if req.Enabled {
		nodeRaiseTarget := mustPositiveInteger(deployment.Params.NodeRaiseTarget)
		if common.HexToAddress(req.CurveTableAddress) == (common.Address{}) || common.HexToAddress(req.GraduationAdapter) == (common.Address{}) ||
			fOpen.Sign() <= 0 || minCount.Cmp(big.NewInt(100)) < 0 || defaultCount.Cmp(minCount) < 0 || defaultCount.Cmp(maxCount) > 0 ||
			minPrice.Cmp(new(big.Int).Mul(big.NewInt(100), new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(protocolStableDecimals())), nil))) < 0 || defaultPrice.Cmp(minPrice) < 0 || defaultPrice.Cmp(maxPrice) > 0 ||
			nodeRaiseTarget.Sign() <= 0 || new(big.Int).Mod(nodeRaiseTarget, defaultCount).Sign() != 0 || defaultPrice.Cmp(new(big.Int).Div(nodeRaiseTarget, defaultCount)) != 0 ||
			req.NodeSaleDuration == 0 || req.NodeVestingCliffDuration == 0 ||
			req.NodeVestingTotalDuration <= req.NodeVestingCliffDuration || req.GovernanceVotingPeriod == 0 || req.GovernanceTimelock == 0 || req.GraduationMinTradingDuration == 0 || req.GraduationMinTradingDuration > 180*24*60*60 || req.GraduationNotice == 0 || req.GraduationVolumeWindow == 0 ||
			req.GraduationTurnoverBps == 0 || req.GraduationTurnoverBps > 10_000 ||
			curveHash == ([32]byte{}) || curvePointsHash == ([32]byte{}) {
			return nil, errors.New("enabled scale tier parameters violate SeedXPlatform bounds")
		}
	}
	ab, err := chainabi.Platform()
	if err != nil {
		return nil, err
	}
	data, err := ab.Pack("setScaleTier", tierID, common.HexToAddress(req.CurveTableAddress), common.HexToAddress(req.GraduationAdapter), fOpen,
		minCount, defaultCount, maxCount, minPrice, defaultPrice, maxPrice,
		new(big.Int).SetUint64(req.NodeSaleDuration), new(big.Int).SetUint64(req.NodeVestingCliffDuration), new(big.Int).SetUint64(req.NodeVestingTotalDuration),
		new(big.Int).SetUint64(req.GovernanceVotingPeriod), new(big.Int).SetUint64(req.GovernanceTimelock),
		new(big.Int).SetUint64(req.GraduationMinTradingDuration), new(big.Int).SetUint64(req.GraduationNotice), new(big.Int).SetUint64(req.GraduationVolumeWindow),
		new(big.Int).SetUint64(req.GraduationTurnoverBps), curveHash, curvePointsHash, req.Enabled)
	if err != nil {
		return nil, err
	}
	platformTarget := strings.ToLower(deployment.Contracts.SeedXPlatform)
	target := platformTarget
	method := "setScaleTier"
	calldata := "0x" + common.Bytes2Hex(data)
	expectedCaller := platformAdmin
	nestedTarget := ""
	nestedCalldata := ""
	if usesMultisig {
		multisigABI, multisigErr := chainabi.Multisig()
		if multisigErr != nil {
			return nil, multisigErr
		}
		outer, packErr := multisigABI.Pack("submit", common.HexToAddress(platformTarget), big.NewInt(0), data)
		if packErr != nil {
			return nil, packErr
		}
		target = multisigAddress
		method = "submit"
		calldata = "0x" + common.Bytes2Hex(outer)
		expectedCaller = "platform multisig signer"
		nestedTarget = platformTarget
		nestedCalldata = "0x" + common.Bytes2Hex(data)
	}
	preflight, err := evaluateTxPreflight(userAddress, target, calldata, nil, nil)
	if err != nil {
		return nil, err
	}
	return &models.PlatformTxParamsResponse{
		Target: target, Method: method, Value: "0", ChainID: chainID(), Calldata: calldata,
		Args: map[string]string{"scaleTier": strings.ToLower(req.ScaleTier), "tierName": req.TierName,
			"nodeSaleDuration": strconv.FormatUint(req.NodeSaleDuration, 10), "nodeVestingCliffDuration": strconv.FormatUint(req.NodeVestingCliffDuration, 10),
			"nodeVestingTotalDuration":       strconv.FormatUint(req.NodeVestingTotalDuration, 10),
			"graduationMinTradingDuration":   strconv.FormatUint(req.GraduationMinTradingDuration, 10),
			"graduationVolumeWindow":         strconv.FormatUint(req.GraduationVolumeWindow, 10),
			"graduationTurnoverThresholdBps": strconv.FormatUint(req.GraduationTurnoverBps, 10),
			"enabled":                        strconv.FormatBool(req.Enabled), "scope": "future_projects"},
		ExpectedCaller: expectedCaller, NestedTarget: nestedTarget, NestedCalldata: nestedCalldata,
		SnapshotBlock: currentRPCBlock(), Preflight: preflight,
	}, nil
}

func (s *AdminService) BuildCreationFeeTxParams(userAddress string, req models.CreationFeeTxParamsRequest) (*models.PlatformTxParamsResponse, error) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return nil, err
	}
	newFee, err := parseDecimalToUnits(req.NewCreationFee, protocolStableDecimals())
	if err != nil || newFee.Sign() < 0 {
		return nil, errors.New("invalid newCreationFee")
	}
	platformABI, err := chainabi.Platform()
	if err != nil {
		return nil, err
	}
	inner, err := platformABI.Pack("updateCreationFee", newFee)
	if err != nil {
		return nil, err
	}
	multisigABI, err := chainabi.Multisig()
	if err != nil {
		return nil, err
	}
	platform := strings.ToLower(deployment.Contracts.SeedXPlatform)
	outer, err := multisigABI.Pack("submit", common.HexToAddress(platform), big.NewInt(0), inner)
	if err != nil {
		return nil, err
	}
	target := strings.ToLower(deployment.Contracts.PlatformMultisig)
	calldata := "0x" + common.Bytes2Hex(outer)
	preflight, err := evaluateTxPreflight(strings.ToLower(strings.TrimSpace(userAddress)), target, calldata, nil, nil)
	if err != nil {
		return nil, err
	}
	return &models.PlatformTxParamsResponse{
		Target: target, Method: "submit", Value: "0", ChainID: chainID(), Calldata: calldata,
		Args: map[string]string{"newCreationFee": req.NewCreationFee}, ExpectedCaller: "platform multisig signer",
		NestedTarget: platform, NestedCalldata: "0x" + common.Bytes2Hex(inner), SnapshotBlock: currentRPCBlock(), Preflight: preflight,
	}, nil
}

func (s *AdminService) BuildTierEconomicPolicyTxParams(userAddress string, req models.TierEconomicPolicyTxParamsRequest) (*models.PlatformTxParamsResponse, error) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return nil, err
	}
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	expectedCaller := strings.ToLower(deployment.Roles.PlatformAdmin)
	if !strings.EqualFold(userAddress, expectedCaller) {
		return nil, errors.New("authenticated wallet is not platformAdmin")
	}
	if !regexp.MustCompile(`^0x[0-9a-fA-F]{64}$`).MatchString(req.ScaleTier) || common.HexToHash(req.ScaleTier) == (common.Hash{}) {
		return nil, errors.New("invalid scaleTier")
	}
	if err := validateTierEconomicPolicyValues(req.BuyFeeRatePpm, req.SellFeeRatePpm, req.ProfitTaxRatePpm); err != nil {
		return nil, err
	}
	ab, err := chainabi.Platform()
	if err != nil {
		return nil, err
	}
	var tierID [32]byte
	copy(tierID[:], common.HexToHash(req.ScaleTier).Bytes())
	data, err := ab.Pack("setTierEconomicPolicy", tierID, new(big.Int).SetUint64(req.BuyFeeRatePpm), new(big.Int).SetUint64(req.SellFeeRatePpm), new(big.Int).SetUint64(req.ProfitTaxRatePpm))
	if err != nil {
		return nil, err
	}
	target := strings.ToLower(deployment.Contracts.SeedXPlatform)
	calldata := "0x" + common.Bytes2Hex(data)
	preflight, err := evaluateTxPreflight(userAddress, target, calldata, nil, nil)
	if err != nil {
		return nil, err
	}
	return &models.PlatformTxParamsResponse{
		Target: target, Method: "setTierEconomicPolicy", Value: "0", ChainID: chainID(), Calldata: calldata,
		Args: map[string]string{
			"scaleTier": strings.ToLower(req.ScaleTier), "buyFeeRatePpm": strconv.FormatUint(req.BuyFeeRatePpm, 10),
			"sellFeeRatePpm": strconv.FormatUint(req.SellFeeRatePpm, 10), "profitTaxRatePpm": strconv.FormatUint(req.ProfitTaxRatePpm, 10),
			"scope": "future_projects",
		},
		ExpectedCaller: expectedCaller, SnapshotBlock: currentRPCBlock(), Preflight: preflight,
	}, nil
}

func validateTierEconomicPolicyValues(buyFeeRatePpm, sellFeeRatePpm, profitTaxRatePpm uint64) error {
	if buyFeeRatePpm < 100 || buyFeeRatePpm > 50_000 || buyFeeRatePpm%100 != 0 ||
		sellFeeRatePpm < 100 || sellFeeRatePpm > 50_000 || sellFeeRatePpm%100 != 0 ||
		profitTaxRatePpm > 300_000 || profitTaxRatePpm%100 != 0 {
		return errors.New("economic policy violates contract bounds: buy/sell must be 100-50000 ppm and profit tax 0-300000 ppm, all in steps of 100")
	}
	return nil
}

func (s *AdminService) BuildTierDistributionPolicyTxParams(userAddress string, req models.TierDistributionPolicyTxParamsRequest) (*models.PlatformTxParamsResponse, error) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return nil, err
	}
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	expectedCaller := strings.ToLower(deployment.Roles.PlatformAdmin)
	if !strings.EqualFold(userAddress, expectedCaller) {
		return nil, errors.New("authenticated wallet is not platformAdmin")
	}
	if !regexp.MustCompile(`^0x[0-9a-fA-F]{64}$`).MatchString(req.ScaleTier) || common.HexToHash(req.ScaleTier) == (common.Hash{}) {
		return nil, errors.New("invalid scaleTier")
	}
	if err := validateTierDistributionPolicyValues(req.FloorBps, req.NodeBps, req.IssuerBps, req.PlatformBps); err != nil {
		return nil, err
	}
	ab, err := chainabi.Platform()
	if err != nil {
		return nil, err
	}
	var tierID [32]byte
	copy(tierID[:], common.HexToHash(req.ScaleTier).Bytes())
	data, err := ab.Pack("setTierDistributionPolicy", tierID, req.FloorBps, req.NodeBps, req.IssuerBps, req.PlatformBps)
	if err != nil {
		return nil, err
	}
	target := strings.ToLower(deployment.Contracts.SeedXPlatform)
	calldata := "0x" + common.Bytes2Hex(data)
	preflight, err := evaluateTxPreflight(userAddress, target, calldata, nil, nil)
	if err != nil {
		return nil, err
	}
	return &models.PlatformTxParamsResponse{
		Target: target, Method: "setTierDistributionPolicy", Value: "0", ChainID: chainID(), Calldata: calldata,
		Args: map[string]string{
			"scaleTier": strings.ToLower(req.ScaleTier), "floorBps": strconv.FormatUint(uint64(req.FloorBps), 10),
			"nodeBps": strconv.FormatUint(uint64(req.NodeBps), 10), "issuerBps": strconv.FormatUint(uint64(req.IssuerBps), 10),
			"platformBps": strconv.FormatUint(uint64(req.PlatformBps), 10), "scope": "future_projects",
		},
		ExpectedCaller: expectedCaller, SnapshotBlock: currentRPCBlock(), Preflight: preflight,
	}, nil
}

func validateTierDistributionPolicyValues(floorBps, nodeBps, issuerBps, platformBps uint16) error {
	if uint32(floorBps)+uint32(platformBps) != 7_000 {
		return errors.New("floorBps and platformBps must total 7000 bps")
	}
	if uint32(nodeBps)+uint32(issuerBps) != 3_000 {
		return errors.New("nodeBps and issuerBps must total 3000 bps")
	}
	nonFloor := uint32(nodeBps) + uint32(issuerBps) + uint32(platformBps)
	lpNodeBps := uint32(nodeBps) * 10_000 / nonFloor
	if 10_000-lpNodeBps < 1_000 {
		return errors.New("derived creator and platform LP share must total at least 1000 bps")
	}
	return nil
}
