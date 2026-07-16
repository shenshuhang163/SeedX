package services

import (
	"log"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"

	"seedx-launchpad/backend/chain"
)

// ConfigureBSCObservability applies the process-wide BSC RPC observation settings.
func ConfigureBSCObservability(logger *log.Logger) {
	enabled, err := web.AppConfig.Bool("bsc_rpc_observability_enabled")
	if err != nil {
		enabled = true
	}
	logEachCall, err := web.AppConfig.Bool("bsc_rpc_log_each_call")
	if err != nil {
		logEachCall = false
	}
	intervalSeconds, err := web.AppConfig.Int("bsc_rpc_summary_interval_seconds")
	if err != nil || intervalSeconds <= 0 {
		intervalSeconds = 60
	}
	slowThresholdMS, err := web.AppConfig.Int("bsc_rpc_slow_threshold_ms")
	if err != nil || slowThresholdMS <= 0 {
		slowThresholdMS = 1000
	}
	highQPSWarning, err := web.AppConfig.Float("bsc_rpc_high_qps_warning")
	if err != nil || highQPSWarning <= 0 {
		highQPSWarning = 100
	}
	chain.ConfigureRPCObserver(chain.RPCObserverConfig{
		Enabled:         enabled,
		LogEachCall:     logEachCall,
		SummaryInterval: time.Duration(intervalSeconds) * time.Second,
		SlowThreshold:   time.Duration(slowThresholdMS) * time.Millisecond,
		HighQPSWarning:  highQPSWarning,
		Logger:          logger,
	})
	maxInFlight, err := web.AppConfig.Int("bsc_rpc_max_in_flight")
	if err != nil || maxInFlight <= 0 {
		maxInFlight = 16
	}
	maxRetries, err := web.AppConfig.Int("bsc_rpc_max_retries")
	if err != nil || maxRetries < 0 {
		maxRetries = 2
	}
	retryBaseMS, err := web.AppConfig.Int("bsc_rpc_retry_base_ms")
	if err != nil || retryBaseMS <= 0 {
		retryBaseMS = 200
	}
	circuitSeconds, err := web.AppConfig.Int("bsc_rpc_circuit_open_seconds")
	if err != nil || circuitSeconds <= 0 {
		circuitSeconds = 15
	}
	latestBlockCacheMS, err := web.AppConfig.Int("bsc_rpc_latest_block_cache_ms")
	if err != nil || latestBlockCacheMS <= 0 {
		latestBlockCacheMS = 750
	}
	endpoints := strings.Split(web.AppConfig.DefaultString("chain_rpc_urls", ""), ",")
	chain.ConfigureRPCTransport(chain.RPCTransportConfig{
		Endpoints:           endpoints,
		MaxInFlight:         maxInFlight,
		MaxRetries:          maxRetries,
		RetryBaseDelay:      time.Duration(retryBaseMS) * time.Millisecond,
		CircuitOpenDuration: time.Duration(circuitSeconds) * time.Second,
		LatestBlockCacheTTL: time.Duration(latestBlockCacheMS) * time.Millisecond,
	})
	if logger != nil {
		endpointCount := 0
		for _, endpoint := range endpoints {
			if strings.TrimSpace(endpoint) != "" {
				endpointCount++
			}
		}
		logger.Printf("[bsc-rpc-transport] configured_endpoints=%d max_in_flight=%d max_retries=%d retry_base_ms=%d circuit_open_seconds=%d latest_block_cache_ms=%d",
			endpointCount, maxInFlight, maxRetries, retryBaseMS, circuitSeconds, latestBlockCacheMS)
	}
}
