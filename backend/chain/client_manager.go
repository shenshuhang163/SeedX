package chain

import (
	"context"
	"fmt"
	"math/big"
	"sync"
	"time"

	"github.com/ethereum/go-ethereum/ethclient"
)

var (
	sharedClients  = make(map[string]*ethclient.Client)
	sharedChainIDs = make(map[string]*big.Int)
	sharedMu       sync.RWMutex
)

// GetSharedClient returns a thread-safe cached *ethclient.Client for the given rpcURL.
// It is intended to be reused across the application's lifecycle, so callers should
// not close the returned client.
func GetSharedClient(rpcURL string, expectedChainID ...int64) (*ethclient.Client, error) {
	sharedMu.RLock()
	c, exists := sharedClients[rpcURL]
	sharedMu.RUnlock()
	if exists {
		if err := validateExpectedChainID(sharedChainIDs[rpcURL], expectedChainID); err != nil {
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

	client, err := ethclient.Dial(rpcURL)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	actualChainID, err := client.ChainID(ctx)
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
