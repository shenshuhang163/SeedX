package services

import (
	"context"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/accounts/abi"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/ethclient"
	"golang.org/x/sync/singleflight"

	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/chainabi"
	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type onChainQuoteContext struct {
	client            *ethclient.Client
	projectABI        abi.ABI
	curveABI          abi.ABI
	project           common.Address
	curve             common.Address
	stableToken       common.Address
	stableDecimals    int
	supply            *big.Int
	floor             *big.Int
	currentPrice      *big.Int
	buyFee            *big.Int
	sellFee           *big.Int
	profitTax         *big.Int
	minSingleBuy      *big.Int
	maxSingleBuy      *big.Int
	maxSingleTradeBps uint16
	reserveCash       *big.Int
	floorPool         *big.Int
	supplyNode        *big.Int
	supplyPledged     *big.Int
	feeFloorBps       *big.Int
	feeNodeBps        *big.Int
	feeIssuerBps      *big.Int
	taxFloorBps       *big.Int
	taxNodeBps        *big.Int
	taxIssuerBps      *big.Int
	projectState      uint8
	snapshotBlock     uint64
}

var quoteProjectSnapshotMethods = []string{
	"totalSupply", "floorPrice", "currentPrice", "buyFeeRate", "sellFeeRate", "profitTaxRate",
	"minSingleBuy", "maxSingleBuy", "reserveCash", "floorPool", "supplyNode", "supplyPledged",
	"feeFloorBps", "feeNodeBps", "feeIssuerBps", "projectState", "curveTable",
	"stableToken", "tradeAndVestingConfig",
}

var (
	quoteContextFlight singleflight.Group
	curvePointsFlight  singleflight.Group
)

func loadOnChainQuoteContext(ctx context.Context, address string) (*onChainQuoteContext, error) {
	if !common.IsHexAddress(address) || !chainEnabled() || strings.TrimSpace(chainRPCURL()) == "" {
		return nil, errors.New("valid projectAddress and chain RPC are required")
	}
	client, err := chain.GetSharedClient(chainRPCURL(), chainID())
	if err != nil {
		return nil, err
	}
	snapshotBlock, err := chain.LatestBlockNumber(ctx, client)
	if err != nil {
		return nil, err
	}
	return loadOnChainQuoteContextAtBlock(ctx, address, client, snapshotBlock)
}

func loadOnChainQuoteContextAtBlock(ctx context.Context, address string, client *ethclient.Client, snapshotBlock uint64) (*onChainQuoteContext, error) {
	projectABI, err := chainabi.Project()
	if err != nil {
		return nil, err
	}
	curveABI, err := chainabi.Curve()
	if err != nil {
		return nil, err
	}
	q := &onChainQuoteContext{client: client, projectABI: projectABI, curveABI: curveABI, project: common.HexToAddress(address), snapshotBlock: snapshotBlock}

	methods := quoteProjectSnapshotMethods
	calls := make([]chain.ContractCall, len(methods))
	for i, method := range methods {
		data, err := projectABI.Pack(method)
		if err != nil {
			return nil, err
		}
		calls[i] = chain.ContractCall{Target: q.project, Data: data}
	}
	results, err := chain.BatchContractCalls(ctx, client, chainID(), new(big.Int).SetUint64(q.snapshotBlock), calls)
	if err != nil {
		return nil, err
	}

	decoded := make(map[string][]interface{})
	for i, method := range methods {
		if results[i].Err != nil {
			return nil, fmt.Errorf("failed to batch call %s: %w", method, results[i].Err)
		}
		if len(results[i].Data) == 0 {
			return nil, fmt.Errorf("empty response for batch call %s", method)
		}
		unpackVal, err := projectABI.Unpack(method, results[i].Data)
		if err != nil {
			return nil, fmt.Errorf("failed to unpack %s: %w", method, err)
		}
		decoded[method] = unpackVal
	}

	var ok bool
	if q.supply, ok = quoteBigInt(decoded["totalSupply"][0]); !ok {
		return nil, errors.New("invalid totalSupply response")
	}
	if q.floor, ok = quoteBigInt(decoded["floorPrice"][0]); !ok {
		return nil, errors.New("invalid floorPrice response")
	}
	if q.currentPrice, ok = quoteBigInt(decoded["currentPrice"][0]); !ok {
		return nil, errors.New("invalid currentPrice response")
	}
	if q.buyFee, ok = quoteBigInt(decoded["buyFeeRate"][0]); !ok {
		return nil, errors.New("invalid buyFeeRate response")
	}
	if q.sellFee, ok = quoteBigInt(decoded["sellFeeRate"][0]); !ok {
		return nil, errors.New("invalid sellFeeRate response")
	}
	if q.profitTax, ok = quoteBigInt(decoded["profitTaxRate"][0]); !ok {
		return nil, errors.New("invalid profitTaxRate response")
	}
	if q.minSingleBuy, ok = quoteBigInt(decoded["minSingleBuy"][0]); !ok {
		return nil, errors.New("invalid minSingleBuy response")
	}
	if q.maxSingleBuy, ok = quoteBigInt(decoded["maxSingleBuy"][0]); !ok {
		return nil, errors.New("invalid maxSingleBuy response")
	}
	if q.reserveCash, ok = quoteBigInt(decoded["reserveCash"][0]); !ok {
		return nil, errors.New("invalid reserveCash response")
	}
	if q.floorPool, ok = quoteBigInt(decoded["floorPool"][0]); !ok {
		return nil, errors.New("invalid floorPool response")
	}
	if q.supplyNode, ok = quoteBigInt(decoded["supplyNode"][0]); !ok {
		return nil, errors.New("invalid supplyNode response")
	}
	if q.supplyPledged, ok = quoteBigInt(decoded["supplyPledged"][0]); !ok {
		return nil, errors.New("invalid supplyPledged response")
	}
	if q.feeFloorBps, ok = quoteBigInt(decoded["feeFloorBps"][0]); !ok {
		return nil, errors.New("invalid feeFloorBps response")
	}
	if q.feeNodeBps, ok = quoteBigInt(decoded["feeNodeBps"][0]); !ok {
		return nil, errors.New("invalid feeNodeBps response")
	}
	if q.feeIssuerBps, ok = quoteBigInt(decoded["feeIssuerBps"][0]); !ok {
		return nil, errors.New("invalid feeIssuerBps response")
	}
	feeStateRepo := repositories.NewProjectRepository(app.Store())
	if !feeStateRepo.IsAvailable() {
		return nil, errors.New("project tax split requires mysql indexing")
	}
	feeState, err := feeStateRepo.GetProjectFeeState(address)
	if err != nil {
		return nil, fmt.Errorf("read indexed project tax split: %w", err)
	}
	taxTotal := uint64(feeState.TaxFloorBps) + uint64(feeState.TaxNodeBps) + uint64(feeState.TaxIssuerBps) + uint64(feeState.TaxPlatformBps)
	if taxTotal != 10_000 {
		return nil, fmt.Errorf("indexed project tax split totals %d bps, expected 10000", taxTotal)
	}
	q.taxFloorBps = new(big.Int).SetUint64(uint64(feeState.TaxFloorBps))
	q.taxNodeBps = new(big.Int).SetUint64(uint64(feeState.TaxNodeBps))
	q.taxIssuerBps = new(big.Int).SetUint64(uint64(feeState.TaxIssuerBps))
	state, ok := quoteBigInt(decoded["projectState"][0])
	if !ok {
		return nil, errors.New("invalid projectState response")
	}
	q.projectState = uint8(state.Uint64())
	tradeConfig := decoded["tradeAndVestingConfig"]
	if len(tradeConfig) != 3 {
		return nil, errors.New("invalid tradeAndVestingConfig response")
	}
	maxSingleTradeBps, ok := tradeConfig[0].(uint16)
	if !ok || maxSingleTradeBps == 0 || maxSingleTradeBps > 10_000 {
		return nil, errors.New("invalid maxSingleTradeBps response")
	}
	q.maxSingleTradeBps = maxSingleTradeBps
	q.curve, _ = decoded["curveTable"][0].(common.Address)
	if q.curve == (common.Address{}) {
		return nil, errors.New("project curveTable is not configured")
	}
	q.stableToken, _ = decoded["stableToken"][0].(common.Address)
	if q.stableToken == (common.Address{}) {
		return nil, errors.New("project stableToken is not configured")
	}
	stableMetadata, err := readERC20Metadata(q.stableToken.Hex())
	if err != nil {
		return nil, fmt.Errorf("read project stable token metadata: %w", err)
	}
	q.stableDecimals = int(stableMetadata.Decimals)
	return q, nil
}

func (q *onChainQuoteContext) projectCall(ctx context.Context, method string, args ...interface{}) ([]interface{}, error) {
	return q.call(ctx, q.projectABI, q.project, method, args...)
}
func (q *onChainQuoteContext) curveCall(ctx context.Context, method string, args ...interface{}) (*big.Int, error) {
	values, err := q.call(ctx, q.curveABI, q.curve, method, args...)
	if err != nil || len(values) == 0 {
		if err == nil {
			err = errors.New("empty curve response")
		}
		return nil, err
	}
	value, ok := values[0].(*big.Int)
	if !ok {
		return nil, errors.New("invalid curve response")
	}
	return value, nil
}
func (q *onChainQuoteContext) projectBig(ctx context.Context, method string, args ...interface{}) (*big.Int, error) {
	values, err := q.projectCall(ctx, method, args...)
	if err != nil || len(values) == 0 {
		if err == nil {
			err = errors.New("empty project response")
		}
		return nil, err
	}
	value, ok := quoteBigInt(values[0])
	if !ok {
		return nil, fmt.Errorf("invalid %s response type %T", method, values[0])
	}
	return value, nil
}

func quoteBigInt(value interface{}) (*big.Int, bool) {
	switch typed := value.(type) {
	case *big.Int:
		return new(big.Int).Set(typed), true
	case uint8:
		return new(big.Int).SetUint64(uint64(typed)), true
	case uint16:
		return new(big.Int).SetUint64(uint64(typed)), true
	case uint32:
		return new(big.Int).SetUint64(uint64(typed)), true
	case uint64:
		return new(big.Int).SetUint64(typed), true
	case uint:
		return new(big.Int).SetUint64(uint64(typed)), true
	default:
		return nil, false
	}
}

func (q *onChainQuoteContext) singleTradeLimit() (*big.Int, bool) {
	if q.maxSingleTradeBps >= 10_000 {
		return nil, false
	}
	limit := new(big.Int).Mul(new(big.Int).Set(q.supply), new(big.Int).SetUint64(uint64(q.maxSingleTradeBps)))
	limit.Div(limit, big.NewInt(10_000))
	return limit, true
}
func (q *onChainQuoteContext) call(ctx context.Context, contractABI abi.ABI, target common.Address, method string, args ...interface{}) ([]interface{}, error) {
	data, err := contractABI.Pack(method, args...)
	if err != nil {
		return nil, err
	}
	out, err := q.client.CallContract(ctx, ethereum.CallMsg{To: &target, Data: data}, new(big.Int).SetUint64(q.snapshotBlock))
	if err != nil {
		return nil, err
	}
	return contractABI.Unpack(method, out)
}

type quoteBatchCall struct {
	method string
	args   []interface{}
}

func (q *onChainQuoteContext) batchCall(ctx context.Context, contractABI abi.ABI, target common.Address, calls []quoteBatchCall) ([][]interface{}, error) {
	contractCalls := make([]chain.ContractCall, len(calls))
	for index, call := range calls {
		data, err := contractABI.Pack(call.method, call.args...)
		if err != nil {
			return nil, err
		}
		contractCalls[index] = chain.ContractCall{Target: target, Data: data}
	}
	results, err := chain.BatchContractCalls(ctx, q.client, chainID(), new(big.Int).SetUint64(q.snapshotBlock), contractCalls)
	if err != nil {
		return nil, err
	}
	decoded := make([][]interface{}, len(calls))
	for index, call := range calls {
		if results[index].Err != nil {
			return nil, fmt.Errorf("%s eth_call failed: %w", call.method, results[index].Err)
		}
		if len(results[index].Data) == 0 {
			return nil, fmt.Errorf("%s eth_call returned an empty result", call.method)
		}
		values, err := contractABI.Unpack(call.method, results[index].Data)
		if err != nil {
			return nil, fmt.Errorf("decode %s response: %w", call.method, err)
		}
		decoded[index] = values
	}
	return decoded, nil
}
func quoteContext(address string) (*onChainQuoteContext, context.Context, context.CancelFunc, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	q, err := cachedOnChainQuoteContext(ctx, address)
	if err != nil {
		cancel()
		return nil, nil, nil, err
	}
	return q, ctx, cancel, nil
}

func cachedOnChainQuoteContext(ctx context.Context, address string) (*onChainQuoteContext, error) {
	address = strings.ToLower(strings.TrimSpace(address))
	if !common.IsHexAddress(address) || !chainEnabled() || strings.TrimSpace(chainRPCURL()) == "" {
		return nil, errors.New("valid projectAddress and chain RPC are required")
	}
	client, err := chain.GetSharedClient(chainRPCURL(), chainID())
	if err != nil {
		return nil, err
	}
	blockNumber, err := chain.LatestBlockNumber(ctx, client)
	if err != nil {
		return nil, err
	}
	cacheKey := fmt.Sprintf("quote-context:%d:%s:%d", chainID(), address, blockNumber)
	if cached, ok := GlobalCache.Get(cacheKey); ok {
		if value, ok := cached.(*onChainQuoteContext); ok && value != nil {
			return value, nil
		}
	}
	value, err, _ := quoteContextFlight.Do(cacheKey, func() (interface{}, error) {
		if cached, ok := GlobalCache.Get(cacheKey); ok {
			if value, ok := cached.(*onChainQuoteContext); ok && value != nil {
				return value, nil
			}
		}
		loaded, loadErr := loadOnChainQuoteContextAtBlock(ctx, address, client, blockNumber)
		if loadErr != nil {
			return nil, loadErr
		}
		GlobalCache.Set(cacheKey, loaded, 12*time.Second)
		return loaded, nil
	})
	if err != nil {
		return nil, err
	}
	return value.(*onChainQuoteContext), nil
}
func ceilPPM(amount, rate *big.Int) *big.Int {
	n := new(big.Int).Mul(amount, rate)
	n.Add(n, big.NewInt(999999))
	return n.Div(n, big.NewInt(1000000))
}

func splitQuoteAmount(amount, floorBps, nodeBps, issuerBps *big.Int) (floorPart, nodePart, issuerPart, platformPart *big.Int) {
	floorPart = new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(amount), floorBps), big.NewInt(10000))
	nodePart = new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(amount), nodeBps), big.NewInt(10000))
	issuerPart = new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(amount), issuerBps), big.NewInt(10000))
	platformPart = new(big.Int).Sub(new(big.Int).Sub(new(big.Int).Sub(new(big.Int).Set(amount), floorPart), nodePart), issuerPart)
	return
}

func nodeDistributedQuote(amount, supplyNode *big.Int) *big.Int {
	if amount.Sign() == 0 || supplyNode.Sign() == 0 {
		return new(big.Int)
	}
	increment := new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(amount), quoteWAD), supplyNode)
	return new(big.Int).Div(new(big.Int).Mul(increment, supplyNode), quoteWAD)
}

func (q *onChainQuoteContext) priceAfterRatchet(ctx context.Context, newSupply, newPledged, newFloorPool *big.Int) (*big.Int, error) {
	price, err := q.curveCall(ctx, "effectivePriceAtSupply", newSupply, q.floor)
	if err != nil {
		return nil, err
	}
	redeemable := new(big.Int).Sub(new(big.Int).Set(newSupply), newPledged)
	if redeemable.Sign() <= 0 {
		return price, nil
	}
	candidate := new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(newFloorPool), quoteWAD), redeemable)
	threshold := new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(q.floor), big.NewInt(120)), big.NewInt(100))
	if candidate.Cmp(threshold) >= 0 && price.Cmp(candidate) < 0 {
		return candidate, nil
	}
	return price, nil
}

func (s *QuoteService) previewBuyOnChain(req models.BuyQuoteRequest) (*models.BuyQuoteResponse, error) {
	q, ctx, cancel, err := quoteContext(req.ProjectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	cash, err := parseDecimalToUnits(req.CashIn, q.stableDecimals)
	if err != nil || cash.Sign() <= 0 {
		return nil, errors.New("invalid cashIn")
	}
	return previewBuyWithContext(q, ctx, cash)
}

func (s *QuoteService) previewBuyByTokenOnChain(req models.BuyByTokenQuoteRequest) (*models.BuyByTokenQuoteResponse, error) {
	q, ctx, cancel, err := quoteContext(req.ProjectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	tokenOut, err := parseDecimalToWAD(req.TokenOut)
	if err != nil || tokenOut.Sign() <= 0 {
		return nil, errors.New("invalid tokenOut")
	}
	if q.projectState != 2 {
		return nil, errors.New("buy requires project state trading")
	}
	if maxTokenOut, limited := q.singleTradeLimit(); limited && tokenOut.Cmp(maxTokenOut) > 0 {
		return nil, fmt.Errorf("tokenOut exceeds the %d bps single-trade limit", q.maxSingleTradeBps)
	}
	netCost, err := q.curveCall(ctx, "buyCost", q.supply, tokenOut, q.floor)
	if err != nil {
		return nil, err
	}
	cashIn, ok := minimumBuyCashForNet(netCost, q.buyFee)
	if !ok {
		return nil, errors.New("cannot calculate buy cashIn")
	}
	quote, err := previewBuyWithContext(q, ctx, cashIn)
	if err != nil {
		return nil, err
	}
	return &models.BuyByTokenQuoteResponse{
		RequestedTokenOut: formatWAD(tokenOut, 18), CashIn: formatDecimalUnits(cashIn, q.stableDecimals), TokenOut: quote.TokenOut,
		FeeStable: quote.FeeStable, NetCash: quote.NetCash, CurrentPrice: quote.CurrentPrice, NewPrice: quote.NewPrice,
		AveragePrice: quote.AveragePrice, PriceImpactPct: quote.PriceImpactPct, SnapshotBlock: quote.SnapshotBlock,
	}, nil
}

func previewBuyWithContext(q *onChainQuoteContext, ctx context.Context, cash *big.Int) (*models.BuyQuoteResponse, error) {
	if q.projectState != 2 {
		return nil, errors.New("buy requires project state trading")
	}
	if cash.Cmp(q.minSingleBuy) < 0 || cash.Cmp(q.maxSingleBuy) > 0 {
		return nil, errors.New("cashIn is outside the project single-buy range")
	}
	fee := ceilPPM(cash, q.buyFee)
	net := new(big.Int).Sub(cash, fee)
	maxTokenOut, limited := q.singleTradeLimit()
	curveCalls := []quoteBatchCall{{method: "tokensForCash", args: []interface{}{q.supply, net, q.floor}}}
	if limited {
		if maxTokenOut.Sign() == 0 {
			return nil, fmt.Errorf("buy exceeds the %d bps single-trade limit", q.maxSingleTradeBps)
		}
		curveCalls = append(curveCalls, quoteBatchCall{method: "buyCost", args: []interface{}{q.supply, maxTokenOut, q.floor}})
	}
	curveValues, err := q.batchCall(ctx, q.curveABI, q.curve, curveCalls)
	if err != nil {
		return nil, err
	}
	if len(curveValues) == 0 || len(curveValues[0]) == 0 {
		return nil, errors.New("invalid curve buy response")
	}
	tokenOut, tokenOutOK := quoteBigInt(curveValues[0][0])
	if !tokenOutOK {
		return nil, errors.New("invalid curve buy response")
	}
	if tokenOut.Sign() == 0 {
		return nil, errors.New("buy quote returns zero tokenOut")
	}
	if limited {
		if len(curveValues) != 2 || len(curveValues[1]) == 0 {
			return nil, errors.New("invalid curve buy limit response")
		}
		maxCost, maxCostOK := quoteBigInt(curveValues[1][0])
		if !maxCostOK || net.Cmp(maxCost) > 0 || tokenOut.Cmp(maxTokenOut) > 0 {
			return nil, fmt.Errorf("buy exceeds the %d bps single-trade limit", q.maxSingleTradeBps)
		}
	}
	newSupply := new(big.Int).Add(q.supply, tokenOut)
	floorPart, nodePart, _, _ := splitQuoteAmount(fee, q.feeFloorBps, q.feeNodeBps, q.feeIssuerBps)
	nodeDistributed := nodeDistributedQuote(nodePart, q.supplyNode)
	newFloorPool := new(big.Int).Add(new(big.Int).Set(q.floorPool), new(big.Int).Div(new(big.Int).Mul(tokenOut, q.floor), quoteWAD))
	newFloorPool.Add(newFloorPool, floorPart)
	newFloorPool.Add(newFloorPool, new(big.Int).Sub(nodePart, nodeDistributed))
	newPrice, err := q.priceAfterRatchet(ctx, newSupply, q.supplyPledged, newFloorPool)
	if err != nil {
		return nil, err
	}
	return &models.BuyQuoteResponse{
		TokenOut: formatWAD(tokenOut, 12), FeeStable: formatDecimalUnits(fee, q.stableDecimals), NetCash: formatDecimalUnits(net, q.stableDecimals),
		CurrentPrice: formatDecimalUnits(q.currentPrice, q.stableDecimals), NewPrice: formatDecimalUnits(newPrice, q.stableDecimals),
		AveragePrice: formatDecimalUnits(averagePriceFixed(cash, tokenOut), q.stableDecimals), PriceImpactPct: formatWAD(priceImpactPctFixed(q.currentPrice, newPrice), 6),
		SnapshotBlock: q.snapshotBlock,
	}, nil
}

func (s *QuoteService) previewSellOnChain(req models.SellQuoteRequest) (*models.SellQuoteResponse, error) {
	q, ctx, cancel, err := quoteContext(req.ProjectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	tokenIn, err := parseDecimalToWAD(req.TokenIn)
	if err != nil || tokenIn.Sign() <= 0 {
		return nil, errors.New("invalid tokenIn")
	}
	user, err := loadSellUserSnapshot(q, ctx, req.UserAddress)
	if err != nil {
		return nil, err
	}
	return previewSellWithContext(q, ctx, user, tokenIn)
}

type sellUserSnapshot struct {
	balance   *big.Int
	costBasis *big.Int
}

func loadSellUserSnapshot(q *onChainQuoteContext, ctx context.Context, userAddress string) (sellUserSnapshot, error) {
	if !common.IsHexAddress(userAddress) {
		return sellUserSnapshot{}, errors.New("userAddress must be a valid EVM address")
	}
	user := common.HexToAddress(userAddress)
	userValues, err := q.batchCall(ctx, q.projectABI, q.project, []quoteBatchCall{
		{method: "balanceOf", args: []interface{}{user}},
		{method: "costBasis", args: []interface{}{user}},
	})
	if err != nil || len(userValues) != 2 || len(userValues[0]) == 0 || len(userValues[1]) == 0 {
		return sellUserSnapshot{}, errors.New("cannot read user cost basis")
	}
	balance, balanceOK := quoteBigInt(userValues[0][0])
	cost, costOK := quoteBigInt(userValues[1][0])
	if !balanceOK || !costOK {
		return sellUserSnapshot{}, errors.New("cannot read user cost basis")
	}
	return sellUserSnapshot{balance: balance, costBasis: cost}, nil
}

func (s *QuoteService) previewSellByCashOnChain(req models.SellByCashQuoteRequest) (*models.SellByCashQuoteResponse, error) {
	q, ctx, cancel, err := quoteContext(req.ProjectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	// cashOut is a minimum net receipt. Floor values beyond token precision so
	// a UI slippage calculation remains a valid, conservative on-chain bound.
	targetCashOut, err := parseDecimalToUnitsWithRounding(req.CashOut, q.stableDecimals, true, false)
	if err != nil || targetCashOut.Sign() <= 0 {
		return nil, errors.New("invalid cashOut")
	}
	if q.projectState != 2 {
		return nil, errors.New("sell requires project state trading")
	}
	if targetCashOut.Cmp(q.reserveCash) > 0 {
		return nil, errors.New("cashOut exceeds available project reserve")
	}
	user, err := loadSellUserSnapshot(q, ctx, req.UserAddress)
	if err != nil {
		return nil, err
	}
	maxTokenIn := new(big.Int).Set(user.balance)
	if singleTradeLimit, limited := q.singleTradeLimit(); limited {
		maxTokenIn = minBigQuote(maxTokenIn, singleTradeLimit)
	}
	if maxTokenIn.Sign() <= 0 {
		return nil, errors.New("user has no token balance available within the sell limit")
	}
	points, err := q.loadCurvePoints(ctx)
	if err != nil {
		return nil, err
	}
	tokenIn, ok := minCostSatisfyingQuote(big.NewInt(1), maxTokenIn, func(candidate *big.Int) bool {
		gross, areaErr := curveEffectiveArea(points, new(big.Int).Sub(q.supply, candidate), q.supply, q.floor, false)
		if areaErr != nil {
			return false
		}
		_, _, _, cashOut := sellAmountsForGross(q, user, candidate, gross)
		return cashOut.Cmp(targetCashOut) >= 0
	})
	if !ok {
		return nil, errors.New("target cashOut cannot be reached within wallet balance and the project single-trade limit")
	}
	verifiedGross, err := q.curveCall(ctx, "sellReturn", q.supply, tokenIn, q.floor)
	if err != nil {
		return nil, err
	}
	_, _, _, verifiedCashOut := sellAmountsForGross(q, user, tokenIn, verifiedGross)
	if verifiedCashOut.Cmp(targetCashOut) < 0 {
		return nil, errors.New("sell reverse quote verification failed")
	}
	quote, err := previewSellWithContext(q, ctx, user, tokenIn)
	if err != nil {
		return nil, err
	}
	return &models.SellByCashQuoteResponse{
		RequestedCashOut: formatDecimalUnits(targetCashOut, q.stableDecimals), TokenIn: formatWAD(tokenIn, 18), GrossStable: quote.GrossStable,
		FeeStable: quote.FeeStable, ProfitStable: quote.ProfitStable, ProfitTaxStable: quote.ProfitTaxStable, CashOut: quote.CashOut,
		CurrentPrice: quote.CurrentPrice, NewPrice: quote.NewPrice, AveragePrice: quote.AveragePrice,
		PriceImpactPct: quote.PriceImpactPct, SnapshotBlock: quote.SnapshotBlock,
	}, nil
}

func previewSellWithContext(q *onChainQuoteContext, ctx context.Context, user sellUserSnapshot, tokenIn *big.Int) (*models.SellQuoteResponse, error) {
	if q.projectState != 2 {
		return nil, errors.New("sell requires project state trading")
	}
	if singleTradeLimit, limited := q.singleTradeLimit(); limited && tokenIn.Cmp(singleTradeLimit) > 0 {
		return nil, fmt.Errorf("sell exceeds the %d bps single-trade limit", q.maxSingleTradeBps)
	}
	gross, err := q.curveCall(ctx, "sellReturn", q.supply, tokenIn, q.floor)
	if err != nil {
		return nil, err
	}
	if tokenIn.Cmp(user.balance) > 0 {
		return nil, errors.New("tokenIn exceeds user balance")
	}
	fee, profit, tax, cashOut := sellAmountsForGross(q, user, tokenIn, gross)
	if cashOut.Sign() < 0 {
		return nil, errors.New("sell fees and tax exceed gross return")
	}
	if cashOut.Cmp(q.reserveCash) > 0 {
		return nil, errors.New("sell exceeds available project reserve")
	}
	newSupply := new(big.Int).Sub(q.supply, tokenIn)
	feeFloorPart, feeNodePart, _, _ := splitQuoteAmount(fee, q.feeFloorBps, q.feeNodeBps, q.feeIssuerBps)
	taxFloorPart, taxNodePart, _, _ := splitQuoteAmount(tax, q.taxFloorBps, q.taxNodeBps, q.taxIssuerBps)
	floorRelease := new(big.Int).Div(new(big.Int).Mul(tokenIn, q.floor), quoteWAD)
	newFloorPool := new(big.Int).Sub(new(big.Int).Set(q.floorPool), floorRelease)
	if newFloorPool.Sign() < 0 {
		newFloorPool.SetInt64(0)
	}
	newFloorPool.Add(newFloorPool, feeFloorPart)
	newFloorPool.Add(newFloorPool, taxFloorPart)
	newFloorPool.Add(newFloorPool, new(big.Int).Sub(feeNodePart, nodeDistributedQuote(feeNodePart, q.supplyNode)))
	newFloorPool.Add(newFloorPool, new(big.Int).Sub(taxNodePart, nodeDistributedQuote(taxNodePart, q.supplyNode)))
	newPrice, err := q.priceAfterRatchet(ctx, newSupply, q.supplyPledged, newFloorPool)
	if err != nil {
		return nil, err
	}
	return &models.SellQuoteResponse{
		GrossStable: formatDecimalUnits(gross, q.stableDecimals), FeeStable: formatDecimalUnits(fee, q.stableDecimals), ProfitStable: formatDecimalUnits(profit, q.stableDecimals), ProfitTaxStable: formatDecimalUnits(tax, q.stableDecimals), CashOut: formatDecimalUnits(cashOut, q.stableDecimals),
		CurrentPrice: formatDecimalUnits(q.currentPrice, q.stableDecimals), NewPrice: formatDecimalUnits(newPrice, q.stableDecimals), AveragePrice: formatDecimalUnits(averagePriceFixed(cashOut, tokenIn), q.stableDecimals),
		PriceImpactPct: formatWAD(priceImpactPctFixed(q.currentPrice, newPrice), 6), SnapshotBlock: q.snapshotBlock,
	}, nil
}

func sellAmountsForGross(q *onChainQuoteContext, user sellUserSnapshot, tokenIn, gross *big.Int) (fee, profit, tax, cashOut *big.Int) {
	fee = ceilPPM(gross, q.sellFee)
	profit = new(big.Int)
	tax = new(big.Int)
	if user.balance.Sign() > 0 {
		basis := new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(user.costBasis), tokenIn), user.balance)
		if gross.Cmp(basis) > 0 {
			profit.Sub(new(big.Int).Set(gross), basis)
			tax = ceilPPM(profit, q.profitTax)
		}
	}
	cashOut = new(big.Int).Sub(new(big.Int).Sub(new(big.Int).Set(gross), fee), tax)
	return
}

func (s *QuoteService) previewPledgeOnChain(req models.PledgeQuoteRequest) (*models.PledgeQuoteResponse, error) {
	q, ctx, cancel, err := quoteContext(req.ProjectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	pledge, err := parseDecimalToWAD(req.PledgeToken)
	if err != nil || pledge.Sign() <= 0 {
		return nil, newPledgeConstraintError("invalid pledgeToken", "INVALID_PLEDGE_TOKEN", "input", "", "CORRECT_INPUT", q.snapshotBlock)
	}
	buy, err := parseDecimalToWAD(req.BuyToken)
	if err != nil || buy.Sign() <= 0 {
		return nil, newPledgeConstraintError("invalid buyToken", "INVALID_BUY_TOKEN", "input", "", "CORRECT_INPUT", q.snapshotBlock)
	}
	if q.projectState != 2 {
		return nil, newPledgeConstraintError("pledgeBuy requires project state trading", "PROJECT_NOT_TRADING", "eligibility", "", "WAIT_FOR_TRADING", q.snapshotBlock)
	}
	if pledge.Cmp(buy) > 0 {
		return nil, newPledgeConstraintError("pledgeToken must not exceed buyToken", "PLEDGE_EXCEEDS_BUY", "min", formatWAD(pledge, 18), "INCREASE_BUY_TOKEN", q.snapshotBlock)
	}
	if singleTradeLimit, limited := q.singleTradeLimit(); limited && buy.Cmp(singleTradeLimit) > 0 {
		return nil, newPledgeConstraintError(fmt.Sprintf("pledgeBuy exceeds the %d bps single-trade limit", q.maxSingleTradeBps), "SINGLE_TRADE_LIMIT", "max", formatWAD(singleTradeLimit, 18), "DECREASE_BUY_TOKEN", q.snapshotBlock)
	}
	cost, err := q.curveCall(ctx, "buyCost", q.supply, buy, q.floor)
	if err != nil {
		return nil, err
	}
	fee := ceilPPM(cost, q.buyFee)
	borrowed := new(big.Int).Div(new(big.Int).Mul(pledge, q.floor), quoteWAD)
	if borrowed.Cmp(cost) > 0 {
		borrowed.Set(cost)
	}
	userPay := new(big.Int).Add(new(big.Int).Sub(cost, borrowed), fee)
	if userPay.Cmp(new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(cost), big.NewInt(20)), big.NewInt(100))) < 0 {
		return nil, newPledgeConstraintError("pledgeBuy self-pay is below 20%", "SELF_PAY_MIN_20_PCT", "min", "", "INCREASE_BUY_TOKEN", q.snapshotBlock)
	}
	totalTradeAmount := new(big.Int).Add(new(big.Int).Set(cost), fee)
	if totalTradeAmount.Cmp(q.minSingleBuy) < 0 {
		return nil, newPledgeConstraintError("pledgeBuy is outside the project single-buy range", "MIN_SINGLE_BUY", "min", "", "INCREASE_BUY_TOKEN", q.snapshotBlock)
	}
	if totalTradeAmount.Cmp(q.maxSingleBuy) > 0 {
		return nil, newPledgeConstraintError("pledgeBuy is outside the project single-buy range", "MAX_SINGLE_BUY", "max", "", "DECREASE_BUY_TOKEN", q.snapshotBlock)
	}
	selfPay := percentWAD(userPay, cost)
	postPledged := new(big.Int).Set(q.supplyPledged)
	postPledged.Add(postPledged, pledge)
	postTotal := new(big.Int).Add(q.supply, buy)
	if new(big.Int).Mul(new(big.Int).Set(postPledged), big.NewInt(100)).Cmp(new(big.Int).Mul(new(big.Int).Set(postTotal), big.NewInt(70))) > 0 {
		minPostTotal := ceilDivQuote(new(big.Int).Mul(new(big.Int).Set(postPledged), big.NewInt(100)), big.NewInt(70))
		minBuy := new(big.Int).Sub(minPostTotal, q.supply)
		if minBuy.Sign() < 0 {
			minBuy.SetInt64(0)
		}
		return nil, newPledgeConstraintError("pledgeBuy would exceed the 70% pledged-supply limit", "POST_PLEDGE_RATIO_LIMIT", "min", formatWAD(minBuy, 18), "INCREASE_BUY_TOKEN", q.snapshotBlock)
	}
	return &models.PledgeQuoteResponse{
		CurveCostStable: formatDecimalUnits(cost, q.stableDecimals), BorrowedStable: formatDecimalUnits(borrowed, q.stableDecimals), FeeStable: formatDecimalUnits(fee, q.stableDecimals), UserPayStable: formatDecimalUnits(userPay, q.stableDecimals),
		SelfPayPct: formatWAD(selfPay, 6), PostPledgeRatioPct: formatWAD(percentWAD(postPledged, postTotal), 6), SnapshotBlock: q.snapshotBlock,
	}, nil
}

func (s *QuoteService) pledgeBuyRangeOnChain(req models.PledgeBuyRangeRequest) (*models.PledgeBuyRangeResponse, error) {
	if !common.IsHexAddress(req.UserAddress) || common.HexToAddress(req.UserAddress) == (common.Address{}) {
		return nil, errors.New("invalid userAddress")
	}
	q, ctx, cancel, err := quoteContext(req.ProjectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()

	pledge, err := parseDecimalToWAD(req.PledgeToken)
	if err != nil || pledge.Sign() <= 0 {
		return nil, newPledgeConstraintError("invalid pledgeToken", "INVALID_PLEDGE_TOKEN", "input", "", "CORRECT_INPUT", q.snapshotBlock)
	}
	projectBalance, stableBalance, err := q.pledgeBalances(ctx, common.HexToAddress(req.UserAddress))
	if err != nil {
		return nil, err
	}
	stableMetadata, err := readERC20Metadata(q.stableToken.Hex())
	if err != nil {
		return nil, fmt.Errorf("read stable token metadata: %w", err)
	}
	if q.maxSingleBuy == nil || q.maxSingleBuy.Sign() <= 0 || q.minSingleBuy == nil || q.minSingleBuy.Sign() <= 0 {
		return nil, errors.New("project single-buy range is unavailable")
	}

	zero := new(big.Int)
	maxSearchCost := new(big.Int).Set(q.maxSingleBuy)
	minTradeCost, ok := minCostSatisfyingQuote(zero, maxSearchCost, func(cost *big.Int) bool {
		return pledgeTradeTotal(cost, q.buyFee).Cmp(q.minSingleBuy) >= 0
	})
	if !ok {
		return nil, errors.New("project minimum single-buy amount cannot be reached")
	}
	maxTradeCost, ok := maxCostSatisfyingQuote(zero, maxSearchCost, func(cost *big.Int) bool {
		return pledgeTradeTotal(cost, q.buyFee).Cmp(q.maxSingleBuy) <= 0
	})
	if !ok || minTradeCost.Cmp(maxTradeCost) > 0 {
		return nil, errors.New("project single-buy range is inconsistent")
	}

	collateralValue := new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(pledge), q.floor), quoteWAD)
	selfPayMinCost, selfPayPossible := minCostSatisfyingQuote(minTradeCost, maxTradeCost, func(cost *big.Int) bool {
		_, _, userPay := pledgePaymentForCost(cost, collateralValue, q.buyFee)
		minimumSelfPay := new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(cost), big.NewInt(20)), big.NewInt(100))
		return userPay.Cmp(minimumSelfPay) >= 0
	})
	affordableCost, _ := maxCostSatisfyingQuote(zero, maxTradeCost, func(cost *big.Int) bool {
		_, _, userPay := pledgePaymentForCost(cost, collateralValue, q.buyFee)
		return userPay.Cmp(stableBalance) <= 0
	})

	selfPayCash := new(big.Int)
	if selfPayPossible {
		selfPayCash.Sub(new(big.Int).Set(selfPayMinCost), big.NewInt(1))
		if selfPayCash.Sign() < 0 {
			selfPayCash.SetInt64(0)
		}
	}
	minTradeCash := new(big.Int).Sub(new(big.Int).Set(minTradeCost), big.NewInt(1))
	if minTradeCash.Sign() < 0 {
		minTradeCash.SetInt64(0)
	}
	tokenBounds, err := q.tokensForCash(ctx, []*big.Int{minTradeCash, selfPayCash, maxTradeCost, affordableCost})
	if err != nil {
		return nil, err
	}
	minTradeToken := new(big.Int).Add(tokenBounds[0], big.NewInt(1))
	selfPayMinToken := new(big.Int).Add(tokenBounds[1], big.NewInt(1))
	maxTradeToken := tokenBounds[2]
	maxAffordableToken := tokenBounds[3]
	singleTradeLimit, tradeLimited := q.singleTradeLimit()
	if !selfPayPossible {
		selfPayMinToken = new(big.Int).Add(new(big.Int).Set(maxTradeToken), big.NewInt(1))
		if tradeLimited {
			selfPayMinToken = new(big.Int).Add(maxBigQuote(maxTradeToken, singleTradeLimit), big.NewInt(1))
		}
	}

	postPledged := new(big.Int).Add(new(big.Int).Set(q.supplyPledged), pledge)
	minimumPostSupply := ceilDivQuote(new(big.Int).Mul(postPledged, big.NewInt(100)), big.NewInt(70))
	postRatioMinToken := new(big.Int).Sub(minimumPostSupply, q.supply)
	if postRatioMinToken.Sign() < 0 {
		postRatioMinToken.SetInt64(0)
	}
	minBuyToken := maxBigQuote(pledge, minTradeToken, selfPayMinToken, postRatioMinToken, big.NewInt(1))
	maxBuyToken := new(big.Int).Set(maxTradeToken)
	if tradeLimited {
		maxBuyToken = minBigQuote(maxBuyToken, singleTradeLimit)
	}
	effectiveMaxBuyToken := minBigQuote(maxBuyToken, maxAffordableToken)
	protocolRangeAvailable := minBuyToken.Cmp(maxBuyToken) <= 0
	collateralSufficient := projectBalance.Cmp(pledge) >= 0
	stateTrading := q.projectState == 2
	rangeAvailable := stateTrading && collateralSufficient && protocolRangeAvailable && minBuyToken.Cmp(effectiveMaxBuyToken) <= 0
	recommendedBuyToken := "0"
	if rangeAvailable {
		recommendedBuyToken = formatWAD(minBuyToken, 18)
	}

	constraints := []models.PledgeBuyConstraint{
		{ReasonCode: "PROJECT_STATE_TRADING", Direction: "eligibility", CurrentValue: fmt.Sprintf("%d", q.projectState), Satisfied: stateTrading},
		{ReasonCode: "PROJECT_TOKEN_BALANCE", Direction: "eligibility", BoundBuyToken: formatWAD(pledge, 18), CurrentValue: formatWAD(projectBalance, 18), Satisfied: collateralSufficient},
		{ReasonCode: "PLEDGE_NOT_GREATER_THAN_BUY", Direction: "min", BoundBuyToken: formatWAD(pledge, 18), Satisfied: pledge.Cmp(maxBuyToken) <= 0},
		{ReasonCode: "MIN_SINGLE_BUY", Direction: "min", BoundBuyToken: formatWAD(minTradeToken, 18), BoundStable: formatDecimalUnits(q.minSingleBuy, q.stableDecimals), Satisfied: minTradeToken.Cmp(maxBuyToken) <= 0},
		{ReasonCode: "SELF_PAY_MIN_20_PCT", Direction: "min", BoundBuyToken: formatWAD(selfPayMinToken, 18), Satisfied: selfPayPossible && selfPayMinToken.Cmp(maxBuyToken) <= 0},
		{ReasonCode: "POST_PLEDGE_RATIO_LIMIT", Direction: "min", BoundBuyToken: formatWAD(postRatioMinToken, 18), Satisfied: postRatioMinToken.Cmp(maxBuyToken) <= 0},
		{ReasonCode: "MAX_SINGLE_BUY", Direction: "max", BoundBuyToken: formatWAD(maxTradeToken, 18), BoundStable: formatDecimalUnits(q.maxSingleBuy, q.stableDecimals), Satisfied: minBuyToken.Cmp(maxTradeToken) <= 0},
		{ReasonCode: "SINGLE_TRADE_LIMIT", Direction: "max", BoundBuyToken: func() string {
			if !tradeLimited {
				return "unlimited"
			}
			return formatWAD(singleTradeLimit, 18)
		}(), Satisfied: !tradeLimited || minBuyToken.Cmp(singleTradeLimit) <= 0},
		{ReasonCode: "STABLE_BALANCE", Direction: "affordability", BoundBuyToken: formatWAD(maxAffordableToken, 18), CurrentValue: formatDecimalUnits(stableBalance, int(stableMetadata.Decimals)), Satisfied: minBuyToken.Cmp(maxAffordableToken) <= 0},
	}

	return &models.PledgeBuyRangeResponse{
		ProjectAddress: strings.ToLower(req.ProjectAddress), UserAddress: strings.ToLower(req.UserAddress), PledgeToken: formatWAD(pledge, 18),
		RangeAvailable: rangeAvailable, ProtocolRangeAvailable: protocolRangeAvailable, CollateralSufficient: collateralSufficient,
		MinBuyToken: formatWAD(minBuyToken, 18), MaxBuyToken: formatWAD(maxBuyToken, 18), MaxAffordableBuyToken: formatWAD(maxAffordableToken, 18),
		EffectiveMaxBuyToken: formatWAD(effectiveMaxBuyToken, 18), RecommendedBuyToken: recommendedBuyToken,
		ProjectTokenBalance: formatWAD(projectBalance, 18), StableBalance: formatDecimalUnits(stableBalance, int(stableMetadata.Decimals)),
		StableTokenAddress: strings.ToLower(q.stableToken.Hex()), StableTokenSymbol: stableMetadata.Symbol, StableTokenDecimals: stableMetadata.Decimals,
		SnapshotBlock: q.snapshotBlock, Constraints: constraints,
	}, nil
}

func (q *onChainQuoteContext) pledgeBalances(ctx context.Context, user common.Address) (*big.Int, *big.Int, error) {
	erc20ABI, err := abi.JSON(strings.NewReader(erc20MetadataABI))
	if err != nil {
		return nil, nil, err
	}
	projectData, err := q.projectABI.Pack("balanceOf", user)
	if err != nil {
		return nil, nil, err
	}
	stableData, err := erc20ABI.Pack("balanceOf", user)
	if err != nil {
		return nil, nil, err
	}
	results, err := chain.BatchContractCalls(ctx, q.client, chainID(), new(big.Int).SetUint64(q.snapshotBlock), []chain.ContractCall{
		{Target: q.project, Data: projectData},
		{Target: q.stableToken, Data: stableData},
	})
	if err != nil {
		return nil, nil, err
	}
	if len(results) != 2 || results[0].Err != nil || results[1].Err != nil {
		return nil, nil, errors.New("wallet balances are unavailable at the quote snapshot block")
	}
	projectValues, err := q.projectABI.Unpack("balanceOf", results[0].Data)
	if err != nil || len(projectValues) != 1 {
		return nil, nil, errors.New("project token balance is unavailable")
	}
	stableValues, err := erc20ABI.Unpack("balanceOf", results[1].Data)
	if err != nil || len(stableValues) != 1 {
		return nil, nil, errors.New("stable token balance is unavailable")
	}
	projectBalance, projectOK := quoteBigInt(projectValues[0])
	stableBalance, stableOK := quoteBigInt(stableValues[0])
	if !projectOK || !stableOK {
		return nil, nil, errors.New("wallet balance response has an invalid type")
	}
	return projectBalance, stableBalance, nil
}

func (q *onChainQuoteContext) tokensForCash(ctx context.Context, cashAmounts []*big.Int) ([]*big.Int, error) {
	calls := make([]quoteBatchCall, len(cashAmounts))
	for index, cash := range cashAmounts {
		if cash == nil || cash.Sign() < 0 {
			cash = new(big.Int)
		}
		calls[index] = quoteBatchCall{method: "tokensForCash", args: []interface{}{q.supply, new(big.Int).Set(cash), q.floor}}
	}
	values, err := q.batchCall(ctx, q.curveABI, q.curve, calls)
	if err != nil {
		return nil, err
	}
	result := make([]*big.Int, len(values))
	for index := range values {
		if len(values[index]) != 1 {
			return nil, errors.New("tokensForCash returned an invalid response")
		}
		amount, ok := quoteBigInt(values[index][0])
		if !ok {
			return nil, errors.New("tokensForCash returned an invalid amount")
		}
		result[index] = amount
	}
	return result, nil
}

func pledgeTradeTotal(cost, buyFee *big.Int) *big.Int {
	return new(big.Int).Add(new(big.Int).Set(cost), ceilPPM(cost, buyFee))
}

func pledgePaymentForCost(cost, collateralValue, buyFee *big.Int) (fee, borrowed, userPay *big.Int) {
	fee = ceilPPM(cost, buyFee)
	borrowed = minBigQuote(cost, collateralValue)
	userPay = new(big.Int).Add(new(big.Int).Sub(new(big.Int).Set(cost), borrowed), fee)
	return
}

func minCostSatisfyingQuote(low, high *big.Int, predicate func(*big.Int) bool) (*big.Int, bool) {
	left, right := new(big.Int).Set(low), new(big.Int).Set(high)
	if left.Cmp(right) > 0 || !predicate(new(big.Int).Set(right)) {
		return nil, false
	}
	for left.Cmp(right) < 0 {
		mid := new(big.Int).Div(new(big.Int).Add(left, right), big.NewInt(2))
		if predicate(mid) {
			right = mid
		} else {
			left = new(big.Int).Add(mid, big.NewInt(1))
		}
	}
	return left, true
}

func maxCostSatisfyingQuote(low, high *big.Int, predicate func(*big.Int) bool) (*big.Int, bool) {
	left, right := new(big.Int).Set(low), new(big.Int).Set(high)
	if left.Cmp(right) > 0 || !predicate(new(big.Int).Set(left)) {
		return nil, false
	}
	for left.Cmp(right) < 0 {
		mid := new(big.Int).Div(new(big.Int).Add(new(big.Int).Add(left, right), big.NewInt(1)), big.NewInt(2))
		if predicate(mid) {
			left = mid
		} else {
			right = new(big.Int).Sub(mid, big.NewInt(1))
		}
	}
	return left, true
}

func ceilDivQuote(numerator, denominator *big.Int) *big.Int {
	if numerator.Sign() <= 0 {
		return new(big.Int)
	}
	return new(big.Int).Div(new(big.Int).Add(new(big.Int).Set(numerator), new(big.Int).Sub(new(big.Int).Set(denominator), big.NewInt(1))), denominator)
}

func minimumBuyCashForNet(netCost, buyFeeRate *big.Int) (*big.Int, bool) {
	if netCost == nil || netCost.Sign() <= 0 || buyFeeRate == nil || buyFeeRate.Sign() < 0 || buyFeeRate.Cmp(big.NewInt(1_000_000)) >= 0 {
		return nil, false
	}
	denominator := new(big.Int).Sub(big.NewInt(1_000_000), buyFeeRate)
	high := ceilDivQuote(new(big.Int).Mul(new(big.Int).Set(netCost), big.NewInt(1_000_000)), denominator)
	high.Add(high, big.NewInt(2))
	return minCostSatisfyingQuote(netCost, high, func(cash *big.Int) bool {
		net := new(big.Int).Sub(new(big.Int).Set(cash), ceilPPM(cash, buyFeeRate))
		return net.Cmp(netCost) >= 0
	})
}

func curveEffectiveArea(points []curveRawPoint, fromSupply, toSupply, floorPrice *big.Int, roundUp bool) (*big.Int, error) {
	if len(points) < 2 || fromSupply == nil || toSupply == nil || floorPrice == nil || fromSupply.Sign() < 0 || fromSupply.Cmp(toSupply) >= 0 {
		return nil, errors.New("invalid curve area input")
	}
	area := new(big.Int)
	cursor := new(big.Int).Set(fromSupply)
	for cursor.Cmp(toSupply) < 0 {
		left, right := curveSegment(points, cursor)
		segmentEnd := new(big.Int).Set(points[right].supply)
		if segmentEnd.Cmp(cursor) <= 0 || segmentEnd.Cmp(toSupply) > 0 {
			segmentEnd.Set(toSupply)
		}
		segmentArea := curveEffectiveAreaInSegment(points, cursor, segmentEnd, left, right, floorPrice, roundUp)
		area.Add(area, segmentArea)
		cursor.Set(segmentEnd)
	}
	return area, nil
}

func curveSegment(points []curveRawPoint, supply *big.Int) (int, int) {
	last := len(points) - 1
	if supply.Cmp(points[last].supply) >= 0 {
		return last - 1, last
	}
	low, high := 0, last
	for low+1 < high {
		mid := (low + high) / 2
		if points[mid].supply.Cmp(supply) <= 0 {
			low = mid
		} else {
			high = mid
		}
	}
	return low, high
}

func curveRawPrice(points []curveRawPoint, supply *big.Int, left, right int) *big.Int {
	leftSupply, rightSupply := points[left].supply, points[right].supply
	leftPrice, rightPrice := points[left].rawPrice, points[right].rawPrice
	if rightPrice.Cmp(leftPrice) == 0 {
		return new(big.Int).Set(leftPrice)
	}
	priceDelta := new(big.Int).Sub(rightPrice, leftPrice)
	supplyDelta := new(big.Int).Sub(supply, leftSupply)
	width := new(big.Int).Sub(rightSupply, leftSupply)
	return new(big.Int).Add(new(big.Int).Set(leftPrice), mulDivQuote(priceDelta, supplyDelta, width, false))
}

func curveEffectiveAreaInSegment(points []curveRawPoint, fromSupply, toSupply *big.Int, left, right int, floorPrice *big.Int, roundUp bool) *big.Int {
	startPrice := curveRawPrice(points, fromSupply, left, right)
	endPrice := curveRawPrice(points, toSupply, left, right)
	if floorPrice.Cmp(startPrice) <= 0 {
		return curveTrapezoidArea(fromSupply, toSupply, startPrice, endPrice, roundUp)
	}
	if floorPrice.Cmp(endPrice) >= 0 {
		return mulDivQuote(floorPrice, new(big.Int).Sub(toSupply, fromSupply), quoteWAD, roundUp)
	}
	cross := curveCrossSupply(points, left, right, floorPrice)
	if cross.Cmp(fromSupply) < 0 {
		cross.Set(fromSupply)
	}
	if cross.Cmp(toSupply) > 0 {
		cross.Set(toSupply)
	}
	floorArea := mulDivQuote(floorPrice, new(big.Int).Sub(cross, fromSupply), quoteWAD, roundUp)
	return floorArea.Add(floorArea, curveTrapezoidArea(cross, toSupply, floorPrice, endPrice, roundUp))
}

func curveTrapezoidArea(fromSupply, toSupply, startPrice, endPrice *big.Int, roundUp bool) *big.Int {
	prices := new(big.Int).Add(new(big.Int).Set(startPrice), endPrice)
	width := new(big.Int).Sub(toSupply, fromSupply)
	return mulDivQuote(prices, width, new(big.Int).Mul(big.NewInt(2), quoteWAD), roundUp)
}

func curveCrossSupply(points []curveRawPoint, left, right int, price *big.Int) *big.Int {
	leftSupply, rightSupply := points[left].supply, points[right].supply
	leftPrice, rightPrice := points[left].rawPrice, points[right].rawPrice
	if rightPrice.Cmp(leftPrice) <= 0 {
		return new(big.Int).Set(rightSupply)
	}
	priceDelta := new(big.Int).Sub(price, leftPrice)
	width := new(big.Int).Sub(rightSupply, leftSupply)
	return new(big.Int).Add(new(big.Int).Set(leftSupply), mulDivQuote(priceDelta, width, new(big.Int).Sub(rightPrice, leftPrice), true))
}

func mulDivQuote(x, y, denominator *big.Int, roundUp bool) *big.Int {
	product := new(big.Int).Mul(new(big.Int).Set(x), y)
	if roundUp && product.Sign() > 0 {
		product.Add(product, new(big.Int).Sub(new(big.Int).Set(denominator), big.NewInt(1)))
	}
	return product.Div(product, denominator)
}

func maxBigQuote(values ...*big.Int) *big.Int {
	result := new(big.Int)
	for _, value := range values {
		if value != nil && value.Cmp(result) > 0 {
			result.Set(value)
		}
	}
	return result
}

func minBigQuote(values ...*big.Int) *big.Int {
	var result *big.Int
	for _, value := range values {
		if value == nil {
			continue
		}
		if result == nil || value.Cmp(result) < 0 {
			result = new(big.Int).Set(value)
		}
	}
	if result == nil {
		return new(big.Int)
	}
	return result
}

func (s *QuoteService) previewUnpledgeOnChain(req models.UnpledgeQuoteRequest) (*models.UnpledgeQuoteResponse, error) {
	if !common.IsHexAddress(req.UserAddress) {
		return nil, errors.New("userAddress is required")
	}
	q, ctx, cancel, err := quoteContext(req.ProjectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	amount, err := parseDecimalToWAD(req.TokenAmount)
	if err != nil || amount.Sign() <= 0 {
		return nil, errors.New("invalid tokenAmount")
	}
	if q.projectState != 2 && q.projectState != 3 {
		return nil, errors.New("unpledge requires project state trading or graduating")
	}
	user := common.HexToAddress(req.UserAddress)
	positionValues, err := q.projectCall(ctx, "pledgePosition", user)
	if err != nil || len(positionValues) != 3 {
		return nil, errors.New("no pledged position")
	}
	pledged, pledgedOK := quoteBigInt(positionValues[0])
	debt, debtOK := quoteBigInt(positionValues[1])
	if !pledgedOK || !debtOK || pledged.Sign() <= 0 {
		return nil, errors.New("no pledged position")
	}
	if amount.Cmp(pledged) > 0 {
		return nil, errors.New("tokenAmount exceeds pledgedAmount")
	}
	unlock := new(big.Int).Div(new(big.Int).Add(new(big.Int).Mul(debt, amount), new(big.Int).Sub(pledged, big.NewInt(1))), pledged)
	return &models.UnpledgeQuoteResponse{
		PledgedAmount: formatWAD(pledged, 12), PledgeDebtStable: formatDecimalUnits(debt, q.stableDecimals), UnlockCostStable: formatDecimalUnits(unlock, q.stableDecimals), SnapshotBlock: q.snapshotBlock,
	}, nil
}

func (s *QuoteService) ProjectCurve(projectAddress string) (*models.ProjectCurveResponse, error) {
	q, ctx, cancel, err := quoteContext(projectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	rawPoints, err := q.loadCurvePoints(ctx)
	if err != nil {
		return nil, err
	}
	points := make([]models.CurvePoint, 0, len(rawPoints))
	for i, rawPoint := range rawPoints {
		effective := new(big.Int).Set(rawPoint.rawPrice)
		if effective.Cmp(q.floor) < 0 {
			effective.Set(q.floor)
		}
		points = append(points, models.CurvePoint{Index: uint64(i), Supply: formatWAD(rawPoint.supply, 18), RawPrice: formatDecimalUnits(rawPoint.rawPrice, q.stableDecimals), EffectivePrice: formatDecimalUnits(effective, q.stableDecimals)})
	}
	hashValues, err := q.projectCall(ctx, "curveParamsHash")
	if err != nil || len(hashValues) != 1 {
		return nil, errors.New("cannot read curveParamsHash")
	}
	curveHash, ok := hashValues[0].([32]byte)
	if !ok {
		return nil, errors.New("invalid curveParamsHash response")
	}
	pointsHashValues, err := q.call(ctx, q.curveABI, q.curve, "pointsHash")
	if err != nil || len(pointsHashValues) != 1 {
		return nil, errors.New("cannot read curve pointsHash")
	}
	pointsHash, ok := pointsHashValues[0].([32]byte)
	if !ok {
		return nil, errors.New("invalid curve pointsHash response")
	}
	return &models.ProjectCurveResponse{
		ProjectAddress: strings.ToLower(projectAddress), CurveTableAddress: strings.ToLower(q.curve.Hex()), CurveParamsHash: common.BytesToHash(curveHash[:]).Hex(),
		CurvePointsHash: common.BytesToHash(pointsHash[:]).Hex(),
		CurrentSupply:   formatWAD(q.supply, 18), FloorPrice: formatDecimalUnits(q.floor, q.stableDecimals), CurrentPrice: formatDecimalUnits(q.currentPrice, q.stableDecimals), Points: points, SnapshotBlock: q.snapshotBlock,
	}, nil
}

type curveRawPoint struct {
	supply   *big.Int
	rawPrice *big.Int
}

func (q *onChainQuoteContext) loadCurvePoints(ctx context.Context) ([]curveRawPoint, error) {
	cacheKey := fmt.Sprintf("curve-points:%d:%s", chainID(), strings.ToLower(q.curve.Hex()))
	if cached, ok := GlobalCache.Get(cacheKey); ok {
		if points, ok := cached.([]curveRawPoint); ok {
			return points, nil
		}
	}
	value, err, _ := curvePointsFlight.Do(cacheKey, func() (interface{}, error) {
		if cached, ok := GlobalCache.Get(cacheKey); ok {
			if points, ok := cached.([]curveRawPoint); ok {
				return points, nil
			}
		}
		count, readErr := q.curveCall(ctx, "pointCount")
		if readErr != nil {
			return nil, readErr
		}
		if count.Uint64() > 1000 {
			return nil, errors.New("curve point count exceeds safety limit")
		}
		points := make([]curveRawPoint, 0, count.Uint64())
		const batchLimit = 100
		for start := uint64(0); start < count.Uint64(); start += batchLimit {
			end := start + batchLimit
			if end > count.Uint64() {
				end = count.Uint64()
			}
			calls := make([]quoteBatchCall, 0, end-start)
			for index := start; index < end; index++ {
				calls = append(calls, quoteBatchCall{method: "pointAt", args: []interface{}{new(big.Int).SetUint64(index)}})
			}
			values, batchErr := q.batchCall(ctx, q.curveABI, q.curve, calls)
			if batchErr != nil {
				return nil, batchErr
			}
			for _, item := range values {
				if len(item) != 2 {
					return nil, errors.New("cannot read curve point")
				}
				supply, supplyOK := item[0].(*big.Int)
				rawPrice, priceOK := item[1].(*big.Int)
				if !supplyOK || !priceOK {
					return nil, errors.New("invalid curve point response")
				}
				points = append(points, curveRawPoint{supply: new(big.Int).Set(supply), rawPrice: new(big.Int).Set(rawPrice)})
			}
		}
		GlobalCache.Set(cacheKey, points, CacheTTLHour)
		return points, nil
	})
	if err != nil {
		return nil, err
	}
	return value.([]curveRawPoint), nil
}

func (s *QuoteService) ProjectFees(projectAddress string) (*models.ProjectFeesResponse, error) {
	q, _, cancel, err := quoteContext(projectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	repo := repositories.NewProjectRepository(app.Store())
	if !repo.IsAvailable() {
		return nil, errors.New("project fee snapshot requires mysql indexing")
	}
	feeState, err := repo.GetProjectFeeState(projectAddress)
	if err != nil {
		return nil, errors.New("cannot read indexed fee split state: " + err.Error())
	}
	return &models.ProjectFeesResponse{
		ProjectAddress: strings.ToLower(projectAddress), PlatformPayout: feeState.PlatformPayout, BuyFeeRatePPM: q.buyFee.Uint64(), SellFeeRatePPM: q.sellFee.Uint64(), ProfitTaxRatePPM: q.profitTax.Uint64(),
		FeeFloorBps: feeState.FeeFloorBps, FeeNodeBps: feeState.FeeNodeBps, FeeIssuerBps: feeState.FeeIssuerBps, FeePlatformBps: feeState.FeePlatformBps,
		TaxFloorBps: feeState.TaxFloorBps, TaxNodeBps: feeState.TaxNodeBps, TaxIssuerBps: feeState.TaxIssuerBps, TaxPlatformBps: feeState.TaxPlatformBps,
		LPFeeNodeBps: feeState.LPFeeNodeBps, LPFeeCreatorBps: feeState.LPFeeCreatorBps, LPFeePlatformBps: feeState.LPFeePlatformBps, SnapshotBlock: q.snapshotBlock,
	}, nil
}
