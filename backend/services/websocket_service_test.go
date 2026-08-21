package services

import (
	"testing"
	"time"

	"seedx-launchpad/backend/models"
)

func TestWebSocketProjectSubscriptionsAreValidatedAndBounded(t *testing.T) {
	client := &Client{Projects: map[string]bool{}, SupportConversations: map[uint64]bool{}}
	if client.SubscribeProject("not-an-address") {
		t.Fatal("invalid project address was accepted")
	}
	for index := 1; index <= maxProjectSubscriptions; index++ {
		address := "0x" + leftPadHex(index, 40)
		if !client.SubscribeProject(address) {
			t.Fatalf("valid project subscription %d was rejected", index)
		}
	}
	if client.SubscribeProject("0xffffffffffffffffffffffffffffffffffffffff") {
		t.Fatal("project subscription limit was not enforced")
	}
}

func TestBroadcastKlineUpdateUsesCanonicalMessage(t *testing.T) {
	hub := NewWebSocketHub()
	bar := EnrichKlineCandle(models.PriceCandle{
		ProjectAddress: "0x1111111111111111111111111111111111111111",
		IntervalType:   "1m",
		OpenTime:       time.Unix(1_700_000_000, 0),
		OpenPrice:      "1",
		HighPrice:      "1",
		LowPrice:       "1",
		ClosePrice:     "1",
	}, "1m", time.Unix(1_700_000_030, 0))

	hub.BroadcastKlineUpdate("0x1111111111111111111111111111111111111111", "1m", bar)
	message := <-hub.broadcast
	if message.Type != "kline.updated" || message.Sequence != 1 {
		t.Fatalf("unexpected message: %+v", message)
	}
	data, ok := message.Data.(map[string]interface{})
	if !ok || data["interval"] != "1m" || data["priceBasis"] != "curve_spot" {
		t.Fatalf("unexpected message data: %#v", message.Data)
	}
}

func TestBroadcastKlineChartUpdateIncludesOverlayData(t *testing.T) {
	hub := NewWebSocketHub()
	bar := models.PriceCandle{ProjectAddress: "0x1111111111111111111111111111111111111111", IntervalType: "1d"}
	floor := models.KlineFloorPoint{Time: 1, FloorPrice: "0.001", Source: "project_onchain_snapshot"}
	summary := models.KlineChartSummary{TokenSymbol: "TEST", CurrentPrice: "0.002"}
	hub.BroadcastKlineChartUpdate(bar.ProjectAddress, "1d", bar, &floor, &summary)
	message := <-hub.broadcast
	data := message.Data.(map[string]interface{})
	if data["floorPoint"] == nil || data["summary"] == nil {
		t.Fatalf("chart overlay fields missing: %#v", data)
	}
}

func leftPadHex(value, width int) string {
	const digits = "0123456789abcdef"
	result := make([]byte, width)
	for index := range result {
		result[index] = '0'
	}
	for pos := width - 1; value > 0 && pos >= 0; pos-- {
		result[pos] = digits[value%16]
		value /= 16
	}
	return string(result)
}
