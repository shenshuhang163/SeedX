package services

import (
	"context"
	"log"
	"strconv"
	"strings"
	"time"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

func RunKlineBroadcaster(ctx context.Context, pollInterval time.Duration, logger *log.Logger) {
	if pollInterval <= 0 {
		pollInterval = 2 * time.Second
	}
	repo := repositories.NewKlineRepository(app.Store())
	known := map[string]string{}
	initialized := false
	poll := func() {
		candles, err := repo.LatestCandlesForAllProjects()
		if err != nil {
			if logger != nil {
				logger.Printf("load latest candles failed: %v", err)
			}
			return
		}
		next, changed := changedKlineCandles(candles, known, initialized)
		known = next
		initialized = true
		now := time.Now()
		type chartContext struct {
			floor   *models.KlineFloorPoint
			summary *models.KlineChartSummary
		}
		contexts := make(map[string]chartContext)
		for _, candle := range changed {
			bar := EnrichKlineCandle(candle, candle.IntervalType, now)
			projectAddress := strings.ToLower(candle.ProjectAddress)
			context, ok := contexts[projectAddress]
			if !ok {
				summary, summaryErr := repo.GetChartSummary(projectAddress, now.Add(-24*time.Hour))
				if summaryErr == nil {
					summary.Change24h = decimalSubtract(summary.Close24h, summary.Open24h)
					summary.Change24hPct = decimalPercentChange(summary.Open24h, summary.Close24h)
					context.summary = &summary
				}
				floorPoints, floorErr := repo.QueryFloorSeries(projectAddress, now.Add(-24*time.Hour), now, 100)
				if floorErr == nil && len(floorPoints) > 0 {
					floor := floorPoints[len(floorPoints)-1]
					context.floor = &floor
					bar.FloorPrice = floor.FloorPrice
				}
				contexts[projectAddress] = context
			} else if context.floor != nil {
				bar.FloorPrice = context.floor.FloorPrice
			}
			GlobalWebSocketHub.BroadcastKlineChartUpdate(projectAddress, candle.IntervalType, bar, context.floor, context.summary)
		}
	}

	poll()
	ticker := time.NewTicker(pollInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			poll()
		}
	}
}

func changedKlineCandles(candles []models.PriceCandle, previous map[string]string, initialized bool) (map[string]string, []models.PriceCandle) {
	next := make(map[string]string, len(candles))
	changed := make([]models.PriceCandle, 0)
	for _, candle := range candles {
		key := strings.ToLower(candle.ProjectAddress) + "|" + candle.IntervalType
		fingerprint := klineCandleFingerprint(candle)
		next[key] = fingerprint
		if initialized && previous[key] != fingerprint {
			changed = append(changed, candle)
		}
	}
	return next, changed
}

func klineCandleFingerprint(candle models.PriceCandle) string {
	return strings.Join([]string{
		strconv.FormatInt(candle.ID, 10),
		strconv.FormatInt(candle.OpenTime.UnixMilli(), 10),
		candle.OpenPrice,
		candle.HighPrice,
		candle.LowPrice,
		candle.ClosePrice,
		candle.VolumeStable,
		candle.VolumeToken,
		strconv.Itoa(candle.TradeCount),
	}, "|")
}
