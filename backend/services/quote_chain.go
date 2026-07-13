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
	"github.com/ethereum/go-ethereum/common/hexutil"
	"github.com/ethereum/go-ethereum/ethclient"
	"github.com/ethereum/go-ethereum/rpc"

	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/chainabi"
	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type onChainQuoteContext struct {
	client        *ethclient.Client
	projectABI    abi.ABI
	curveABI      abi.ABI
	project       common.Address
	curve         common.Address
	supply        *big.Int
	floor         *big.Int
	currentPrice  *big.Int
	buyFee        *big.Int
	sellFee       *big.Int
	profitTax     *big.Int
	minSingleBuy  *big.Int
	maxSingleBuy  *big.Int
	reserveCash   *big.Int
	supplyPledged *big.Int
	projectState  uint8
	snapshotBlock uint64
}

func loadOnChainQuoteContext(ctx context.Context, address string) (*onChainQuoteContext, error) {
	if !common.IsHexAddress(address) || !chainEnabled() || strings.TrimSpace(chainRPCURL()) == "" {
		return nil, errors.New("valid projectAddress and chain RPC are required")
	}
	projectABI, err := chainabi.Project()
	if err != nil {
		return nil, err
	}
	curveABI, err := chainabi.Curve()
	if err != nil {
		return nil, err
	}
	client, err := chain.GetSharedClient(chainRPCURL())
	if err != nil {
		return nil, err
	}
	q := &onChainQuoteContext{client: client, projectABI: projectABI, curveABI: curveABI, project: common.HexToAddress(address)}
	if q.snapshotBlock, err = client.BlockNumber(ctx); err != nil {
		return nil, err
	}

	methods := []string{"totalSupply", "floorPrice", "currentPrice", "buyFeeRate", "sellFeeRate", "profitTaxRate", "minSingleBuy", "maxSingleBuy", "reserveCash", "supplyPledged", "projectState", "curveTable"}
	results := make([]hexutil.Bytes, len(methods))
	batch := make([]rpc.BatchElem, len(methods))
	for i, method := range methods {
		data, err := projectABI.Pack(method)
		if err != nil {
			return nil, err
		}
		batch[i] = rpc.BatchElem{
			Method: "eth_call",
			Args: []interface{}{
				map[string]interface{}{
					"to":   q.project,
					"data": hexutil.Bytes(data),
				},
				hexutil.EncodeUint64(q.snapshotBlock),
			},
			Result: &results[i],
		}
	}

	if err := client.Client().BatchCallContext(ctx, batch); err != nil {
		return nil, err
	}

	decoded := make(map[string][]interface{})
	for i, method := range methods {
		if batch[i].Error != nil {
			return nil, fmt.Errorf("failed to batch call %s: %w", method, batch[i].Error)
		}
		if len(results[i]) == 0 {
			return nil, fmt.Errorf("empty response for batch call %s", method)
		}
		unpackVal, err := projectABI.Unpack(method, results[i])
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
	if q.supplyPledged, ok = quoteBigInt(decoded["supplyPledged"][0]); !ok {
		return nil, errors.New("invalid supplyPledged response")
	}
	state, ok := quoteBigInt(decoded["projectState"][0])
	if !ok {
		return nil, errors.New("invalid projectState response")
	}
	q.projectState = uint8(state.Uint64())
	q.curve, _ = decoded["curveTable"][0].(common.Address)
	if q.curve == (common.Address{}) {
		return nil, errors.New("project curveTable is not configured")
	}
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
func (q *onChainQuoteContext) call(ctx context.Context, contractABI abi.ABI, target common.Address, method string, args ...interface{}) ([]interface{}, error) {
	data, err := contractABI.Pack(method, args...)
	if err != nil {
		return nil, err
	}
	out, err := q.client.CallContract(ctx, ethereum.CallMsg{To: &target, Data: data}, nil)
	if err != nil {
		return nil, err
	}
	return contractABI.Unpack(method, out)
}
func quoteContext(address string) (*onChainQuoteContext, context.Context, context.CancelFunc, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	q, err := loadOnChainQuoteContext(ctx, address)
	if err != nil {
		cancel()
		return nil, nil, nil, err
	}
	return q, ctx, cancel, nil
}
func ceilPPM(amount, rate *big.Int) *big.Int {
	n := new(big.Int).Mul(amount, rate)
	n.Add(n, big.NewInt(999999))
	return n.Div(n, big.NewInt(1000000))
}

func (s *QuoteService) previewBuyOnChain(req models.BuyQuoteRequest) (*models.BuyQuoteResponse, error) {
	q, ctx, cancel, err := quoteContext(req.ProjectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	cash, err := parseDecimalToWAD(req.CashIn)
	if err != nil || cash.Sign() <= 0 {
		return nil, errors.New("invalid cashIn")
	}
	if q.projectState != 2 {
		return nil, errors.New("buy requires project state trading")
	}
	if cash.Cmp(q.minSingleBuy) < 0 || cash.Cmp(q.maxSingleBuy) > 0 {
		return nil, errors.New("cashIn is outside the project single-buy range")
	}
	fee := ceilPPM(cash, q.buyFee)
	net := new(big.Int).Sub(cash, fee)
	maxTokenOut := new(big.Int).Div(new(big.Int).Set(q.supply), big.NewInt(100))
	if maxTokenOut.Sign() == 0 {
		return nil, errors.New("buy exceeds the 1% single-trade limit")
	}
	maxCost, err := q.curveCall(ctx, "buyCost", q.supply, maxTokenOut, q.floor)
	if err != nil {
		return nil, err
	}
	if net.Cmp(maxCost) > 0 {
		return nil, errors.New("buy exceeds the 1% single-trade limit")
	}
	tokenOut, err := q.curveCall(ctx, "tokensForCash", q.supply, net, q.floor)
	if err != nil {
		return nil, err
	}
	if tokenOut.Sign() == 0 || tokenOut.Cmp(maxTokenOut) > 0 {
		return nil, errors.New("buy exceeds the 1% single-trade limit")
	}
	newSupply := new(big.Int).Add(q.supply, tokenOut)
	newPrice, _ := q.curveCall(ctx, "effectivePriceAtSupply", newSupply, q.floor)
	return &models.BuyQuoteResponse{
		TokenOut: formatWAD(tokenOut, 12), FeeStable: formatWAD(fee, 12), NetCash: formatWAD(net, 12),
		CurrentPrice: formatWAD(q.currentPrice, 12), NewPrice: formatWAD(newPrice, 12),
		AveragePrice: formatWAD(averagePriceFixed(cash, tokenOut), 12), PriceImpactPct: formatWAD(priceImpactPctFixed(q.currentPrice, newPrice), 6),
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
	if q.projectState != 2 {
		return nil, errors.New("sell requires project state trading")
	}
	if tokenIn.Cmp(new(big.Int).Div(new(big.Int).Set(q.supply), big.NewInt(100))) > 0 {
		return nil, errors.New("sell exceeds the 1% single-trade limit")
	}
	gross, err := q.curveCall(ctx, "sellReturn", q.supply, tokenIn, q.floor)
	if err != nil {
		return nil, err
	}
	fee := ceilPPM(gross, q.sellFee)
	tax := big.NewInt(0)
	if !common.IsHexAddress(req.UserAddress) {
		return nil, errors.New("userAddress must be a valid EVM address")
	}
	balance, balanceErr := q.projectBig(ctx, "balanceOf", common.HexToAddress(req.UserAddress))
	cost, costErr := q.projectBig(ctx, "costBasis", common.HexToAddress(req.UserAddress))
	if balanceErr != nil || costErr != nil {
		return nil, errors.New("cannot read user cost basis")
	}
	if tokenIn.Cmp(balance) > 0 {
		return nil, errors.New("tokenIn exceeds user balance")
	}
	profit := big.NewInt(0)
	if balance.Sign() > 0 {
		basis := new(big.Int).Div(new(big.Int).Mul(cost, tokenIn), balance)
		if gross.Cmp(basis) > 0 {
			profit.Sub(gross, basis)
			tax = ceilPPM(profit, q.profitTax)
		}
	}
	cashOut := new(big.Int).Sub(new(big.Int).Sub(gross, fee), tax)
	if cashOut.Sign() < 0 {
		return nil, errors.New("sell fees and tax exceed gross return")
	}
	if cashOut.Cmp(q.reserveCash) > 0 {
		return nil, errors.New("sell exceeds available project reserve")
	}
	newSupply := new(big.Int).Sub(q.supply, tokenIn)
	newPrice, _ := q.curveCall(ctx, "effectivePriceAtSupply", newSupply, q.floor)
	return &models.SellQuoteResponse{
		GrossStable: formatWAD(gross, 12), FeeStable: formatWAD(fee, 12), ProfitStable: formatWAD(profit, 12), ProfitTaxStable: formatWAD(tax, 12), CashOut: formatWAD(cashOut, 12),
		CurrentPrice: formatWAD(q.currentPrice, 12), NewPrice: formatWAD(newPrice, 12), AveragePrice: formatWAD(averagePriceFixed(cashOut, tokenIn), 12),
		PriceImpactPct: formatWAD(priceImpactPctFixed(q.currentPrice, newPrice), 6), SnapshotBlock: q.snapshotBlock,
	}, nil
}

func (s *QuoteService) previewPledgeOnChain(req models.PledgeQuoteRequest) (*models.PledgeQuoteResponse, error) {
	q, ctx, cancel, err := quoteContext(req.ProjectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	pledge, err := parseDecimalToWAD(req.PledgeToken)
	if err != nil || pledge.Sign() <= 0 {
		return nil, errors.New("invalid pledgedToken")
	}
	buy, err := parseDecimalToWAD(req.BuyToken)
	if err != nil || buy.Sign() <= 0 {
		return nil, errors.New("invalid buyToken")
	}
	if q.projectState != 2 {
		return nil, errors.New("pledgeBuy requires project state trading")
	}
	if pledge.Cmp(buy) > 0 {
		return nil, errors.New("pledgeToken must not exceed buyToken")
	}
	if buy.Cmp(new(big.Int).Div(new(big.Int).Set(q.supply), big.NewInt(100))) > 0 {
		return nil, errors.New("pledgeBuy exceeds the 1% single-trade limit")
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
		return nil, errors.New("pledgeBuy self-pay is below 20%")
	}
	totalTradeAmount := new(big.Int).Add(new(big.Int).Set(cost), fee)
	if totalTradeAmount.Cmp(q.minSingleBuy) < 0 || totalTradeAmount.Cmp(q.maxSingleBuy) > 0 {
		return nil, errors.New("pledgeBuy is outside the project single-buy range")
	}
	selfPay := percentWAD(userPay, cost)
	postPledged := new(big.Int).Set(q.supplyPledged)
	postPledged.Add(postPledged, pledge)
	postTotal := new(big.Int).Add(q.supply, buy)
	if new(big.Int).Mul(new(big.Int).Set(postPledged), big.NewInt(100)).Cmp(new(big.Int).Mul(new(big.Int).Set(postTotal), big.NewInt(70))) > 0 {
		return nil, errors.New("pledgeBuy would exceed the 70% pledged-supply limit")
	}
	return &models.PledgeQuoteResponse{
		CurveCostStable: formatWAD(cost, 12), BorrowedStable: formatWAD(borrowed, 12), FeeStable: formatWAD(fee, 12), UserPayStable: formatWAD(userPay, 12),
		SelfPayPct: formatWAD(selfPay, 6), PostPledgeRatioPct: formatWAD(percentWAD(postPledged, postTotal), 6), SnapshotBlock: q.snapshotBlock,
	}, nil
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
	pledged, err := q.projectBig(ctx, "pledgedAmount", common.HexToAddress(req.UserAddress))
	if err != nil || pledged.Sign() <= 0 {
		return nil, errors.New("no pledged position")
	}
	debt, err := q.projectBig(ctx, "pledgeDebt", common.HexToAddress(req.UserAddress))
	if err != nil {
		return nil, err
	}
	if amount.Cmp(pledged) > 0 {
		return nil, errors.New("tokenAmount exceeds pledgedAmount")
	}
	unlock := new(big.Int).Div(new(big.Int).Add(new(big.Int).Mul(debt, amount), new(big.Int).Sub(pledged, big.NewInt(1))), pledged)
	return &models.UnpledgeQuoteResponse{
		PledgedAmount: formatWAD(pledged, 12), PledgeDebtStable: formatWAD(debt, 12), UnlockCostStable: formatWAD(unlock, 12), SnapshotBlock: q.snapshotBlock,
	}, nil
}

func (s *QuoteService) ProjectCurve(projectAddress string) (*models.ProjectCurveResponse, error) {
	q, ctx, cancel, err := quoteContext(projectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	count, err := q.curveCall(ctx, "pointCount")
	if err != nil {
		return nil, err
	}
	if count.Uint64() > 1000 {
		return nil, errors.New("curve point count exceeds safety limit")
	}
	points := make([]models.CurvePoint, 0, count.Uint64())
	for i := uint64(0); i < count.Uint64(); i++ {
		values, callErr := q.call(ctx, q.curveABI, q.curve, "pointAt", new(big.Int).SetUint64(i))
		if callErr != nil || len(values) != 2 {
			return nil, errors.New("cannot read curve point")
		}
		supply, supplyOK := values[0].(*big.Int)
		rawPrice, priceOK := values[1].(*big.Int)
		if !supplyOK || !priceOK {
			return nil, errors.New("invalid curve point response")
		}
		effective := new(big.Int).Set(rawPrice)
		if effective.Cmp(q.floor) < 0 {
			effective.Set(q.floor)
		}
		points = append(points, models.CurvePoint{Index: i, Supply: formatWAD(supply, 18), RawPrice: formatWAD(rawPrice, 18), EffectivePrice: formatWAD(effective, 18)})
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
		CurrentSupply:   formatWAD(q.supply, 18), FloorPrice: formatWAD(q.floor, 18), CurrentPrice: formatWAD(q.currentPrice, 18), Points: points, SnapshotBlock: q.snapshotBlock,
	}, nil
}

func (s *QuoteService) ProjectFees(projectAddress string) (*models.ProjectFeesResponse, error) {
	q, ctx, cancel, err := quoteContext(projectAddress)
	if err != nil {
		return nil, err
	}
	defer cancel()
	read := func(method string) (*big.Int, error) { return q.projectBig(ctx, method) }
	buy, e1 := read("buyFeeRate")
	sell, e2 := read("sellFeeRate")
	tax, e3 := read("profitTaxRate")
	if e1 != nil || e2 != nil || e3 != nil {
		return nil, errors.New("cannot read project fee state")
	}
	repo := repositories.NewProjectRepository(app.Store())
	if !repo.IsAvailable() {
		return nil, errors.New("project fee snapshot requires mysql indexing")
	}
	feeState, err := repo.GetProjectFeeState(projectAddress)
	if err != nil {
		return nil, errors.New("cannot read indexed fee split state: " + err.Error())
	}
	return &models.ProjectFeesResponse{
		ProjectAddress: strings.ToLower(projectAddress), PlatformPayout: feeState.PlatformPayout, BuyFeeRatePPM: buy.Uint64(), SellFeeRatePPM: sell.Uint64(), ProfitTaxRatePPM: tax.Uint64(),
		FeeFloorBps: feeState.FeeFloorBps, FeeNodeBps: feeState.FeeNodeBps, FeeIssuerBps: feeState.FeeIssuerBps, FeePlatformBps: feeState.FeePlatformBps,
		TaxFloorBps: feeState.TaxFloorBps, TaxNodeBps: feeState.TaxNodeBps, TaxIssuerBps: feeState.TaxIssuerBps, TaxPlatformBps: feeState.TaxPlatformBps,
		LPFeeNodeBps: feeState.LPFeeNodeBps, LPFeeCreatorBps: feeState.LPFeeCreatorBps, LPFeePlatformBps: feeState.LPFeePlatformBps, SnapshotBlock: q.snapshotBlock,
	}, nil
}
