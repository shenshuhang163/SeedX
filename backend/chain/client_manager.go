package chain

import (
	"context"
	"fmt"
	"math/big"
	"strings"
	"sync"
	"time"

	"github.com/ethereum/go-ethereum/ethclient"
	"golang.org/x/sync/singleflight"
)

var (
	sharedClients  = make(map[string]*ethclient.Client)
	sharedChainIDs = make(map[string]*big.Int)
	sharedMu       sync.RWMutex

	latestBlockCache  = newBoundedTTLCache[uint64](128)
	latestBlockFlight singleflight.Group
)

// GetSharedClient returns a thread-safe cached *ethclient.Client for the given rpcURL.
// It is intended to be reused across the application's lifecycle, so callers should
// not close the returned client.
func GetSharedClient(rpcURL string, expectedChainID ...int64) (*ethclient.Client, error) {
	rpcURL = strings.TrimSpace(rpcURL)
	if rpcURL == "" {
		return nil, fmt.Errorf("RPC URL is required")
	}
	sharedMu.RLock()
	c, exists := sharedClients[rpcURL]
	actualChainID := sharedChainIDs[rpcURL]
	sharedMu.RUnlock()
	if exists {
		if err := validateExpectedChainID(actualChainID, expectedChainID); err != nil {
			return nil, err
		}
		return c, nil
	}

	sharedMu.Lock()
	defer sharedMu.Unlock()
	// Double check
	if c, exists = sharedClients[rpcURL]; exists {
		if err := validateExpectedChainID(sharedChainIDs[rpcURL], expectedChainID); err != nil {
			return nil, err
		}
		return c, nil
	}

	var expected *big.Int
	if len(expectedChainID) > 0 && expectedChainID[0] > 0 {
		expected = big.NewInt(expectedChainID[0])
	}
	dialCtx, dialCancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer dialCancel()
	client, err := dialObservedEthClient(dialCtx, rpcURL, expected)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	actualChainID, err = client.ChainID(ctx)
	if err != nil {
		client.Close()
		return nil, fmt.Errorf("read RPC chain id: %w", err)
	}
	if err := validateExpectedChainID(actualChainID, expectedChainID); err != nil {
		client.Close()
		return nil, err
	}
	sharedClients[rpcURL] = client
	sharedChainIDs[rpcURL] = new(big.Int).Set(actualChainID)
	return client, nil
}

// LatestBlockNumber coalesces concurrent latest-block reads for a very short window.
// Exact block-tagged reads remain deterministic; only discovery of the latest height is cached.
func LatestBlockNumber(ctx context.Context, client *ethclient.Client) (uint64, error) {
	if client == nil {
		return 0, fmt.Errorf("RPC client is nil")
	}
	key := fmt.Sprintf("%p", client)
	if block, ok := latestBlockCache.get(key); ok {
		return block, nil
	}
	value, err, _ := latestBlockFlight.Do(key, func() (interface{}, error) {
		if block, ok := latestBlockCache.get(key); ok {
			return block, nil
		}
		block, err := client.BlockNumber(ctx)
		if err != nil {
			return uint64(0), err
		}
		latestBlockCache.set(key, block, currentRPCTransportConfig().LatestBlockCacheTTL)
		return block, nil
	})
	if err != nil {
		return 0, err
	}
	return value.(uint64), nil
}

func validateExpectedChainID(actual *big.Int, expected []int64) error {
	if len(expected) == 0 || expected[0] <= 0 {
		return nil
	}
	if actual == nil || actual.Cmp(big.NewInt(expected[0])) != 0 {
		actualText := "unknown"
		if actual != nil {
			actualText = actual.String()
		}
		return fmt.Errorf("RPC chain id mismatch: expected %d, got %s", expected[0], actualText)
	}
	return nil
}
