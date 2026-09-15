package chain

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"math/big"
	"strconv"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/ethclient"
	"golang.org/x/sync/singleflight"

	"seedx-launchpad/backend/chainabi"
	"seedx-launchpad/backend/internal/timeutil"
	"seedx-launchpad/backend/models"
)

type ProjectChainReader interface {
	GetProjectState(projectAddress string) (*models.OnChainProjectState, error)
	GetUserPosition(projectAddress string, userAddress string) (*models.UserPosition, error)
	GetUserClaimables(projectAddress string, userAddress string, blockNumber uint64) (feeStable string, taxStable string, unlockedToken string, altToken string, pledgeCostBasis string, err error)
	GetNodeTokenUnit(projectAddress string) (string, error)
}

type RPCProjectChainReader struct {
	client    *ethclient.Client
	chainID   int64
	abi       abi.ABI
	stateView common.Address
}

var (
	projectStaticViewsCache = newBoundedTTLCache[map[string][]interface{}](4096)
	projectStateCache       = newBoundedTTLCache[*models.OnChainProjectState](4096)
	userPositionCache       = newBoundedTTLCache[*models.UserPosition](8192)
	tokenDecimalsCache      = newBoundedTTLCache[uint8](4096)
	projectStateFlight      singleflight.Group
	userPositionFlight      singleflight.Group
)

var immutableProjectViewMethods = []string{
	"issuer", "platformPayout", "stableToken", "curveTable", "altToken", "altTokenPerNode", "curveParamsHash",
	"minSingleBuy", "nodeTarget", "nodeSaleDeadline", "nodeCount", "nodePrice", "nodeTokenUnit", "maxNodesPerAddress",
	"graduationAdapter", "governanceVotingPeriod", "governanceTimelock", "vestingConfig",
}

var dynamicProjectViewMethods = []string{
	"projectState", "currentPrice", "floorPrice", "totalSupply", "supplyUserTotal", "supplyNode", "supplyPledged",
	"totalPledgeDebt", "floorPool", "reserveCash", "buyFeeRate", "sellFeeRate", "profitTaxRate", "tradingStartedAt", "presaleLockStart", "volume30d",
	"graduationAnnounceTime", "graduatedPoolId", "graduationHookOrLock", "feeFloorBps", "feeNodeBps", "feeIssuerBps",
	"feePlatformBps", "taxPolicy", "floorAllocationBps", "ratchetThresholdBps", "nextProposalId", "nodeSold", "nodeVotingEpoch",
	"graduationConfig",
}

const erc20DecimalsABI = `[{"inputs":[],"name":"decimals","outputs":[{"internalType":"uint8","name":"","type":"uint8"}],"stateMutability":"view","type":"function"}]`
const uniswapV4StateViewABI = `[{"inputs":[{"internalType":"PoolId","name":"poolId","type":"bytes32"}],"name":"getSlot0","outputs":[{"internalType":"uint160","name":"sqrtPriceX96","type":"uint160"},{"internalType":"int24","name":"tick","type":"int24"},{"internalType":"uint24","name":"protocolFee","type":"uint24"},{"internalType":"uint24","name":"lpFee","type":"uint24"}],"stateMutability":"view","type":"function"}]`

type projectViewCall struct {
	method string
	args   []interface{}
}

func (r *RPCProjectChainReader) batchProjectCalls(ctx context.Context, projectAddress string, blockNumber uint64, calls []projectViewCall) (map[string][]interface{}, error) {
	target := common.HexToAddress(projectAddress)
	contractCalls := make([]ContractCall, len(calls))
	for i, call := range calls {
		data, err := r.abi.Pack(call.method, call.args...)
		if err != nil {
			return nil, err
		}
		contractCalls[i] = ContractCall{Target: target, Data: data}
	}
	results, err := BatchContractCalls(ctx, r.client, r.chainID, new(big.Int).SetUint64(blockNumber), contractCalls)
	if err != nil {
		return nil, err
	}
	values := make(map[string][]interface{}, len(calls))
	for i, call := range calls {
		if results[i].Err != nil {
			return nil, fmt.Errorf("%s eth_call failed: %w", call.method, results[i].Err)
		}
		if len(results[i].Data) == 0 {
			return nil, fmt.Errorf("%s eth_call returned an empty result", call.method)
		}
		decoded, err := r.abi.Unpack(call.method, results[i].Data)
		if err != nil {
			return nil, fmt.Errorf("decode %s result: %w", call.method, err)
		}
		values[call.method] = decoded
	}
	return values, nil
}

func NewRPCProjectChainReader(rpcURL string, chainID int64, stateViewAddress ...string) (*RPCProjectChainReader, error) {
	rpcURL = strings.TrimSpace(rpcURL)
	if rpcURL == "" {
		return nil, errors.New("chain rpc url is required")
	}
	parsedABI, err := chainabi.Project()
	if err != nil {
		return nil, err
	}
	client, err := GetSharedClient(rpcURL, chainID)
	if err != nil {
		return nil, err
	}
	reader := &RPCProjectChainReader{client: client, chainID: chainID, abi: parsedABI}
	if len(stateViewAddress) > 0 {
		configured := strings.TrimSpace(stateViewAddress[0])
		if configured != "" {
			if !common.IsHexAddress(configured) {
				return nil, errors.New("invalid Uniswap v4 StateView address")
			}
			reader.stateView = common.HexToAddress(configured)
		}
	}
	return reader, nil
}

func (r *RPCProjectChainReader) batchProjectViews(ctx context.Context, projectAddress string, blockNumber uint64, methods []string) (map[string][]interface{}, error) {
	calls := make([]projectViewCall, 0, len(methods))
	for _, method := range methods {
		calls = append(calls, projectViewCall{method: method})
	}
	return r.batchProjectCalls(ctx, projectAddress, blockNumber, calls)
}

func (r *RPCProjectChainReader) GetProjectState(projectAddress string) (*models.OnChainProjectState, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	blockNumber, err := LatestBlockNumber(ctx, r.client)
	if err != nil {
		return nil, err
	}
	return r.GetProjectStateAtBlock(projectAddress, blockNumber)
}

func (r *RPCProjectChainReader) GetProjectStateAtBlock(projectAddress string, blockNumber uint64) (*models.OnChainProjectState, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if !common.IsHexAddress(projectAddress) {
		return nil, errors.New("invalid project address")
	}
	if blockNumber == 0 {
		return nil, errors.New("project snapshot block is required")
	}
	cacheKey := fmt.Sprintf("%d:%s:%d", r.chainID, projectAddress, blockNumber)
	if cached, ok := projectStateCache.get(cacheKey); ok && cached != nil {
		result := *cached
		return &result, nil
	}
	value, err, _ := projectStateFlight.Do(cacheKey, func() (interface{}, error) {
		if cached, ok := projectStateCache.get(cacheKey); ok && cached != nil {
			return cached, nil
		}
		state, readErr := r.readProjectStateAtBlock(projectAddress, blockNumber)
		if readErr != nil {
			return nil, readErr
		}
		stored := *state
		projectStateCache.set(cacheKey, &stored, 12*time.Second)
		return &stored, nil
	})
	if err != nil {
		return nil, err
	}
	result := *(value.(*models.OnChainProjectState))
	return &result, nil
}

func (r *RPCProjectChainReader) readProjectStateAtBlock(projectAddress string, blockNumber uint64) (*models.OnChainProjectState, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	staticKey := fmt.Sprintf("%d:%s", r.chainID, projectAddress)
	staticViews, staticCached := projectStaticViewsCache.get(staticKey)
	methods := append([]string(nil), dynamicProjectViewMethods...)
	if !staticCached {
		methods = append(methods, immutableProjectViewMethods...)
	}
	views, err := r.batchProjectViews(ctx, projectAddress, blockNumber, methods)
	if err != nil {
		return nil, err
	}
	if staticCached {
		for method, values := range staticViews {
			views[method] = values
		}
	} else {
		staticViews = make(map[string][]interface{}, len(immutableProjectViewMethods))
		for _, method := range immutableProjectViewMethods {
			staticViews[method] = views[method]
		}
		projectStaticViewsCache.set(staticKey, staticViews, 24*time.Hour)
	}
	bigValue := func(method string) *big.Int {
		if values := views[method]; len(values) > 0 {
			return valueAsBigInt(values[0])
		}
		return big.NewInt(0)
	}
	addressValue := func(method string) common.Address {
		if values := views[method]; len(values) > 0 {
			return valueAsAddress(values[0])
		}
		return common.Address{}
	}
	state := uint8(0)
	if values := views["projectState"]; len(values) > 0 {
		state, _ = values[0].(uint8)
	}
	currentPrice := bigValue("currentPrice")
	floorPrice := bigValue("floorPrice")
	totalSupply := bigValue("totalSupply")
	nodeSold := bigValue("nodeSold")
	nodeCount := bigValue("nodeCount")
	nodeTokenUnit := bigValue("nodeTokenUnit")
	floorPool := bigValue("floorPool")
	reserveCash := bigValue("reserveCash")
	marketPool := big.NewInt(0)
	if reserveCash.Cmp(floorPool) > 0 {
		marketPool.Sub(reserveCash, floorPool)
	}
	poolID := [32]byte{}
	if values := views["graduatedPoolId"]; len(values) > 0 {
		poolID, _ = values[0].([32]byte)
	}
	curveParamsHash := [32]byte{}
	if values := views["curveParamsHash"]; len(values) > 0 {
		curveParamsHash, _ = values[0].([32]byte)
	}
	feeFloorBps := bigValue("feeFloorBps").Uint64()
	feeNodeBps := bigValue("feeNodeBps").Uint64()
	feeIssuerBps := bigValue("feeIssuerBps").Uint64()
	feePlatformBps := bigValue("feePlatformBps").Uint64()
	taxFloorBps, taxNodeBps, taxIssuerBps, taxPlatformBps := uint64(0), uint64(0), uint64(0), uint64(0)
	if values := views["taxPolicy"]; len(values) == 4 {
		taxFloorBps = valueAsBigInt(values[0]).Uint64()
		taxNodeBps = valueAsBigInt(values[1]).Uint64()
		taxIssuerBps = valueAsBigInt(values[2]).Uint64()
		taxPlatformBps = valueAsBigInt(values[3]).Uint64()
	}
	floorAllocationBps := bigValue("floorAllocationBps").Uint64()
	ratchetThresholdBps := bigValue("ratchetThresholdBps").Uint64()
	altToken := addressValue("altToken")
	stableToken := addressValue("stableToken")
	stableTokenDecimals := r.readTokenDecimals(ctx, stableToken, new(big.Int).SetUint64(blockNumber))
	altTokenDecimals := r.readTokenDecimals(ctx, altToken, new(big.Int).SetUint64(blockNumber))
	altTokenPerNode := bigValue("altTokenPerNode")
	nodeVestingCliffDuration := uint64(0)
	nodeVestingTotalDuration := uint64(0)
	if values := views["vestingConfig"]; len(values) == 2 {
		nodeVestingCliffDuration = valueAsBigInt(values[0]).Uint64()
		nodeVestingTotalDuration = valueAsBigInt(values[1]).Uint64()
	}
	graduationMinTradingDuration := uint64(0)
	graduationNotice := uint64(0)
	graduationVolumeWindow := uint64(0)
	graduationTurnoverThresholdBps := uint64(0)
	if values := views["graduationConfig"]; len(values) == 4 {
		graduationMinTradingDuration = valueAsBigInt(values[0]).Uint64()
		graduationNotice = valueAsBigInt(values[1]).Uint64()
		graduationVolumeWindow = valueAsBigInt(values[2]).Uint64()
		graduationTurnoverThresholdBps = valueAsBigInt(values[3]).Uint64()
	}
	result := &models.OnChainProjectState{
		ProjectAddress: projectAddress, ChainID: r.chainID, BlockNumber: blockNumber,
		Issuer: strings.ToLower(addressValue("issuer").Hex()), PlatformPayout: strings.ToLower(addressValue("platformPayout").Hex()),
		StableToken: strings.ToLower(stableToken.Hex()), StableTokenDecimals: stableTokenDecimals, CurveTable: strings.ToLower(addressValue("curveTable").Hex()), CurveParamsHash: common.BytesToHash(curveParamsHash[:]).Hex(),
		AltToken: strings.ToLower(altToken.Hex()), AltTokenDecimals: altTokenDecimals,
		AltTokenPerNode: formatWeiDecimal(altTokenPerNode, int(altTokenDecimals), int(altTokenDecimals)), AltTokenPerNodeWei: altTokenPerNode.String(),
		ProjectState: projectStateName(state), CurrentPrice: formatWeiDecimal(currentPrice, int(stableTokenDecimals), 8),
		FloorPrice: formatWeiDecimal(floorPrice, int(stableTokenDecimals), 8), SupplyTotal: formatWeiDecimal(totalSupply, 18, 18),
		SupplyUserTotal:       formatWeiDecimal(bigValue("supplyUserTotal"), 18, 18),
		SupplyNode:            formatWeiDecimal(bigValue("supplyNode"), 18, 18),
		SupplyPledged:         formatWeiDecimal(bigValue("supplyPledged"), 18, 18),
		TotalPledgeDebtStable: formatWeiDecimal(bigValue("totalPledgeDebt"), int(stableTokenDecimals), int(stableTokenDecimals)),
		CurveSupply:           formatWeiDecimal(totalSupply, 18, 18), FloorPool: formatWeiDecimal(floorPool, int(stableTokenDecimals), int(stableTokenDecimals)),
		MarketPool: formatWeiDecimal(marketPool, int(stableTokenDecimals), int(stableTokenDecimals)), ReserveCash: formatWeiDecimal(reserveCash, int(stableTokenDecimals), int(stableTokenDecimals)),
		FloorAllocationBps: strconv.FormatUint(floorAllocationBps, 10), RatchetThresholdBps: strconv.FormatUint(ratchetThresholdBps, 10),
		RatchetThreshold: formatWeiDecimal(new(big.Int).Mul(new(big.Int).SetUint64(ratchetThresholdBps), big.NewInt(10_000)), 6, 6), BuyFeeRate: formatRatePPM(bigValue("buyFeeRate")),
		SellFeeRate: formatRatePPM(bigValue("sellFeeRate")), ProfitTaxRate: formatRatePPM(bigValue("profitTaxRate")),
		MinSingleBuyStable: formatWeiDecimal(bigValue("minSingleBuy"), int(stableTokenDecimals), int(stableTokenDecimals)),
		NodeSold:           nodeSold.Uint64(), NodeCount: nodeCount.Uint64(), NodePriceStable: formatWeiDecimal(bigValue("nodePrice"), int(stableTokenDecimals), int(stableTokenDecimals)),
		NodeTargetStable: formatWeiDecimal(bigValue("nodeTarget"), int(stableTokenDecimals), int(stableTokenDecimals)), NodeTokenUnit: formatWeiDecimal(nodeTokenUnit, 18, 18), NodeSaleDeadline: bigValue("nodeSaleDeadline").Uint64(), PresaleLockStart: bigValue("presaleLockStart").Uint64(),
		NodeProgressPct:  formatPercentRatio(nodeSold, nodeCount, 6),
		TradingStartedAt: bigValue("tradingStartedAt").Uint64(), GraduationWindowVolume: formatWeiDecimal(bigValue("volume30d"), int(stableTokenDecimals), int(stableTokenDecimals)), MaxNodesPerAddress: bigValue("maxNodesPerAddress").Uint64(),
		NodeVestingCliffDuration: nodeVestingCliffDuration, NodeVestingTotalDuration: nodeVestingTotalDuration,
		GraduationAnnounceTime: bigValue("graduationAnnounceTime").Uint64(), GraduatedAt: 0,
		GraduatedPoolID:           "0x" + common.Bytes2Hex(poolID[:]),
		GraduationAdapter:         strings.ToLower(addressValue("graduationAdapter").Hex()),
		GraduationHookOrLock:      strings.ToLower(addressValue("graduationHookOrLock").Hex()),
		VotingPeriodDuration:      bigValue("governanceVotingPeriod").Uint64(),
		TimelockDelayDuration:     bigValue("governanceTimelock").Uint64(),
		GraduationTradingDuration: graduationMinTradingDuration,
		GraduationAnnounceDelay:   graduationNotice,
		GraduationVolumeWindow:    graduationVolumeWindow,
		GraduationTurnoverBps:     graduationTurnoverThresholdBps,
		FeeFloorBps:               strconv.FormatUint(feeFloorBps, 10), FeeNodeBps: strconv.FormatUint(feeNodeBps, 10),
		FeeIssuerBps: strconv.FormatUint(feeIssuerBps, 10), FeePlatformBps: strconv.FormatUint(feePlatformBps, 10),
		TaxFloorBps: strconv.FormatUint(taxFloorBps, 10), TaxNodeBps: strconv.FormatUint(taxNodeBps, 10),
		TaxIssuerBps: strconv.FormatUint(taxIssuerBps, 10), TaxPlatformBps: strconv.FormatUint(taxPlatformBps, 10),
		LPFeeNodeBps: "", LPFeeCreatorBps: "", LPFeePlatformBps: "", NextProposalID: bigValue("nextProposalId").Uint64(), NodeVotingEpoch: bigValue("nodeVotingEpoch").Uint64(),
		TotalVotingPower: normalizeVotingPowerWithUnit(bigValue("supplyNode"), nodeTokenUnit), LastSyncedAt: time.Now().Format(time.RFC3339),
		DataSource: "chain-rpc",
	}
	result.MarketPrice = result.CurrentPrice
	result.MarketPriceSnapshotBlock = blockNumber
	if state == 4 {
		result.MarketPriceSource = "graduation_price_fallback"
		if price, priceErr := r.readGraduatedMarketPrice(ctx, projectAddress, stableToken, stableTokenDecimals, poolID, blockNumber); priceErr == nil {
			result.MarketPrice = price
			result.MarketPriceSource = "uniswap_v4_slot0"
			result.MarketPriceLive = true
		}
	} else if state == 2 || state == 3 {
		result.MarketPriceSource = "bonding_curve"
		result.MarketPriceLive = true
	} else {
		result.MarketPrice = "0"
		result.MarketPriceSource = "unavailable"
	}
	return result, nil
}

func (r *RPCProjectChainReader) readGraduatedMarketPrice(ctx context.Context, projectAddress string, stableToken common.Address, stableDecimals uint8, poolID [32]byte, blockNumber uint64) (string, error) {
	if r.stateView == (common.Address{}) {
		return "", errors.New("Uniswap v4 StateView is not configured")
	}
	if poolID == ([32]byte{}) {
		return "", errors.New("graduated pool id is unavailable")
	}
	stateViewABI, err := abi.JSON(strings.NewReader(uniswapV4StateViewABI))
	if err != nil {
		return "", err
	}
	data, err := stateViewABI.Pack("getSlot0", poolID)
	if err != nil {
		return "", err
	}
	output, err := r.client.CallContract(ctx, ethereum.CallMsg{To: &r.stateView, Data: data}, new(big.Int).SetUint64(blockNumber))
	if err != nil {
		return "", err
	}
	values, err := stateViewABI.Unpack("getSlot0", output)
	if err != nil || len(values) == 0 {
		return "", errors.New("cannot decode Uniswap v4 slot0")
	}
	sqrtPriceX96 := valueAsBigInt(values[0])
	if sqrtPriceX96.Sign() <= 0 {
		return "", errors.New("Uniswap v4 pool price is unavailable")
	}

	// slot0 stores currency1/currency0 in raw token units. Pool currencies are
	// address-sorted, so convert the ratio to stable-token units per project token.
	return uniswapV4StablePerProjectToken(sqrtPriceX96, stableToken, common.HexToAddress(projectAddress), stableDecimals)
}

func uniswapV4StablePerProjectToken(sqrtPriceX96 *big.Int, stableToken, projectToken common.Address, stableDecimals uint8) (string, error) {
	if sqrtPriceX96 == nil || sqrtPriceX96.Sign() <= 0 {
		return "", errors.New("Uniswap v4 pool price is unavailable")
	}
	sqrtSquared := new(big.Int).Mul(new(big.Int).Set(sqrtPriceX96), sqrtPriceX96)
	q192 := new(big.Int).Lsh(big.NewInt(1), 192)
	projectScale := new(big.Int).Exp(big.NewInt(10), big.NewInt(18), nil)
	stableScale := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(stableDecimals)), nil)
	displayScale := new(big.Int).Exp(big.NewInt(10), big.NewInt(18), nil)
	numerator := new(big.Int).Mul(projectScale, displayScale)
	denominator := new(big.Int).Set(stableScale)
	if bytes.Compare(stableToken.Bytes(), projectToken.Bytes()) < 0 {
		numerator.Mul(numerator, q192)
		denominator.Mul(denominator, sqrtSquared)
	} else {
		numerator.Mul(numerator, sqrtSquared)
		denominator.Mul(denominator, q192)
	}
	if denominator.Sign() <= 0 {
		return "", errors.New("invalid Uniswap v4 market-price denominator")
	}
	priceScaled := new(big.Int).Quo(numerator, denominator)
	return formatWeiDecimal(priceScaled, 18, 18), nil
}

func (r *RPCProjectChainReader) GetUserPosition(projectAddress string, userAddress string) (*models.UserPosition, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	blockNumber, err := LatestBlockNumber(ctx, r.client)
	if err != nil {
		return nil, err
	}
	return r.GetUserPositionAtBlock(projectAddress, userAddress, blockNumber)
}

func (r *RPCProjectChainReader) GetUserPositionAtBlock(projectAddress string, userAddress string, blockNumber uint64) (*models.UserPosition, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	if !common.IsHexAddress(projectAddress) || !common.IsHexAddress(userAddress) {
		return nil, errors.New("invalid address")
	}
	if blockNumber == 0 {
		return nil, errors.New("user-position snapshot block is required")
	}
	cacheKey := fmt.Sprintf("%d:%s:%s:%d", r.chainID, projectAddress, userAddress, blockNumber)
	if cached, ok := userPositionCache.get(cacheKey); ok && cached != nil {
		result := *cached
		return &result, nil
	}
	value, err, _ := userPositionFlight.Do(cacheKey, func() (interface{}, error) {
		if cached, ok := userPositionCache.get(cacheKey); ok && cached != nil {
			return cached, nil
		}
		position, readErr := r.readUserPositionAtBlock(projectAddress, userAddress, blockNumber)
		if readErr != nil {
			return nil, readErr
		}
		stored := *position
		userPositionCache.set(cacheKey, &stored, 8*time.Second)
		return &stored, nil
	})
	if err != nil {
		return nil, err
	}
	result := *(value.(*models.UserPosition))
	return &result, nil
}

func (r *RPCProjectChainReader) LatestBlock(ctx context.Context) (uint64, error) {
	return LatestBlockNumber(ctx, r.client)
}

func (r *RPCProjectChainReader) readUserPositionAtBlock(projectAddress string, userAddress string, blockNumber uint64) (*models.UserPosition, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	user := common.HexToAddress(userAddress)
	userMethods := []string{
		"balanceOf", "nodes", "claimableUnlocked", "nodeSoldBy", "claimableFees", "claimableTaxes", "pledgePosition",
		"costBasis", "claimableAltToken", "altTokenLocked", "altTokenClaimed",
		"nodeCostBasisTotal", "nodeCostBasisClaimed", "zeroCostBalance",
	}
	calls := make([]projectViewCall, 0, len(userMethods)+4)
	for _, method := range userMethods {
		calls = append(calls, projectViewCall{method: method, args: []interface{}{user}})
	}
	calls = append(calls, projectViewCall{method: "presaleLockStart"})
	staticViews, staticCached := projectStaticViewsCache.get(fmt.Sprintf("%d:%s", r.chainID, projectAddress))
	if !staticCached || len(staticViews["nodeTokenUnit"]) == 0 {
		calls = append(calls, projectViewCall{method: "nodeTokenUnit"})
	}
	if !staticCached || len(staticViews["altToken"]) == 0 {
		calls = append(calls, projectViewCall{method: "altToken"})
	}
	if !staticCached || len(staticViews["stableToken"]) == 0 {
		calls = append(calls, projectViewCall{method: "stableToken"})
	}
	views, err := r.batchProjectCalls(ctx, projectAddress, blockNumber, calls)
	if err != nil {
		return nil, err
	}
	if staticCached {
		views["nodeTokenUnit"] = staticViews["nodeTokenUnit"]
		views["altToken"] = staticViews["altToken"]
		views["stableToken"] = staticViews["stableToken"]
	}
	read := func(method string) (*big.Int, error) {
		values := views[method]
		if len(values) == 0 {
			return nil, fmt.Errorf("missing %s response", method)
		}
		return valueAsBigInt(values[0]), nil
	}
	nodeValues := views["nodes"]
	if len(nodeValues) < 4 {
		return nil, errors.New("cannot read node position")
	}
	mustRead := func(method string) *big.Int {
		value, _ := read(method)
		return value
	}
	totalLocked := valueAsBigInt(nodeValues[0])
	claimed := valueAsBigInt(nodeValues[1])
	lockStart := valueAsBigInt(nodeValues[2])
	presaleNode, _ := nodeValues[3].(bool)
	lockStart = effectiveNodeLockStart(lockStart, presaleNode, mustRead("presaleLockStart"))
	unreleased := new(big.Int).Sub(new(big.Int).Set(totalLocked), claimed)
	if unreleased.Sign() < 0 {
		unreleased.SetInt64(0)
	}
	claimableUnlocked := mustRead("claimableUnlocked")
	nodeUnit := mustRead("nodeTokenUnit")
	nodeSoldBy := mustRead("nodeSoldBy")
	claimableFee := mustRead("claimableFees")
	claimableTax := mustRead("claimableTaxes")
	pledgeValues := views["pledgePosition"]
	if len(pledgeValues) != 3 {
		return nil, errors.New("cannot read pledge position")
	}
	pledgedAmount := valueAsBigInt(pledgeValues[0])
	pledgeDebt := valueAsBigInt(pledgeValues[1])
	pledgeCostBasis := valueAsBigInt(pledgeValues[2])
	altTokenDecimals := uint8(18)
	if values := views["altToken"]; len(values) > 0 {
		altTokenDecimals = r.readTokenDecimals(ctx, valueAsAddress(values[0]), new(big.Int).SetUint64(blockNumber))
	}
	stableTokenDecimals := uint8(18)
	if values := views["stableToken"]; len(values) > 0 {
		stableTokenDecimals = r.readTokenDecimals(ctx, valueAsAddress(values[0]), new(big.Int).SetUint64(blockNumber))
	}
	// `claimed` only tracks tokens already transferred to the wallet. Include
	// claimableUnlocked so the progress reflects vesting before the user claims.
	progress := nodeReleaseProgressPercent(totalLocked, claimed, claimableUnlocked)
	return &models.UserPosition{
		Address: userAddress, TokenBalance: formatWeiDecimal(mustRead("balanceOf"), 18, 18), ZeroCostBalance: formatWeiDecimal(mustRead("zeroCostBalance"), 18, 18),
		CostBasisStable: formatWeiDecimal(mustRead("costBasis"), int(stableTokenDecimals), int(stableTokenDecimals)), NodeTokenAmount: formatWeiDecimal(unreleased, 18, 18),
		NodeLockedTotal: formatWeiDecimal(totalLocked, 18, 18), UnreleasedNodeToken: formatWeiDecimal(unreleased, 18, 18),
		NodeReleaseProgressPct: progress, NodeStartedAt: formatUnixTimestampOrEmpty(lockStart),
		VotingPower: normalizeVotingPowerWithUnit(unreleased, nodeUnit), IsFullNode: nodeUnit.Sign() > 0 && unreleased.Cmp(nodeUnit) >= 0,
		NodeCount: nodeSoldBy.Int64(), PledgedAmount: formatWeiDecimal(pledgedAmount, 18, 18),
		PledgeDebtStable: formatWeiDecimal(pledgeDebt, int(stableTokenDecimals), int(stableTokenDecimals)), PledgeCostBasisStable: formatWeiDecimal(pledgeCostBasis, int(stableTokenDecimals), int(stableTokenDecimals)), ClaimableFeeStable: formatWeiDecimal(claimableFee, int(stableTokenDecimals), int(stableTokenDecimals)),
		ClaimableTaxStable: formatWeiDecimal(claimableTax, int(stableTokenDecimals), int(stableTokenDecimals)), ClaimableUnlockedToken: formatWeiDecimal(claimableUnlocked, 18, 18),
		ClaimableAltToken:    formatWeiDecimal(mustRead("claimableAltToken"), int(altTokenDecimals), int(altTokenDecimals)),
		AltTokenLocked:       formatWeiDecimal(mustRead("altTokenLocked"), int(altTokenDecimals), int(altTokenDecimals)),
		AltTokenClaimed:      formatWeiDecimal(mustRead("altTokenClaimed"), int(altTokenDecimals), int(altTokenDecimals)),
		NodeCostBasisTotal:   formatWeiDecimal(mustRead("nodeCostBasisTotal"), int(stableTokenDecimals), int(stableTokenDecimals)),
		NodeCostBasisClaimed: formatWeiDecimal(mustRead("nodeCostBasisClaimed"), int(stableTokenDecimals), int(stableTokenDecimals)),
		Points:               "0",
	}, nil
}

func nodeReleaseProgressPercent(totalLocked, claimed, claimableUnlocked *big.Int) string {
	if totalLocked == nil || totalLocked.Sign() <= 0 {
		return "0.000000"
	}
	vested := new(big.Int)
	if claimed != nil {
		vested.Set(claimed)
	}
	if claimableUnlocked != nil {
		vested.Add(vested, claimableUnlocked)
	}
	// A defensive cap keeps a malformed upstream response from exposing >100%.
	if vested.Cmp(totalLocked) > 0 {
		vested.Set(totalLocked)
	}
	return formatPercentRatio(vested, totalLocked, 6)
}

func effectiveNodeLockStart(nodeLockStart *big.Int, presaleNode bool, presaleLockStart *big.Int) *big.Int {
	if presaleNode && presaleLockStart != nil && presaleLockStart.Sign() > 0 {
		return new(big.Int).Set(presaleLockStart)
	}
	if nodeLockStart == nil {
		return big.NewInt(0)
	}
	return new(big.Int).Set(nodeLockStart)
}

func formatUnixTimestampOrEmpty(timestamp *big.Int) string {
	if timestamp == nil || timestamp.Sign() <= 0 || !timestamp.IsInt64() {
		return ""
	}
	return timeutil.FormatBeijing(time.Unix(timestamp.Int64(), 0), time.RFC3339)
}

func (r *RPCProjectChainReader) GetUserClaimables(projectAddress string, userAddress string, blockNumber uint64) (string, string, string, string, string, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	if !common.IsHexAddress(projectAddress) || !common.IsHexAddress(userAddress) {
		return "", "", "", "", "", errors.New("invalid address")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if blockNumber == 0 {
		return "", "", "", "", "", errors.New("claimable snapshot block is required")
	}
	positionKey := fmt.Sprintf("%d:%s:%s:%d", r.chainID, projectAddress, userAddress, blockNumber)
	if cached, ok := userPositionCache.get(positionKey); ok && cached != nil {
		return cached.ClaimableFeeStable, cached.ClaimableTaxStable, cached.ClaimableUnlockedToken,
			cached.ClaimableAltToken, cached.PledgeCostBasisStable, nil
	}
	user := common.HexToAddress(userAddress)
	methodsWithUser := []string{
		"claimableUnlocked", "claimableFees", "claimableTaxes", "claimableAltToken", "pledgePosition",
	}
	calls := make([]projectViewCall, 0, len(methodsWithUser)+2)
	for _, method := range methodsWithUser {
		calls = append(calls, projectViewCall{method: method, args: []interface{}{user}})
	}
	staticViews, staticCached := projectStaticViewsCache.get(fmt.Sprintf("%d:%s", r.chainID, projectAddress))
	if !staticCached || len(staticViews["altToken"]) == 0 {
		calls = append(calls, projectViewCall{method: "altToken"})
	}
	if !staticCached || len(staticViews["stableToken"]) == 0 {
		calls = append(calls, projectViewCall{method: "stableToken"})
	}
	views, err := r.batchProjectCalls(ctx, projectAddress, blockNumber, calls)
	if err != nil {
		return "", "", "", "", "", err
	}
	if staticCached {
		views["altToken"] = staticViews["altToken"]
		views["stableToken"] = staticViews["stableToken"]
	}
	requiredBig := func(method string) (*big.Int, error) {
		values := views[method]
		if len(values) == 0 {
			return nil, fmt.Errorf("missing %s response", method)
		}
		return valueAsBigInt(values[0]), nil
	}
	claimableUnlocked, err := requiredBig("claimableUnlocked")
	if err != nil {
		return "", "", "", "", "", err
	}
	claimableFees, err := requiredBig("claimableFees")
	if err != nil {
		return "", "", "", "", "", err
	}
	claimableTaxes, err := requiredBig("claimableTaxes")
	if err != nil {
		return "", "", "", "", "", err
	}
	claimableAltToken, err := requiredBig("claimableAltToken")
	if err != nil {
		return "", "", "", "", "", err
	}
	pledgeValues := views["pledgePosition"]
	if len(pledgeValues) != 3 {
		return "", "", "", "", "", errors.New("missing pledgePosition response")
	}
	pledgeCostBasis := valueAsBigInt(pledgeValues[2])
	altTokenDecimals := uint8(18)
	if values := views["altToken"]; len(values) > 0 {
		altTokenDecimals = r.readTokenDecimals(ctx, valueAsAddress(values[0]), new(big.Int).SetUint64(blockNumber))
	}
	stableTokenDecimals := uint8(18)
	if values := views["stableToken"]; len(values) > 0 {
		stableTokenDecimals = r.readTokenDecimals(ctx, valueAsAddress(values[0]), new(big.Int).SetUint64(blockNumber))
	}
	return formatWeiDecimal(claimableFees, int(stableTokenDecimals), int(stableTokenDecimals)),
		formatWeiDecimal(claimableTaxes, int(stableTokenDecimals), int(stableTokenDecimals)),
		formatWeiDecimal(claimableUnlocked, 18, 18),
		formatWeiDecimal(claimableAltToken, int(altTokenDecimals), int(altTokenDecimals)),
		formatWeiDecimal(pledgeCostBasis, int(stableTokenDecimals), int(stableTokenDecimals)),
		nil
}

func (r *RPCProjectChainReader) readTokenDecimals(ctx context.Context, token common.Address, blockNumber *big.Int) uint8 {
	if token == (common.Address{}) {
		return 18
	}
	cacheKey := fmt.Sprintf("%d:%s", r.chainID, strings.ToLower(token.Hex()))
	if decimals, ok := tokenDecimalsCache.get(cacheKey); ok {
		return decimals
	}
	parsed, err := abi.JSON(strings.NewReader(erc20DecimalsABI))
	if err != nil {
		return 18
	}
	data, err := parsed.Pack("decimals")
	if err != nil {
		return 18
	}
	out, err := r.client.CallContract(ctx, ethereum.CallMsg{To: &token, Data: data}, blockNumber)
	if err != nil {
		return 18
	}
	values, err := parsed.Unpack("decimals", out)
	if err != nil || len(values) != 1 {
		return 18
	}
	decimals, ok := values[0].(uint8)
	if !ok || decimals > 36 {
		return 18
	}
	tokenDecimalsCache.set(cacheKey, decimals, 24*time.Hour)
	return decimals
}

func (r *RPCProjectChainReader) GetNodeTokenUnit(projectAddress string) (string, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if !common.IsHexAddress(projectAddress) {
		return "", errors.New("invalid project address")
	}
	staticKey := fmt.Sprintf("%d:%s", r.chainID, projectAddress)
	if views, ok := projectStaticViewsCache.get(staticKey); ok {
		if values := views["nodeTokenUnit"]; len(values) > 0 {
			return formatWeiDecimal(valueAsBigInt(values[0]), 18, 18), nil
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	nodeUnit, err := r.callBigInt(ctx, projectAddress, "nodeTokenUnit")
	if err != nil {
		return "", err
	}
	return formatWeiDecimal(nodeUnit, 18, 18), nil
}

func (r *RPCProjectChainReader) callView(ctx context.Context, projectAddress string, method string, args ...interface{}) ([]interface{}, error) {
	data, err := r.abi.Pack(method, args...)
	if err != nil {
		return nil, err
	}
	output, err := r.client.CallContract(ctx, ethereum.CallMsg{To: ptrAddress(common.HexToAddress(projectAddress)), Data: data}, nil)
	if err != nil {
		return nil, err
	}
	return r.abi.Unpack(method, output)
}

func (r *RPCProjectChainReader) callBigInt(ctx context.Context, projectAddress string, method string, args ...interface{}) (*big.Int, error) {
	values, err := r.callView(ctx, projectAddress, method, args...)
	if err != nil || len(values) == 0 {
		if err == nil {
			err = errors.New("empty view response")
		}
		return nil, err
	}
	value, ok := values[0].(*big.Int)
	if !ok {
		return nil, errors.New("unexpected bigint response")
	}
	return value, nil
}

func ptrAddress(address common.Address) *common.Address { return &address }
func valueAsBigInt(value interface{}) *big.Int {
	if typed, ok := value.(*big.Int); ok && typed != nil {
		return new(big.Int).Set(typed)
	}
	switch typed := value.(type) {
	case big.Int:
		return new(big.Int).Set(&typed)
	case uint8:
		return new(big.Int).SetUint64(uint64(typed))
	case uint16:
		return new(big.Int).SetUint64(uint64(typed))
	case uint32:
		return new(big.Int).SetUint64(uint64(typed))
	case uint64:
		return new(big.Int).SetUint64(typed)
	case int8:
		return big.NewInt(int64(typed))
	case int16:
		return big.NewInt(int64(typed))
	case int32:
		return big.NewInt(int64(typed))
	case int64:
		return big.NewInt(typed)
	case int:
		return big.NewInt(int64(typed))
	case uint:
		return new(big.Int).SetUint64(uint64(typed))
	}
	return big.NewInt(0)
}
func valueAsAddress(value interface{}) common.Address {
	if typed, ok := value.(common.Address); ok {
		return typed
	}
	return common.Address{}
}
func projectStateName(state uint8) string {
	switch state {
	case 0:
		return "node_sale"
	case 1:
		return "launch_failed"
	case 2:
		return "trading"
	case 3:
		return "graduating"
	case 4:
		return "graduated"
	default:
		return "unknown"
	}
}
func formatWeiDecimal(value *big.Int, decimals int, places int) string {
	if value == nil {
		return "0"
	}
	return new(big.Rat).SetFrac(value, new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(decimals)), nil)).FloatString(places)
}
func formatRatePPM(value *big.Int) string {
	if value == nil {
		return "0.000000"
	}
	return new(big.Rat).SetFrac(value, big.NewInt(1000000)).FloatString(6)
}
func formatPercentRatio(numerator *big.Int, denominator *big.Int, places int) string {
	if numerator == nil || denominator == nil || denominator.Sign() <= 0 {
		return "0.000000"
	}
	rat := new(big.Rat).SetFrac(numerator, denominator)
	rat.Mul(rat, big.NewRat(100, 1))
	return rat.FloatString(places)
}

func normalizeVotingPowerWithUnit(raw *big.Int, nodeUnit *big.Int) string {
	if raw == nil || raw.Sign() <= 0 {
		return "0"
	}
	if nodeUnit == nil || nodeUnit.Sign() <= 0 {
		return formatWeiDecimal(raw, 18, 18)
	}
	res := new(big.Rat).SetFrac(raw, nodeUnit)
	out := res.FloatString(4)
	if strings.Contains(out, ".") {
		out = strings.TrimRight(strings.TrimRight(out, "0"), ".")
	}
	if out == "" {
		return "0"
	}
	return out
}
