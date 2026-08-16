package chain

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/ethereum/go-ethereum/ethclient"
	"github.com/ethereum/go-ethereum/rpc"
)

type RPCTransportConfig struct {
	Endpoints           []string
	MaxInFlight         int
	MaxRetries          int
	RetryBaseDelay      time.Duration
	CircuitOpenDuration time.Duration
	LatestBlockCacheTTL time.Duration
}

var (
	rpcTransportConfigMu sync.RWMutex
	rpcTransportSettings = normalizedRPCTransportConfig(RPCTransportConfig{})
)

func normalizedRPCTransportConfig(config RPCTransportConfig) RPCTransportConfig {
	if config.MaxInFlight <= 0 {
		config.MaxInFlight = 16
	}
	if config.MaxInFlight > 128 {
		config.MaxInFlight = 128
	}
	if config.MaxRetries < 0 {
		config.MaxRetries = 0
	}
	if config.MaxRetries > 5 {
		config.MaxRetries = 5
	}
	if config.RetryBaseDelay <= 0 {
		config.RetryBaseDelay = 200 * time.Millisecond
	}
	if config.CircuitOpenDuration <= 0 {
		config.CircuitOpenDuration = 15 * time.Second
	}
	if config.LatestBlockCacheTTL <= 0 {
		config.LatestBlockCacheTTL = 750 * time.Millisecond
	}
	return config
}

// ConfigureRPCTransport configures active/standby endpoints and process-level pressure limits.
// It must be called before the first shared client is created.
func ConfigureRPCTransport(config RPCTransportConfig) {
	config = normalizedRPCTransportConfig(config)
	rpcTransportConfigMu.Lock()
	rpcTransportSettings = config
	rpcTransportConfigMu.Unlock()
}

func currentRPCTransportConfig() RPCTransportConfig {
	rpcTransportConfigMu.RLock()
	defer rpcTransportConfigMu.RUnlock()
	config := rpcTransportSettings
	config.Endpoints = append([]string(nil), config.Endpoints...)
	return config
}

type rpcEndpointState struct {
	url                 *url.URL
	consecutiveFailures int
	openUntil           time.Time
}

type resilientRPCTransport struct {
	base      http.RoundTripper
	observer  *rpcObserver
	config    RPCTransportConfig
	semaphore chan struct{}

	mu        sync.Mutex
	endpoints []rpcEndpointState
}

func newResilientRPCTransport(endpoints []string, config RPCTransportConfig, observer *rpcObserver) (*resilientRPCTransport, error) {
	config = normalizedRPCTransportConfig(config)
	states := make([]rpcEndpointState, 0, len(endpoints))
	for _, raw := range endpoints {
		parsed, err := url.Parse(strings.TrimSpace(raw))
		if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
			continue
		}
		states = append(states, rpcEndpointState{url: parsed})
	}
	if len(states) == 0 {
		return nil, errors.New("no valid HTTP RPC endpoints are configured")
	}
	base := http.DefaultTransport.(*http.Transport).Clone()
	base.MaxIdleConns = config.MaxInFlight * len(states)
	base.MaxIdleConnsPerHost = config.MaxInFlight
	base.MaxConnsPerHost = config.MaxInFlight
	base.IdleConnTimeout = 90 * time.Second
	base.ResponseHeaderTimeout = 15 * time.Second
	base.ForceAttemptHTTP2 = true
	return &resilientRPCTransport{
		base: base, observer: observer, config: config,
		semaphore: make(chan struct{}, config.MaxInFlight), endpoints: states,
	}, nil
}

func (t *resilientRPCTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	if request == nil {
		return nil, errors.New("nil RPC request")
	}
	select {
	case t.semaphore <- struct{}{}:
		defer func() { <-t.semaphore }()
	case <-request.Context().Done():
		return nil, request.Context().Err()
	}

	body, err := readAndRestoreRequestBody(request)
	if err != nil {
		return nil, err
	}
	retryable := isRetryableRPCRequest(body)
	attempts := 1
	if retryable {
		attempts += t.config.MaxRetries
	}
	used := make(map[int]bool, len(t.endpoints))
	var lastResponse *http.Response
	var lastErr error
	for attempt := 0; attempt < attempts; attempt++ {
		endpointIndex := t.selectEndpoint(used)
		if endpointIndex < 0 {
			used = make(map[int]bool, len(t.endpoints))
			endpointIndex = t.selectEndpoint(used)
		}
		if endpointIndex < 0 {
			break
		}
		used[endpointIndex] = true
		endpoint := t.endpointURL(endpointIndex)
		attemptRequest := cloneRPCRequest(request, endpoint, body)
		transport := t.base
		if t.observer != nil && t.observer.config.Enabled {
			transport = &observedRPCTransport{base: t.base, endpoint: sanitizedRPCEndpoint(endpoint.String()), observer: t.observer}
		}
		response, transportErr := transport.RoundTrip(attemptRequest)
		retryFailure := isRetryableRPCFailure(response, transportErr)
		if !retryFailure {
			t.markEndpointSuccess(endpointIndex)
			return response, transportErr
		}
		t.markEndpointFailure(endpointIndex)
		lastResponse, lastErr = response, transportErr
		if attempt+1 >= attempts || request.Context().Err() != nil {
			return lastResponse, firstNonNilError(lastErr, request.Context().Err())
		}
		if response != nil && response.Body != nil {
			_, _ = io.Copy(io.Discard, response.Body)
			_ = response.Body.Close()
			lastResponse = nil
		}
		if err := waitRPCBackoff(request.Context(), t.config.RetryBaseDelay, attempt); err != nil {
			return nil, err
		}
	}
	if lastResponse != nil || lastErr != nil {
		return lastResponse, lastErr
	}
	return nil, errors.New("no RPC endpoint is available")
}

func (t *resilientRPCTransport) endpointURL(index int) *url.URL {
	t.mu.Lock()
	defer t.mu.Unlock()
	copyURL := *t.endpoints[index].url
	return &copyURL
}

func (t *resilientRPCTransport) selectEndpoint(used map[int]bool) int {
	t.mu.Lock()
	defer t.mu.Unlock()
	now := time.Now()
	for index := range t.endpoints {
		if !used[index] && !now.Before(t.endpoints[index].openUntil) {
			return index
		}
	}
	selected := -1
	for index := range t.endpoints {
		if used[index] {
			continue
		}
		if selected < 0 || t.endpoints[index].openUntil.Before(t.endpoints[selected].openUntil) {
			selected = index
		}
	}
	return selected
}

func (t *resilientRPCTransport) markEndpointSuccess(index int) {
	t.mu.Lock()
	t.endpoints[index].consecutiveFailures = 0
	t.endpoints[index].openUntil = time.Time{}
	t.mu.Unlock()
}

func (t *resilientRPCTransport) markEndpointFailure(index int) {
	t.mu.Lock()
	state := &t.endpoints[index]
	state.consecutiveFailures++
	multiplier := 1 << minInt(state.consecutiveFailures-1, 3)
	state.openUntil = time.Now().Add(time.Duration(multiplier) * t.config.CircuitOpenDuration)
	t.mu.Unlock()
}

func cloneRPCRequest(request *http.Request, endpoint *url.URL, body []byte) *http.Request {
	clone := request.Clone(request.Context())
	clone.URL = endpoint
	clone.Host = ""
	clone.RequestURI = ""
	clone.Body = io.NopCloser(bytes.NewReader(body))
	clone.ContentLength = int64(len(body))
	clone.GetBody = func() (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader(body)), nil
	}
	return clone
}

func isRetryableRPCRequest(body []byte) bool {
	methods, _ := parseRPCRequest(body)
	if len(methods) == 0 {
		return false
	}
	for method := range methods {
		method = strings.ToLower(strings.TrimSpace(method))
		if method == "" || method == "unknown" || method == "eth_sendrawtransaction" || method == "eth_sendtransaction" || strings.HasPrefix(method, "personal_") || strings.HasPrefix(method, "wallet_") {
			return false
		}
	}
	return true
}

func isRetryableRPCFailure(response *http.Response, transportErr error) bool {
	if transportErr != nil {
		return true
	}
	if response == nil {
		return true
	}
	switch response.StatusCode {
	case http.StatusBadRequest, http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound,
		http.StatusRequestTimeout, http.StatusTooEarly, http.StatusTooManyRequests,
		http.StatusInternalServerError, http.StatusBadGateway, http.StatusServiceUnavailable, http.StatusGatewayTimeout:
		return true
	}
	if response.Body == nil || response.StatusCode < 200 || response.StatusCode >= 300 {
		return false
	}
	body, err := io.ReadAll(response.Body)
	_ = response.Body.Close()
	response.Body = io.NopCloser(bytes.NewReader(body))
	if err != nil {
		return true
	}
	text := strings.ToLower(string(body))
	if !strings.Contains(text, `"error"`) {
		return false
	}
	for _, marker := range []string{"rate limit", "too many requests", "request limit", "limit exceeded", "quota exceeded", "capacity exceeded", "temporarily unavailable"} {
		if strings.Contains(text, marker) {
			return true
		}
	}
	return false
}

func waitRPCBackoff(ctx context.Context, base time.Duration, attempt int) error {
	if base <= 0 {
		return nil
	}
	delay := base * time.Duration(1<<minInt(attempt, 4))
	if jitterRange := delay / 4; jitterRange > 0 {
		delay += time.Duration(time.Now().UnixNano() % int64(jitterRange+1))
	}
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

func firstNonNilError(values ...error) error {
	for _, value := range values {
		if value != nil {
			return value
		}
	}
	return nil
}

func minInt(left, right int) int {
	if left < right {
		return left
	}
	return right
}

func configuredRPCEndpoints(primary string, configured []string) []string {
	seen := make(map[string]bool, len(configured)+1)
	result := make([]string, 0, len(configured)+1)
	for _, candidate := range append([]string{primary}, configured...) {
		candidate = strings.TrimSpace(candidate)
		parsed, err := url.Parse(candidate)
		if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
			continue
		}
		key := parsed.String()
		if seen[key] {
			continue
		}
		seen[key] = true
		result = append(result, key)
	}
	return result
}

func dialObservedEthClient(ctx context.Context, rpcURL string, expectedChainID *big.Int) (*ethclient.Client, error) {
	config := currentRPCTransportConfig()
	endpoints := configuredRPCEndpoints(rpcURL, config.Endpoints)
	if expectedChainID != nil && expectedChainID.Sign() > 0 {
		validated := validateRPCEndpoints(ctx, endpoints, expectedChainID)
		if len(validated) == 0 {
			return nil, fmt.Errorf("no configured RPC endpoint reports chain id %s", expectedChainID.String())
		}
		endpoints = validated
	}
	transport, err := newResilientRPCTransport(endpoints, config, currentRPCObserver())
	if err != nil {
		return nil, err
	}
	httpClient := &http.Client{Transport: transport}
	rpcClient, err := rpc.DialOptions(ctx, endpoints[0], rpc.WithHTTPClient(httpClient))
	if err != nil {
		return nil, err
	}
	return ethclient.NewClient(rpcClient), nil
}

func validateRPCEndpoints(ctx context.Context, endpoints []string, expectedChainID *big.Int) []string {
	valid := make([]bool, len(endpoints))
	var wg sync.WaitGroup
	for index, endpoint := range endpoints {
		index, endpoint := index, endpoint
		wg.Add(1)
		go func() {
			defer wg.Done()
			checkCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			defer cancel()
			client, err := dialSingleObservedEthClient(checkCtx, endpoint)
			if err != nil {
				return
			}
			defer client.Close()
			actual, err := client.ChainID(checkCtx)
			valid[index] = err == nil && actual.Cmp(expectedChainID) == 0
		}()
	}
	wg.Wait()
	result := make([]string, 0, len(endpoints))
	for index, endpoint := range endpoints {
		if valid[index] {
			result = append(result, endpoint)
		}
	}
	return result
}

func dialSingleObservedEthClient(ctx context.Context, endpoint string) (*ethclient.Client, error) {
	transport := http.RoundTripper(http.DefaultTransport)
	observer := currentRPCObserver()
	if observer != nil && observer.config.Enabled {
		transport = &observedRPCTransport{base: transport, endpoint: sanitizedRPCEndpoint(endpoint), observer: observer}
	}
	rpcClient, err := rpc.DialOptions(ctx, endpoint, rpc.WithHTTPClient(&http.Client{Transport: transport}))
	if err != nil {
		return nil, err
	}
	return ethclient.NewClient(rpcClient), nil
}
