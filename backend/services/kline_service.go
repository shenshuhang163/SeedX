package services

import (
	"context"
	"encoding/json"
	"math/big"
	"strconv"
	"strings"
	"time"

	"seedx-launchpad/backend/chain"
	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/internal/timeutil"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type KlineService struct{}

func NewKlineService() *KlineService {
	return &KlineService{}
}

func (s *KlineService) repo() *repositories.KlineRepository {
	return repositories.NewKlineRepository(app.Store())
}

func (s *KlineService) QueryKlines(req models.KlineQueryRequest) (*models.KlineQueryResponse, error) {
	interval := validateInterval(req.Interval)
	repo := s.repo()
	if !repo.IsAvailable() {
		return &models.KlineQueryResponse{
			ProjectAddress:    strings.ToLower(req.ProjectAddress),
			Interval:          interval,
			Candles:           []models.PriceCandle{},
			LastUpdate:        time.Now(),
			Status:            "unavailable",
			DataSource:        "unavailable",
			RecommendedAction: "enable mysql indexing; mock klines are disabled for testnet validation",
		}, nil
	}

	limit := req.Limit
	if limit <= 0 || limit > 1000 {
		limit = 500
	}

	var startTime, endTime *time.Time
	if req.StartTime != nil {
		t := time.UnixMilli(*req.StartTime)
		startTime = &t
	}
	if req.EndTime != nil {
		t := time.UnixMilli(*req.EndTime)
		endTime = &t
	}

	candles, err := repo.QueryCandles(req.ProjectAddress, interval, limit, startTime, endTime)
	if err != nil {
		return nil, err
	}

	status := "healthy"
	dataSource := "price_candles"
	recommendedAction := "none"
	if len(candles) == 0 {
		rebuilt, err := repo.RebuildCandlesFromChainEvents(req.ProjectAddress)
		if err != nil {
			return nil, err
		}
		if rebuilt > 0 {
			candles, err = repo.QueryCandles(req.ProjectAddress, interval, limit, startTime, endTime)
			if err != nil {
				return nil, err
			}
			status = "rebuilt"
			dataSource = "chain_events_rebuild"
		} else {
			status = "no_trades"
			recommendedAction = "wait for buy or sell transactions"
		}
	}

	var lastScannedBlock uint64
	indexerRepo := repositories.NewIndexerRepository(app.Store())
	if indexerRepo.IsAvailable() {
		lastScannedBlock, _ = indexerRepo.GetCheckpoint("seedx_event_indexer", chainID(), req.ProjectAddress)
	}

	if lastScannedBlock > 0 {
		unindexedTrades, err := s.fetchRealTimeUnindexedTrades(req.ProjectAddress, lastScannedBlock)
		if err == nil && len(unindexedTrades) > 0 {
			for _, trade := range unindexedTrades {
				openTime := CalculateOpenTime(trade.BlockTime, interval)
				found := false
				for idx, c := range candles {
					if c.OpenTime.Equal(openTime) {
						found = true
						candles[idx].ClosePrice = trade.Price
						if comparePrices(trade.Price, c.HighPrice) > 0 {
							candles[idx].HighPrice = trade.Price
						}
						if comparePrices(trade.Price, c.LowPrice) < 0 {
							candles[idx].LowPrice = trade.Price
						}
						candles[idx].VolumeStable = decimalAdd(c.VolumeStable, trade.AmountStable)
						candles[idx].VolumeToken = decimalAdd(c.VolumeToken, trade.AmountToken)
						candles[idx].TradeCount++
						break
					}
				}

				if !found {
					newCandle := models.PriceCandle{
						ProjectAddress: strings.ToLower(trade.ProjectAddress),
						IntervalType:   interval,
						OpenTime:       openTime,
						OpenPrice:      trade.Price,
						HighPrice:      trade.Price,
						LowPrice:       trade.Price,
						ClosePrice:     trade.Price,
						VolumeStable:   trade.AmountStable,
						VolumeToken:    trade.AmountToken,
						TradeCount:     1,
					}
					candles = append([]models.PriceCandle{newCandle}, candles...)
				}
			}
			dataSource = "hybrid_realtime"
		}
	}

	return &models.KlineQueryResponse{
		ProjectAddress:    strings.ToLower(req.ProjectAddress),
		Interval:          interval,
		Candles:           reverseCandles(candles),
		LastUpdate:        time.Now(),
		Status:            status,
		DataSource:        dataSource,
		RecommendedAction: recommendedAction,
	}, nil
}

func (s *KlineService) GetKlineStats(projectAddress string) (map[string]interface{}, error) {
	repo := s.repo()
	if !repo.IsAvailable() {
		return map[string]interface{}{
			"status":            "unavailable",
			"dataSource":        "unavailable",
			"recommendedAction": "enable mysql indexing",
		}, nil
	}
	stats, err := repo.GetCandleStats(projectAddress)
	if err != nil {
		return nil, err
	}
	health, _ := repo.GetKlineHealth(projectAddress)
	stats["status"] = health.Status
	stats["dataSource"] = health.DataSource
	stats["recommendedAction"] = health.RecommendedAction
	stats["tradeEvents"] = health.TradeEvents
	stats["candleCount"] = health.CandleCount
	stats["lastTradeAt"] = health.LastTradeAt
	stats["lastCandleAt"] = health.LastCandleAt
	stats["needsRebuild"] = health.NeedsRebuild
	return stats, nil
}

func (s *KlineService) GetKlineHealth(projectAddress string) (*models.KlineHealthResponse, error) {
	repo := s.repo()
	if !repo.IsAvailable() {
		return &models.KlineHealthResponse{
			ProjectAddress:    strings.ToLower(projectAddress),
			Status:            "unavailable",
			DataSource:        "unavailable",
			RecommendedAction: "enable mysql indexing",
		}, nil
	}
	resp, err := repo.GetKlineHealth(projectAddress)
	if err != nil {
		return nil, err
	}
	return &resp, nil
}

func validateInterval(interval string) string {
	validIntervals := map[string]bool{
		"1m": true, "5m": true, "15m": true, "1h": true, "4h": true, "1d": true,
	}
	if validIntervals[interval] {
		return interval
	}
	return "1h"
}

func ParseInterval(interval string) time.Duration {
	switch interval {
	case "1m":
		return time.Minute
	case "5m":
		return 5 * time.Minute
	case "15m":
		return 15 * time.Minute
	case "1h":
		return time.Hour
	case "4h":
		return 4 * time.Hour
	case "1d":
		return 24 * time.Hour
	default:
		return time.Hour
	}
}

func CalculateOpenTime(t time.Time, interval string) time.Time {
	return t.Truncate(ParseInterval(interval))
}

func FormatPrice(price string) string {
	f, err := strconv.ParseFloat(price, 64)
	if err != nil {
		return "0"
	}
	return strconv.FormatFloat(f, 'f', 18, 64)
}

func reverseCandles(candles []models.PriceCandle) []models.PriceCandle {
	for i, j := 0, len(candles)-1; i < j; i, j = i+1, j-1 {
		candles[i], candles[j] = candles[j], candles[i]
	}
	return candles
}

func (s *KlineService) fetchRealTimeUnindexedTrades(projectAddress string, lastScannedBlock uint64) ([]models.TradeEvent, error) {
	if !chainEnabled() || chainRPCURL() == "" {
		return nil, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	scanner, err := chain.NewEventScanner(chainRPCURL(), chainID())
	if err != nil {
		return nil, err
	}

	latest, err := scanner.LatestBlock(ctx)
	if err != nil {
		return nil, err
	}

	if latest <= lastScannedBlock {
		return nil, nil
	}

	events, err := scanner.Scan(ctx, []string{projectAddress}, lastScannedBlock+1, latest)
	if err != nil {
		return nil, err
	}

	var trades []models.TradeEvent
	for _, event := range events {
		if event.EventName != "Buy" && event.EventName != "Sell" {
			continue
		}

		var payload map[string]interface{}
		if err := json.Unmarshal([]byte(event.RawJSON), &payload); err != nil {
			continue
		}

		price, _ := payload["currentPrice"].(string)
		if price == "" {
			continue
		}

		trade := models.TradeEvent{
			ProjectAddress: strings.ToLower(projectAddress),
			TxHash:         strings.ToLower(event.TxHash),
			LogIndex:       int(event.LogIndex),
			BlockNumber:    int64(event.BlockNumber),
			BlockTime:      time.Now(),
			EventType:      strings.ToLower(event.EventName),
			Price:          decimalFromProtocolStableUnits(price),
		}

		if t, err := timeutil.ParseBeijing("2006-01-02 15:04:05.000", event.BlockTime); err == nil {
			trade.BlockTime = t
		}

		if event.EventName == "Buy" {
			stableAmt, _ := payload["cashIn"].(string)
			tokenAmt, _ := payload["tokenOut"].(string)
			trade.AmountStable = decimalFromProtocolStableUnits(stableAmt)
			trade.AmountToken = decimalFromWeiString(tokenAmt)
		} else {
			stableAmt, _ := payload["cashOut"].(string)
			tokenAmt, _ := payload["tokenIn"].(string)
			trade.AmountStable = decimalFromProtocolStableUnits(stableAmt)
			trade.AmountToken = decimalFromWeiString(tokenAmt)
		}

		trades = append(trades, trade)
	}

	return trades, nil
}

func decimalAdd(a, b string) string {
	a = strings.TrimSpace(a)
	b = strings.TrimSpace(b)
	rA, okA := new(big.Rat).SetString(a)
	rB, okB := new(big.Rat).SetString(b)
	if !okA {
		rA = new(big.Rat)
	}
	if !okB {
		rB = new(big.Rat)
	}
	res := new(big.Rat).Add(rA, rB)
	return trimDecimal(res.FloatString(18))
}

func comparePrices(a, b string) int {
	a = strings.TrimSpace(a)
	b = strings.TrimSpace(b)
	rA, okA := new(big.Rat).SetString(a)
	rB, okB := new(big.Rat).SetString(b)
	if !okA {
		rA = new(big.Rat)
	}
	if !okB {
		rB = new(big.Rat)
	}
	return rA.Cmp(rB)
}

func decimalFromWeiString(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return "0"
	}
	sign := ""
	if strings.HasPrefix(value, "-") {
		sign = "-"
		value = strings.TrimPrefix(value, "-")
	}
	integer, ok := new(big.Int).SetString(value, 10)
	if !ok {
		return "0"
	}
	rat := new(big.Rat).SetFrac(integer, new(big.Int).Exp(big.NewInt(10), big.NewInt(18), nil))
	out := rat.FloatString(18)
	if sign == "-" && out != "0.000000000000000000" {
		return "-" + trimDecimal(out)
	}
	return trimDecimal(out)
}
