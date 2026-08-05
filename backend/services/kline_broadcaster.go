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
		for _, candle := range changed {
			bar := EnrichKlineCandle(candle, candle.IntervalType, now)
			GlobalWebSocketHub.BroadcastKlineUpdate(candle.ProjectAddress, candle.IntervalType, bar)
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
