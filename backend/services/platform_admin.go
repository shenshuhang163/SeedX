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
	expectedCaller := strings.ToLower(deployment.Deployer.PlatformAdmin)
	if !strings.EqualFold(userAddress, expectedCaller) {
		return nil, errors.New("authenticated wallet is not platformAdmin")
	}
	if !regexp.MustCompile(`^0x[0-9a-fA-F]{64}$`).MatchString(req.ScaleTier) || !common.IsHexAddress(req.CurveTableAddress) || !common.IsHexAddress(req.GraduationAdapter) {
		return nil, errors.New("invalid scale tier or contract address")
	}
	parseInteger := func(value, name string) (*big.Int, error) {
		parsed, ok := new(big.Int).SetString(strings.TrimSpace(value), 10)
		if !ok || parsed.Sign() < 0 {
			return nil, errors.New("invalid " + name)
		}
		return parsed, nil
	}
	fOpen, err := parseDecimalToWei(req.FOpen)
	if err != nil || fOpen.Sign() <= 0 {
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
	minPrice, err := parseDecimalToWei(req.MinNodePrice)
	if err != nil {
		return nil, errors.New("invalid minNodePrice")
	}
	defaultPrice, err := parseDecimalToWei(req.DefaultNodePrice)
	if err != nil {
		return nil, errors.New("invalid defaultNodePrice")
	}
	maxPrice, err := parseDecimalToWei(req.MaxNodePrice)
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
	ab, err := chainabi.Platform()
	if err != nil {
		return nil, err
	}
	data, err := ab.Pack("setScaleTier", tierID, common.HexToAddress(req.CurveTableAddress), common.HexToAddress(req.GraduationAdapter), fOpen,
		minCount, defaultCount, maxCount, minPrice, defaultPrice, maxPrice, req.MaxNodePurchaseBps,
		new(big.Int).SetUint64(req.NodeSaleDuration), new(big.Int).SetUint64(req.GovernanceVotingPeriod), new(big.Int).SetUint64(req.GovernanceTimelock),
		new(big.Int).SetUint64(req.GraduationMinTradingDuration), new(big.Int).SetUint64(req.GraduationNotice), new(big.Int).SetUint64(req.GraduationVolumeWindow), curveHash, curvePointsHash, req.Enabled)
	if err != nil {
		return nil, err
	}
	target := strings.ToLower(deployment.Contracts.SeedXPlatform)
	calldata := "0x" + common.Bytes2Hex(data)
	preflight, err := evaluateTxPreflight(userAddress, target, calldata, false, nil, nil)
	if err != nil {
		return nil, err
	}
	return &models.PlatformTxParamsResponse{
		Target: target, Method: "setScaleTier", Value: "0", ChainID: chainID(), Calldata: calldata,
		Args:           map[string]string{"scaleTier": strings.ToLower(req.ScaleTier), "tierName": req.TierName, "nodeSaleDuration": strconv.FormatUint(req.NodeSaleDuration, 10), "enabled": strconv.FormatBool(req.Enabled)},
		ExpectedCaller: expectedCaller, SnapshotBlock: currentRPCBlock(), Preflight: preflight,
	}, nil
}

func (s *AdminService) BuildCreationFeeTxParams(userAddress string, req models.CreationFeeTxParamsRequest) (*models.PlatformTxParamsResponse, error) {
	deployment, err := loadCanonicalDeployment()
	if err != nil {
		return nil, err
	}
	newFee, err := parseDecimalToWei(req.NewCreationFee)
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
	preflight, err := evaluateTxPreflight(strings.ToLower(strings.TrimSpace(userAddress)), target, calldata, false, nil, nil)
	if err != nil {
		return nil, err
	}
	return &models.PlatformTxParamsResponse{
		Target: target, Method: "submit", Value: "0", ChainID: chainID(), Calldata: calldata,
		Args: map[string]string{"newCreationFee": req.NewCreationFee}, ExpectedCaller: "platform multisig signer",
		NestedTarget: platform, NestedCalldata: "0x" + common.Bytes2Hex(inner), SnapshotBlock: currentRPCBlock(), Preflight: preflight,
	}, nil
}
