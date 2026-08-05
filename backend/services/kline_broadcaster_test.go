package services

import (
	"testing"
	"time"

	"seedx-launchpad/backend/models"
)

func TestChangedKlineCandlesSkipsBaselineAndDetectsUpdates(t *testing.T) {
	candle := models.PriceCandle{
		ID:             1,
		ProjectAddress: "0x1111111111111111111111111111111111111111",
		IntervalType:   "1m",
		OpenTime:       time.Unix(1_700_000_000, 0),
		ClosePrice:     "1",
		TradeCount:     1,
	}
	known, changed := changedKlineCandles([]models.PriceCandle{candle}, nil, false)
	if len(changed) != 0 {
		t.Fatalf("baseline emitted %d updates", len(changed))
	}
	_, changed = changedKlineCandles([]models.PriceCandle{candle}, known, true)
	if len(changed) != 0 {
		t.Fatalf("unchanged candle emitted %d updates", len(changed))
	}
	candle.ClosePrice = "1.1"
	candle.TradeCount = 2
	_, changed = changedKlineCandles([]models.PriceCandle{candle}, known, true)
	if len(changed) != 1 || changed[0].ClosePrice != "1.1" {
		t.Fatalf("updated candle was not emitted: %+v", changed)
	}
}
