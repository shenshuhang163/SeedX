package services

import (
	"sync"
	"time"
)

// CacheItem represents a cached item
type CacheItem struct {
	Value     interface{}
	ExpiresAt time.Time
	StoredAt  time.Time
}

// CacheService in-memory cache service
type CacheService struct {
	items    map[string]*CacheItem
	mu       sync.RWMutex
	maxItems int
}

// NewCacheService creates a new cache service
func NewCacheService() *CacheService {
	cache := &CacheService{
		items:    make(map[string]*CacheItem),
		maxItems: 10000,
	}
	// Start cleanup goroutine
	go cache.cleanup()
	return cache
}

// Get retrieves a value from cache
func (c *CacheService) Get(key string) (interface{}, bool) {
	c.mu.RLock()
	item, exists := c.items[key]
	if !exists {
		c.mu.RUnlock()
		return nil, false
	}
	expired := time.Now().After(item.ExpiresAt)
	value := item.Value
	c.mu.RUnlock()
	if expired {
		c.mu.Lock()
		if current, ok := c.items[key]; ok && time.Now().After(current.ExpiresAt) {
			delete(c.items, key)
		}
		c.mu.Unlock()
		return nil, false
	}
	return value, true
}

// Set stores a value in cache with TTL
func (c *CacheService) Set(key string, value interface{}, ttl time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	now := time.Now()
	if c.maxItems > 0 && len(c.items) >= c.maxItems {
		oldestKey := ""
		oldestAt := now
		for candidate, item := range c.items {
			if now.After(item.ExpiresAt) {
				delete(c.items, candidate)
				continue
			}
			if oldestKey == "" || item.StoredAt.Before(oldestAt) {
				oldestKey = candidate
				oldestAt = item.StoredAt
			}
		}
		if len(c.items) >= c.maxItems && oldestKey != "" {
			delete(c.items, oldestKey)
		}
	}
	c.items[key] = &CacheItem{
		Value:     value,
		ExpiresAt: now.Add(ttl),
		StoredAt:  now,
	}
}

// Delete removes a value from cache
func (c *CacheService) Delete(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()

	delete(c.items, key)
}

// Clear removes all values from cache
func (c *CacheService) Clear() {
	c.mu.Lock()
	defer c.mu.Unlock()

	c.items = make(map[string]*CacheItem)
}

// Size returns the number of items in cache
func (c *CacheService) Size() int {
	c.mu.RLock()
	defer c.mu.RUnlock()

	return len(c.items)
}

// cleanup removes expired items
func (c *CacheService) cleanup() {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()

	for range ticker.C {
		c.mu.Lock()
		now := time.Now()
		for key, item := range c.items {
			if now.After(item.ExpiresAt) {
				delete(c.items, key)
			}
		}
		c.mu.Unlock()
	}
}

// Global cache instance
var GlobalCache = NewCacheService()

// Cache TTL constants
const (
	CacheTTLShort  = 30 * time.Second // For frequently changing data
	CacheTTLMedium = 5 * time.Minute  // For moderately changing data
	CacheTTLLong   = 30 * time.Minute // For rarely changing data
	CacheTTLHour   = 1 * time.Hour    // For static data
)

// Cache key constants
const (
	CacheKeyProjects       = "projects:list"
	CacheKeyProjectDetail  = "project:detail:"
	CacheKeyProjectMetrics = "project:metrics:"
	CacheKeyPublicConfig   = "config:public"
	CacheKeyKlineData      = "kline:"
	CacheKeyUserPortfolio  = "user:portfolio:"
)
