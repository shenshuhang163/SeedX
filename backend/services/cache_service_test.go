package services

import (
	"testing"
	"time"
)

func TestCacheService_SetAndGet(t *testing.T) {
	cache := NewCacheService()

	// Test set and get
	cache.Set("key1", "value1", 1*time.Second)
	val, ok := cache.Get("key1")
	if !ok {
		t.Error("Expected to find key1")
	}
	if val != "value1" {
		t.Errorf("Expected value1, got %v", val)
	}

	// Test non-existent key
	_, ok = cache.Get("nonexistent")
	if ok {
		t.Error("Expected not to find nonexistent key")
	}
}

func TestCacheService_Expiration(t *testing.T) {
	cache := NewCacheService()

	// Set with very short TTL
	cache.Set("key1", "value1", 10*time.Millisecond)
	time.Sleep(20 * time.Millisecond)

	_, ok := cache.Get("key1")
	if ok {
		t.Error("Expected key1 to be expired")
	}
	if cache.Size() != 0 {
		t.Fatalf("expired entry was not removed")
	}
}

func TestCacheService_Delete(t *testing.T) {
	cache := NewCacheService()

	cache.Set("key1", "value1", 1*time.Second)
	cache.Delete("key1")

	_, ok := cache.Get("key1")
	if ok {
		t.Error("Expected key1 to be deleted")
	}
}

func TestCacheService_Clear(t *testing.T) {
	cache := NewCacheService()

	cache.Set("key1", "value1", 1*time.Second)
	cache.Set("key2", "value2", 1*time.Second)
	cache.Clear()

	if cache.Size() != 0 {
		t.Errorf("Expected cache size 0, got %d", cache.Size())
	}
}

func TestCacheService_Size(t *testing.T) {
	cache := NewCacheService()

	if cache.Size() != 0 {
		t.Errorf("Expected initial size 0, got %d", cache.Size())
	}

	cache.Set("key1", "value1", 1*time.Second)
	cache.Set("key2", "value2", 1*time.Second)

	if cache.Size() != 2 {
		t.Errorf("Expected size 2, got %d", cache.Size())
	}
}

func TestCacheService_Overwrite(t *testing.T) {
	cache := NewCacheService()

	cache.Set("key1", "value1", 1*time.Second)
	cache.Set("key1", "value2", 1*time.Second)

	val, ok := cache.Get("key1")
	if !ok {
		t.Error("Expected to find key1")
	}
	if val != "value2" {
		t.Errorf("Expected value2, got %v", val)
	}
}

func TestCacheService_BoundsHighCardinalityKeys(t *testing.T) {
	cache := NewCacheService()
	cache.maxItems = 2
	cache.Set("oldest", 1, time.Minute)
	time.Sleep(time.Millisecond)
	cache.Set("second", 2, time.Minute)
	time.Sleep(time.Millisecond)
	cache.Set("newest", 3, time.Minute)
	if cache.Size() != 2 {
		t.Fatalf("cache size=%d, want 2", cache.Size())
	}
	if _, ok := cache.Get("oldest"); ok {
		t.Fatal("oldest entry was not evicted")
	}
}
