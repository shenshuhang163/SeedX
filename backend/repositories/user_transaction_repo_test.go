package repositories

import (
	"strings"
	"testing"
)

func TestSummarizeUserTransactionUsesConfiguredStableDisplayAmount(t *testing.T) {
	tests := []struct {
		name         string
		txType       string
		amountStable string
		amountToken  string
		want         string
	}{
		{
			name:         "buy trims trailing stable decimals",
			txType:       "buy",
			amountStable: "100.000000000000000000",
			amountToken:  "98000.000000000000000000",
			want:         "买入 98000 RISEAI，花费 100 USDT",
		},
		{
			name:         "pledge trims trailing stable decimals",
			txType:       "pledge_buy",
			amountStable: "0.950620000000000000",
			amountToken:  "981.000000000000000000",
			want:         "质押加仓获得 981 RISEAI，自付 0.95062 USDT",
		},
		{
			name:         "sell trims token and stable decimals",
			txType:       "sell",
			amountStable: "1.230000000000000000",
			amountToken:  "10.000000000000000000",
			want:         "卖出 10 RISEAI，获得 1.23 USDT",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := summarizeUserTransaction(tt.txType, tt.amountStable, tt.amountToken, "RISEAI")
			want := strings.ReplaceAll(tt.want, "USDT", "USDGTest")
			if got != want {
				t.Fatalf("summary=%q, want %q", got, want)
			}
		})
	}
}
