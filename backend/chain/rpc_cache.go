package chain

import (
	"sync"
	"time"
)

type ttlCacheEntry[T any] struct {
	value     T
	expiresAt time.Time
	storedAt  time.Time
}

// boundedTTLCache keeps hot RPC snapshots bounded without a cleanup goroutine.
type boundedTTLCache[T any] struct {
	mu         sync.Mutex
	entries    map[string]ttlCacheEntry[T]
	maxEntries int
}

func newBoundedTTLCache[T any](maxEntries int) *boundedTTLCache[T] {
	if maxEntries <= 0 {
		maxEntries = 1
	}
	return &boundedTTLCache[T]{entries: make(map[string]ttlCacheEntry[T]), maxEntries: maxEntries}
}

func (c *boundedTTLCache[T]) get(key string) (T, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.entries[key]
	if !ok {
		var zero T
		return zero, false
	}
	if time.Now().After(entry.expiresAt) {
		delete(c.entries, key)
		var zero T
		return zero, false
	}
	return entry.value, true
}

func (c *boundedTTLCache[T]) set(key string, value T, ttl time.Duration) {
	if ttl <= 0 {
		return
	}
	now := time.Now()
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.entries) >= c.maxEntries {
		oldestKey := ""
		oldestAt := now
		for candidate, entry := range c.entries {
			if now.After(entry.expiresAt) {
				delete(c.entries, candidate)
				continue
			}
			if oldestKey == "" || entry.storedAt.Before(oldestAt) {
				oldestKey = candidate
				oldestAt = entry.storedAt
			}
		}
		if len(c.entries) >= c.maxEntries && oldestKey != "" {
			delete(c.entries, oldestKey)
		}
	}
	c.entries[key] = ttlCacheEntry[T]{value: value, storedAt: now, expiresAt: now.Add(ttl)}
}
