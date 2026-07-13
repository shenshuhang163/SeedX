package jobs

import (
	"strings"
	"testing"
	"time"

	"github.com/beego/beego/v2/server/web"
)

func TestConfiguredEventConfirmationsUsesConfig(t *testing.T) {
	restore := web.AppConfig.DefaultString("chain_event_confirmations", "")
	t.Cleanup(func() {
		_ = web.AppConfig.Set("chain_event_confirmations", restore)
	})

	_ = web.AppConfig.Set("chain_event_confirmations", "12")
	if got := configuredEventConfirmations(); got != 12 {
		t.Fatalf("confirmations = %d, want 12", got)
	}
}

func TestConfiguredEventConfirmationsDefaultsOnInvalidConfig(t *testing.T) {
	restore := web.AppConfig.DefaultString("chain_event_confirmations", "")
	t.Cleanup(func() {
		_ = web.AppConfig.Set("chain_event_confirmations", restore)
	})

	_ = web.AppConfig.Set("chain_event_confirmations", "-1")
	if got := configuredEventConfirmations(); got != 6 {
		t.Fatalf("confirmations = %d, want default 6", got)
	}
}

func TestAppendUniqueNormalizesAndDeduplicatesAddresses(t *testing.T) {
	got := appendUnique(
		[]string{"0xABC0000000000000000000000000000000000000"},
		" 0xabc0000000000000000000000000000000000000 ",
		"0xdef0000000000000000000000000000000000000",
		"",
	)
	want := []string{
		"0xabc0000000000000000000000000000000000000",
		"0xdef0000000000000000000000000000000000000",
	}
	if len(got) != len(want) {
		t.Fatalf("len = %d, want %d: %#v", len(got), len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("got[%d] = %s, want %s", i, got[i], want[i])
		}
	}
}

func TestReorgGuardReturnsActionableErrorWithoutRepository(t *testing.T) {
	indexer := &EventIndexer{chainID: 97}
	err := indexer.recordReorgGuard("0xabc0000000000000000000000000000000000000", 100, 94, 99)
	if err == nil {
		t.Fatal("expected reorg guard error")
	}
	if !strings.Contains(err.Error(), "possible RPC lag or testnet reorg") {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestReorgRewindBlockUsesSafetyWindowAndDeploymentFloor(t *testing.T) {
	if got := reorgRewindBlock(1_000, 100, 128); got != 872 {
		t.Fatalf("rewind = %d, want 872", got)
	}
	if got := reorgRewindBlock(150, 100, 128); got != 100 {
		t.Fatalf("deployment-floor rewind = %d, want 100", got)
	}
	if got := reorgRewindBlock(50, 0, 0); got != 1 {
		t.Fatalf("genesis-floor rewind = %d, want 1", got)
	}
}

func TestChunkStringsPreservesOrderAndBatchLimit(t *testing.T) {
	got := chunkStrings([]string{"a", "b", "c", "d", "e"}, 2)
	if len(got) != 3 || len(got[0]) != 2 || len(got[1]) != 2 || len(got[2]) != 1 {
		t.Fatalf("unexpected chunks: %#v", got)
	}
	if strings.Join(got[0], "") != "ab" || strings.Join(got[2], "") != "e" {
		t.Fatalf("chunk order changed: %#v", got)
	}
}

func TestFilterProjectShardIsStableAndExclusive(t *testing.T) {
	addresses := []string{
		"0x1111111111111111111111111111111111111111",
		"0x2222222222222222222222222222222222222222",
		"0x3333333333333333333333333333333333333333",
		"0x4444444444444444444444444444444444444444",
	}
	seen := map[string]bool{}
	for shard := 0; shard < 3; shard++ {
		first := filterProjectShard(addresses, 3, shard)
		second := filterProjectShard(addresses, 3, shard)
		if strings.Join(first, ",") != strings.Join(second, ",") {
			t.Fatalf("shard %d is unstable: %#v vs %#v", shard, first, second)
		}
		for _, address := range first {
			if seen[address] {
				t.Fatalf("address assigned to multiple shards: %s", address)
			}
			seen[address] = true
		}
	}
	if len(seen) != len(addresses) {
		t.Fatalf("assigned %d addresses, want %d", len(seen), len(addresses))
	}
}

func TestConfiguredStateRefreshPolicyKeepsIdleAtLeastActive(t *testing.T) {
	keys := []string{"indexer_state_refresh_active_seconds", "indexer_state_refresh_idle_seconds", "indexer_state_refresh_limit"}
	restore := map[string]string{}
	for _, key := range keys {
		restore[key] = web.AppConfig.DefaultString(key, "")
	}
	t.Cleanup(func() {
		for key, value := range restore {
			_ = web.AppConfig.Set(key, value)
		}
	})
	_ = web.AppConfig.Set("indexer_state_refresh_active_seconds", "60")
	_ = web.AppConfig.Set("indexer_state_refresh_idle_seconds", "10")
	_ = web.AppConfig.Set("indexer_state_refresh_limit", "42")

	active, idle, limit := configuredStateRefreshPolicy()
	if active != 60*time.Second || idle != active || limit != 42 {
		t.Fatalf("policy active=%s idle=%s limit=%d", active, idle, limit)
	}
}
