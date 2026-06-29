package chain

import (
	"context"
	"errors"
	"math/big"
	"strconv"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/ethclient"
	"github.com/ethereum/go-ethereum/rpc"

	"seedx-launchpad/backend/chainabi"
	"seedx-launchpad/backend/models"
)

type ProjectChainReader interface {
	GetProjectState(projectAddress string) (*models.OnChainProjectState, error)
	GetUserPosition(projectAddress string, userAddress string) (*models.UserPosition, error)
	GetNodeTokenUnit(projectAddress string) (string, error)
}

type RPCProjectChainReader struct {
	client  *ethclient.Client
	chainID int64
	abi     abi.ABI
}

func NewRPCProjectChainReader(rpcURL string, chainID int64) (*RPCProjectChainReader, error) {
	rpcURL = strings.TrimSpace(rpcURL)
	if rpcURL == "" {
		return nil, errors.New("chain rpc url is required")
	}
	parsedABI, err := chainabi.Project()
	if err != nil {
		return nil, err
	}
	client, err := GetSharedClient(rpcURL)
	if err != nil {
		return nil, err
	}
	return &RPCProjectChainReader{client: client, chainID: chainID, abi: parsedABI}, nil
}

func (r *RPCProjectChainReader) batchProjectViews(ctx context.Context, projectAddress string, blockNumber uint64, methods []string) (map[string][]interface{}, error) {
	results := make([]hexutil.Bytes, len(methods))
	batch := make([]rpc.BatchElem, len(methods))
	for i, method := range methods {
		data, err := r.abi.Pack(method)
		if err != nil {
			return nil, err
		}
		batch[i] = rpc.BatchElem{Method: "eth_call", Args: []interface{}{map[string]interface{}{
			"to": common.HexToAddress(projectAddress), "data": hexutil.Bytes(data),
		}, hexutil.EncodeUint64(blockNumber)}, Result: &results[i]}
	}
	if err := r.client.Client().BatchCallContext(ctx, batch); err != nil {
		return nil, err
	}
	values := make(map[string][]interface{}, len(methods))
	for i, method := range methods {
		if batch[i].Error != nil || len(results[i]) == 0 {
			continue
		}
		decoded, err := r.abi.Unpack(method, results[i])
		if err == nil {
			values[method] = decoded
		}
	}
	return values, nil
}

func (r *RPCProjectChainReader) GetProjectState(projectAddress string) (*models.OnChainProjectState, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if !common.IsHexAddress(projectAddress) {
		return nil, errors.New("invalid project address")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	blockNumber, err := r.client.BlockNumber(ctx)
	if err != nil {
		return nil, err
	}
	methods := []string{
		"projectState", "currentPrice", "floorPrice", "totalSupply", "supplyUserTotal", "supplyNode",
		"supplyPledged", "floorPool", "reserveCash", "buyFeeRate", "sellFeeRate", "profitTaxRate",
		"tradingStartedAt", "volume30d", "graduationAnnounceTime", "graduatedPoolId", "graduationAdapter",
		"graduationHookOrLock", "governanceVotingPeriod", "governanceTimelock", "graduationMinTradingDuration", "graduationNotice",
		"graduationVolumeWindow", "feeFloorBps", "feeNodeBps", "feeIssuerBps", "feePlatformBps",
		"nextProposalId", "nodeSold", "nodeCount", "nodePrice", "nodeTokenUnit", "maxNodePurchaseBps",
	}
	views, err := r.batchProjectViews(ctx, projectAddress, blockNumber, methods)
	if err != nil {
		return nil, err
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
	graduatedAt := uint64(0)
	if state == 4 {
		graduatedAt = bigValue("graduationAnnounceTime").Uint64()
	}
	feeFloorBps := bigValue("feeFloorBps").Uint64()
	feeNodeBps := bigValue("feeNodeBps").Uint64()
	feeIssuerBps := bigValue("feeIssuerBps").Uint64()
	feePlatformBps := bigValue("feePlatformBps").Uint64()
	lpNodeBps, lpCreatorBps, lpPlatformBps := deriveLPFeeSplitFromFeeBps(feeNodeBps, feeIssuerBps, feePlatformBps)
	return &models.OnChainProjectState{
		ProjectAddress: projectAddress, ChainID: r.chainID, BlockNumber: blockNumber,
		ProjectState: projectStateName(state), CurrentPrice: formatWeiDecimal(currentPrice, 18, 8),
		FloorPrice: formatWeiDecimal(floorPrice, 18, 8), SupplyTotal: formatWeiDecimal(totalSupply, 18, 18),
		SupplyUserTotal: formatWeiDecimal(bigValue("supplyUserTotal"), 18, 18),
		SupplyNode:      formatWeiDecimal(bigValue("supplyNode"), 18, 18),
		SupplyPledged:   formatWeiDecimal(bigValue("supplyPledged"), 18, 18),
		CurveSupply:     formatWeiDecimal(totalSupply, 18, 18), FloorPool: formatWeiDecimal(floorPool, 18, 6),
		MarketPool: formatWeiDecimal(marketPool, 18, 6), ReserveCash: formatWeiDecimal(reserveCash, 18, 6),
		RatchetThreshold: "20.000000", BuyFeeRate: formatRatePPM(bigValue("buyFeeRate")),
		SellFeeRate: formatRatePPM(bigValue("sellFeeRate")), ProfitTaxRate: formatRatePPM(bigValue("profitTaxRate")),
		NodeSold: nodeSold.Uint64(), NodeCount: nodeCount.Uint64(), NodePriceStable: formatWeiDecimal(bigValue("nodePrice"), 18, 18),
		NodeProgressPct:  formatPercentRatio(nodeSold, nodeCount, 6),
		TradingStartedAt: bigValue("tradingStartedAt").Uint64(), Volume30d: formatWeiDecimal(bigValue("volume30d"), 18, 6), MaxNodePurchaseBps: bigValue("maxNodePurchaseBps").Uint64(),
		GraduationAnnounceTime: bigValue("graduationAnnounceTime").Uint64(), GraduatedAt: graduatedAt,
		GraduatedPoolID:           "0x" + common.Bytes2Hex(poolID[:]),
		GraduationAdapter:         strings.ToLower(addressValue("graduationAdapter").Hex()),
		GraduationHookOrLock:      strings.ToLower(addressValue("graduationHookOrLock").Hex()),
		VotingPeriodDuration:      bigValue("governanceVotingPeriod").Uint64(),
		TimelockDelayDuration:     bigValue("governanceTimelock").Uint64(),
		GraduationTradingDuration: bigValue("graduationMinTradingDuration").Uint64(),
		GraduationAnnounceDelay:   bigValue("graduationNotice").Uint64(), GraduationVolumeWindow: bigValue("graduationVolumeWindow").Uint64(),
		FeeFloorBps: strconv.FormatUint(feeFloorBps, 10), FeeNodeBps: strconv.FormatUint(feeNodeBps, 10),
		FeeIssuerBps: strconv.FormatUint(feeIssuerBps, 10), FeePlatformBps: strconv.FormatUint(feePlatformBps, 10),
		LPFeeNodeBps: strconv.FormatUint(lpNodeBps, 10), LPFeeCreatorBps: strconv.FormatUint(lpCreatorBps, 10),
		LPFeePlatformBps: strconv.FormatUint(lpPlatformBps, 10), NextProposalID: bigValue("nextProposalId").Uint64(),
		TotalVotingPower: normalizeVotingPowerWithUnit(bigValue("supplyNode"), nodeTokenUnit), LastSyncedAt: time.Now().Format(time.RFC3339),
		DataSource: "bsc-rpc",
	}, nil
}

func deriveLPFeeSplitFromFeeBps(feeNodeBps, feeIssuerBps, feePlatformBps uint64) (uint64, uint64, uint64) {
	nonFloor := feeNodeBps + feeIssuerBps + feePlatformBps
	if nonFloor == 0 {
		return 5000, 2500, 2500
	}
	lpNode := feeNodeBps * 10000 / nonFloor
	lpCreator := feeIssuerBps * 10000 / nonFloor
	lpPlatform := uint64(10000)
	if lpPlatform >= lpNode+lpCreator {
		lpPlatform -= lpNode + lpCreator
	} else {
		lpPlatform = 0
	}
	return lpNode, lpCreator, lpPlatform
}

func (r *RPCProjectChainReader) GetUserPosition(projectAddress string, userAddress string) (*models.UserPosition, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	userAddress = strings.ToLower(strings.TrimSpace(userAddress))
	if !common.IsHexAddress(projectAddress) || !common.IsHexAddress(userAddress) {
		return nil, errors.New("invalid address")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	user := common.HexToAddress(userAddress)
	read := func(method string) *big.Int {
		value, err := r.callBigInt(ctx, projectAddress, method, user)
		if err != nil {
			return big.NewInt(0)
		}
		return value
	}
	tokenBalance, err := r.callBigInt(ctx, projectAddress, "balanceOf", user)
	if err != nil {
		return nil, err
	}
	nodeValues, err := r.callView(ctx, projectAddress, "nodes", user)
	if err != nil || len(nodeValues) < 4 {
		return nil, errors.New("cannot read node position")
	}
	totalLocked := valueAsBigInt(nodeValues[0])
	claimed := valueAsBigInt(nodeValues[1])
	lockStart := valueAsBigInt(nodeValues[2])
	unreleased := new(big.Int).Sub(new(big.Int).Set(totalLocked), claimed)
	if unreleased.Sign() < 0 {
		unreleased.SetInt64(0)
	}
	claimableUnlocked := read("claimableUnlocked")
	nodeUnit, _ := r.callBigInt(ctx, projectAddress, "nodeTokenUnit")
	nodeSoldBy := read("nodeSoldBy")
	claimableFee := new(big.Int).Add(read("claimableFees"), read("claimableNodeFees"))
	claimableTax := new(big.Int).Add(read("claimableTaxes"), read("claimableNodeTaxes"))
	progress := "0.000000"
	if totalLocked.Sign() > 0 {
		progress = formatPercentRatio(claimed, totalLocked, 6)
	}
	return &models.UserPosition{
		Address: userAddress, TokenBalance: formatWeiDecimal(tokenBalance, 18, 18),
		CostBasisStable: formatWeiDecimal(read("costBasis"), 18, 6), NodeTokenAmount: formatWeiDecimal(unreleased, 18, 18),
		NodeLockedTotal: formatWeiDecimal(totalLocked, 18, 18), UnreleasedNodeToken: formatWeiDecimal(unreleased, 18, 18),
		NodeReleaseProgressPct: progress, NodeStartedAt: time.Unix(lockStart.Int64(), 0).UTC().Format(time.RFC3339),
		VotingPower: normalizeVotingPowerWithUnit(unreleased, nodeUnit), IsFullNode: nodeUnit.Sign() > 0 && unreleased.Cmp(nodeUnit) >= 0,
		NodeCount: nodeSoldBy.Int64(), PledgedAmount: formatWeiDecimal(read("pledgedAmount"), 18, 18),
		PledgeDebtStable: formatWeiDecimal(read("pledgeDebt"), 18, 6), ClaimableFeeStable: formatWeiDecimal(claimableFee, 18, 6),
		ClaimableTaxStable: formatWeiDecimal(claimableTax, 18, 6), ClaimableUnlockedToken: formatWeiDecimal(claimableUnlocked, 18, 18),
		ClaimableAltToken: formatWeiDecimal(read("claimableAltToken"), 18, 18),
		AltTokenLocked:    formatWeiDecimal(read("altTokenLocked"), 18, 18), AltTokenClaimed: formatWeiDecimal(read("altTokenClaimed"), 18, 18),
		Points: "0",
	}, nil
}

func (r *RPCProjectChainReader) GetNodeTokenUnit(projectAddress string) (string, error) {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if !common.IsHexAddress(projectAddress) {
		return "", errors.New("invalid project address")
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
