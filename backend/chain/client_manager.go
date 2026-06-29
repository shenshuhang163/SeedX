package chain

import (
	"sync"

	"github.com/ethereum/go-ethereum/ethclient"
)

var (
	sharedClients = make(map[string]*ethclient.Client)
	sharedMu      sync.RWMutex
)

// GetSharedClient returns a thread-safe cached *ethclient.Client for the given rpcURL.
// It is intended to be reused across the application's lifecycle, so callers should
// not close the returned client.
func GetSharedClient(rpcURL string) (*ethclient.Client, error) {
	sharedMu.RLock()
	c, exists := sharedClients[rpcURL]
	sharedMu.RUnlock()
	if exists {
		return c, nil
	}

	sharedMu.Lock()
	defer sharedMu.Unlock()
	// Double check
	if c, exists = sharedClients[rpcURL]; exists {
		return c, nil
	}

	client, err := ethclient.Dial(rpcURL)
	if err != nil {
		return nil, err
	}
	sharedClients[rpcURL] = client
	return client, nil
}
