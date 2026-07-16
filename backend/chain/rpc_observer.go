package chain

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/ethereum/go-ethereum/ethclient"
)

// RPCObserverConfig controls BSC JSON-RPC call logging and periodic analysis.
type RPCObserverConfig struct {
	Enabled         bool
	LogEachCall     bool
	SummaryInterval time.Duration
	SlowThreshold   time.Duration
	HighQPSWarning  float64
	Logger          *log.Logger
}

// RPCMethodSnapshot is the aggregated view for one JSON-RPC method.
type RPCMethodSnapshot struct {
	Calls        int64   `json:"calls"`
	Errors       int64   `json:"errors"`
	ErrorRatePct float64 `json:"errorRatePct"`
	AvgLatencyMS float64 `json:"avgLatencyMs"`
	P95LatencyMS int64   `json:"p95LatencyMs"`
}

// RPCCallerSnapshot is the aggregated view for one Go call site.
type RPCCallerSnapshot struct {
	Posts        int64   `json:"posts"`
	Methods      int64   `json:"methods"`
	Errors       int64   `json:"errors"`
	ErrorRatePct float64 `json:"errorRatePct"`
}

type RPCEndpointSnapshot struct {
	Posts        int64   `json:"posts"`
	Errors       int64   `json:"errors"`
	ErrorRatePct float64 `json:"errorRatePct"`
}

// RPCObserverSnapshot is safe to expose through the application metrics endpoint.
type RPCObserverSnapshot struct {
	Enabled          bool                           `json:"enabled"`
	WindowStartedAt  string                         `json:"windowStartedAt,omitempty"`
	WindowSeconds    float64                        `json:"windowSeconds"`
	HTTPPosts        int64                          `json:"httpPosts"`
	JSONRPCMethods   int64                          `json:"jsonRpcMethods"`
	FailedPosts      int64                          `json:"failedPosts"`
	JSONRPCErrors    int64                          `json:"jsonRpcErrors"`
	ErrorRatePct     float64                        `json:"errorRatePct"`
	PostsPerSecond   float64                        `json:"postsPerSecond"`
	MethodsPerSecond float64                        `json:"methodsPerSecond"`
	AvgBatchSize     float64                        `json:"avgBatchSize"`
	AvgLatencyMS     float64                        `json:"avgLatencyMs"`
	P50LatencyMS     int64                          `json:"p50LatencyMs"`
	P95LatencyMS     int64                          `json:"p95LatencyMs"`
	P99LatencyMS     int64                          `json:"p99LatencyMs"`
	MaxLatencyMS     int64                          `json:"maxLatencyMs"`
	RequestBytes     int64                          `json:"requestBytes"`
	ResponseBytes    int64                          `json:"responseBytes"`
	Methods          map[string]RPCMethodSnapshot   `json:"methods"`
	Callers          map[string]RPCCallerSnapshot   `json:"callers"`
	Endpoints        map[string]RPCEndpointSnapshot `json:"endpoints"`
	Multicall        RPCMulticallSnapshot           `json:"multicall"`
	Analysis         []string                       `json:"analysis"`
}

type rpcAggregate struct {
	calls       int64
	errors      int64
	latenciesMS []int64
}

type rpcCallerAggregate struct {
	posts   int64
	methods int64
	errors  int64
}

type rpcEndpointAggregate struct {
	posts  int64
	errors int64
}

type rpcWindow struct {
	startedAt     time.Time
	httpPosts     int64
	methods       int64
	failedPosts   int64
	rpcErrors     int64
	requestBytes  int64
	responseBytes int64
	latenciesMS   []int64
	byMethod      map[string]*rpcAggregate
	byCaller      map[string]*rpcCallerAggregate
	byEndpoint    map[string]*rpcEndpointAggregate
}

type rpcCallRecord struct {
	endpoint        string
	caller          string
	methodCounts    map[string]int64
	methodErrors    map[string]int64
	rpcErrorDetails []string
	duration        time.Duration
	httpStatus      int
	transportErr    error
	requestBytes    int64
	responseBytes   int64
}

type rpcObserver struct {
	mu     sync.Mutex
	config RPCObserverConfig
	window rpcWindow
	last   RPCObserverSnapshot
	stop   chan struct{}
}

var (
	globalRPCObserverMu sync.RWMutex
	globalRPCObserver   = newRPCObserver(RPCObserverConfig{})
)

func newRPCWindow(now time.Time) rpcWindow {
	return rpcWindow{
		startedAt:  now,
		byMethod:   make(map[string]*rpcAggregate),
		byCaller:   make(map[string]*rpcCallerAggregate),
		byEndpoint: make(map[string]*rpcEndpointAggregate),
	}
}

func newRPCObserver(config RPCObserverConfig) *rpcObserver {
	if config.SummaryInterval <= 0 {
		config.SummaryInterval = time.Minute
	}
	if config.SlowThreshold <= 0 {
		config.SlowThreshold = time.Second
	}
	if config.HighQPSWarning <= 0 {
		config.HighQPSWarning = 100
	}
	if config.Logger == nil {
		config.Logger = log.Default()
	}
	return &rpcObserver{config: config, window: newRPCWindow(time.Now()), stop: make(chan struct{})}
}

// ConfigureRPCObserver replaces the process-wide observer configuration.
func ConfigureRPCObserver(config RPCObserverConfig) {
	observer := newRPCObserver(config)
	_ = rpcMulticallSnapshot(true)
	globalRPCObserverMu.Lock()
	previous := globalRPCObserver
	globalRPCObserver = observer
	globalRPCObserverMu.Unlock()
	if previous != nil {
		close(previous.stop)
	}
	if config.Enabled {
		go observer.run()
		observer.config.Logger.Printf("[bsc-rpc-observer] enabled interval=%s log_each_call=%t slow_threshold=%s high_qps_warning=%.2f",
			observer.config.SummaryInterval, observer.config.LogEachCall, observer.config.SlowThreshold, observer.config.HighQPSWarning)
	}
}

func currentRPCObserver() *rpcObserver {
	globalRPCObserverMu.RLock()
	defer globalRPCObserverMu.RUnlock()
	return globalRPCObserver
}

// GetRPCObserverSnapshot returns the current, not-yet-reset observation window.
func GetRPCObserverSnapshot() RPCObserverSnapshot {
	observer := currentRPCObserver()
	if observer == nil || !observer.config.Enabled {
		return RPCObserverSnapshot{Enabled: false}
	}
	observer.mu.Lock()
	defer observer.mu.Unlock()
	return observer.snapshotLocked(time.Now(), false)
}

// DialObservedEthClient creates an ethclient whose HTTP transport records every BSC JSON-RPC request.
func DialObservedEthClient(ctx context.Context, rpcURL string) (*ethclient.Client, error) {
	if !isHTTPRPCURL(rpcURL) {
		return ethclient.DialContext(ctx, rpcURL)
	}
	return dialObservedEthClient(ctx, rpcURL, nil)
}

type observedRPCTransport struct {
	base     http.RoundTripper
	endpoint string
	observer *rpcObserver
}

func (t *observedRPCTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	started := time.Now()
	caller := detectRPCCaller()
	requestBody, readErr := readAndRestoreRequestBody(request)
	methodCounts, requestIDs := parseRPCRequest(requestBody)
	if readErr != nil && len(methodCounts) == 0 {
		methodCounts = map[string]int64{"unknown": 1}
	}

	response, transportErr := t.base.RoundTrip(request)
	record := rpcCallRecord{
		endpoint:     t.endpoint,
		caller:       caller,
		methodCounts: methodCounts,
		duration:     time.Since(started),
		transportErr: transportErr,
		requestBytes: int64(len(requestBody)),
	}
	if response != nil {
		record.httpStatus = response.StatusCode
		responseBody, err := io.ReadAll(response.Body)
		_ = response.Body.Close()
		response.Body = io.NopCloser(bytes.NewReader(responseBody))
		record.responseBytes = int64(len(responseBody))
		if err != nil && record.transportErr == nil {
			record.transportErr = err
		}
		record.methodErrors, record.rpcErrorDetails = parseRPCResponseErrors(responseBody, requestIDs)
	}
	if t.observer != nil {
		t.observer.record(record)
	}
	return response, transportErr
}

func (o *rpcObserver) run() {
	ticker := time.NewTicker(o.config.SummaryInterval)
	defer ticker.Stop()
	for {
		select {
		case now := <-ticker.C:
			o.flush(now)
		case <-o.stop:
			return
		}
	}
}

func (o *rpcObserver) record(record rpcCallRecord) {
	logicalCalls := sumCounts(record.methodCounts)
	if (record.transportErr != nil || record.httpStatus >= 400) && sumCounts(record.methodErrors) == 0 {
		record.methodErrors = make(map[string]int64, len(record.methodCounts))
		for method, count := range record.methodCounts {
			record.methodErrors[method] = count
		}
	}
	logicalErrors := sumCounts(record.methodErrors)
	postFailed := record.transportErr != nil || record.httpStatus >= 400 || logicalErrors > 0
	durationMS := record.duration.Milliseconds()

	o.mu.Lock()
	o.window.httpPosts++
	o.window.methods += logicalCalls
	o.window.requestBytes += record.requestBytes
	o.window.responseBytes += record.responseBytes
	o.window.latenciesMS = append(o.window.latenciesMS, durationMS)
	if postFailed {
		o.window.failedPosts++
	}
	o.window.rpcErrors += logicalErrors
	for method, count := range record.methodCounts {
		agg := o.window.byMethod[method]
		if agg == nil {
			agg = &rpcAggregate{}
			o.window.byMethod[method] = agg
		}
		agg.calls += count
		agg.errors += record.methodErrors[method]
		for i := int64(0); i < count; i++ {
			agg.latenciesMS = append(agg.latenciesMS, durationMS)
		}
	}
	callerAgg := o.window.byCaller[record.caller]
	if callerAgg == nil {
		callerAgg = &rpcCallerAggregate{}
		o.window.byCaller[record.caller] = callerAgg
	}
	callerAgg.posts++
	callerAgg.methods += logicalCalls
	if postFailed {
		callerAgg.errors++
	}
	endpointAgg := o.window.byEndpoint[record.endpoint]
	if endpointAgg == nil {
		endpointAgg = &rpcEndpointAggregate{}
		o.window.byEndpoint[record.endpoint] = endpointAgg
	}
	endpointAgg.posts++
	if postFailed {
		endpointAgg.errors++
	}
	o.mu.Unlock()

	if o.config.LogEachCall {
		errText := ""
		if record.transportErr != nil {
			errText = compactLogValue(record.transportErr.Error())
		}
		o.config.Logger.Printf("[bsc-rpc-call] endpoint=%s caller=%s methods=%s batch_size=%d duration_ms=%d http_status=%d rpc_errors=%d success=%t request_bytes=%d response_bytes=%d rpc_error_details=%q error=%q",
			record.endpoint, record.caller, formatCounts(record.methodCounts), logicalCalls, durationMS, record.httpStatus,
			logicalErrors, !postFailed, record.requestBytes, record.responseBytes, strings.Join(record.rpcErrorDetails, ";"), errText)
	}
}

func (o *rpcObserver) flush(now time.Time) {
	o.mu.Lock()
	snapshot := o.snapshotLocked(now, true)
	o.last = snapshot
	o.window = newRPCWindow(now)
	o.mu.Unlock()
	if snapshot.HTTPPosts == 0 {
		return
	}
	o.config.Logger.Printf("[bsc-rpc-summary] window_seconds=%.1f posts=%d methods=%d posts_per_second=%.3f methods_per_second=%.3f failed_posts=%d rpc_errors=%d error_rate_pct=%.2f avg_batch=%.2f latency_ms_avg=%.1f p50=%d p95=%d p99=%d max=%d request_bytes=%d response_bytes=%d",
		snapshot.WindowSeconds, snapshot.HTTPPosts, snapshot.JSONRPCMethods, snapshot.PostsPerSecond,
		snapshot.MethodsPerSecond, snapshot.FailedPosts, snapshot.JSONRPCErrors, snapshot.ErrorRatePct,
		snapshot.AvgBatchSize, snapshot.AvgLatencyMS, snapshot.P50LatencyMS, snapshot.P95LatencyMS,
		snapshot.P99LatencyMS, snapshot.MaxLatencyMS, snapshot.RequestBytes, snapshot.ResponseBytes)
	logTopMethods(o.config.Logger, snapshot.Methods, 10)
	logTopCallers(o.config.Logger, snapshot.Callers, 10)
	logRPCEndpoints(o.config.Logger, snapshot.Endpoints)
	if snapshot.Multicall.EligibleBatches > 0 {
		o.config.Logger.Printf("[bsc-rpc-multicall] eligible_batches=%d aggregated_batches=%d aggregated_calls=%d estimated_methods_saved=%d fallback_batches=%d aggregate_errors=%d subcall_errors=%d",
			snapshot.Multicall.EligibleBatches, snapshot.Multicall.AggregatedBatches, snapshot.Multicall.AggregatedCalls,
			snapshot.Multicall.EstimatedMethodsSaved, snapshot.Multicall.FallbackBatches,
			snapshot.Multicall.AggregateErrors, snapshot.Multicall.SubcallErrors)
	}
	for _, finding := range snapshot.Analysis {
		o.config.Logger.Printf("[bsc-rpc-analysis] %s", finding)
	}
}

func (o *rpcObserver) snapshotLocked(now time.Time, intervalSummary bool) RPCObserverSnapshot {
	windowSeconds := now.Sub(o.window.startedAt).Seconds()
	if windowSeconds <= 0 {
		windowSeconds = 1
	}
	snapshot := RPCObserverSnapshot{
		Enabled:         o.config.Enabled,
		WindowStartedAt: o.window.startedAt.Format(time.RFC3339),
		WindowSeconds:   windowSeconds,
		HTTPPosts:       o.window.httpPosts,
		JSONRPCMethods:  o.window.methods,
		FailedPosts:     o.window.failedPosts,
		JSONRPCErrors:   o.window.rpcErrors,
		RequestBytes:    o.window.requestBytes,
		ResponseBytes:   o.window.responseBytes,
		Methods:         make(map[string]RPCMethodSnapshot, len(o.window.byMethod)),
		Callers:         make(map[string]RPCCallerSnapshot, len(o.window.byCaller)),
		Endpoints:       make(map[string]RPCEndpointSnapshot, len(o.window.byEndpoint)),
		Multicall:       rpcMulticallSnapshot(intervalSummary),
	}
	if snapshot.HTTPPosts > 0 {
		snapshot.PostsPerSecond = float64(snapshot.HTTPPosts) / windowSeconds
		snapshot.AvgBatchSize = float64(snapshot.JSONRPCMethods) / float64(snapshot.HTTPPosts)
		snapshot.ErrorRatePct = float64(snapshot.FailedPosts) / float64(snapshot.HTTPPosts) * 100
	}
	if len(o.window.latenciesMS) > 0 {
		snapshot.AvgLatencyMS = average(o.window.latenciesMS)
		snapshot.P50LatencyMS = percentile(o.window.latenciesMS, 50)
		snapshot.P95LatencyMS = percentile(o.window.latenciesMS, 95)
		snapshot.P99LatencyMS = percentile(o.window.latenciesMS, 99)
		snapshot.MaxLatencyMS = percentile(o.window.latenciesMS, 100)
	}
	snapshot.MethodsPerSecond = float64(snapshot.JSONRPCMethods) / windowSeconds
	for method, agg := range o.window.byMethod {
		item := RPCMethodSnapshot{Calls: agg.calls, Errors: agg.errors, AvgLatencyMS: average(agg.latenciesMS), P95LatencyMS: percentile(agg.latenciesMS, 95)}
		if agg.calls > 0 {
			item.ErrorRatePct = float64(agg.errors) / float64(agg.calls) * 100
		}
		snapshot.Methods[method] = item
	}
	for caller, agg := range o.window.byCaller {
		item := RPCCallerSnapshot{Posts: agg.posts, Methods: agg.methods, Errors: agg.errors}
		if agg.posts > 0 {
			item.ErrorRatePct = float64(agg.errors) / float64(agg.posts) * 100
		}
		snapshot.Callers[caller] = item
	}
	for endpoint, agg := range o.window.byEndpoint {
		item := RPCEndpointSnapshot{Posts: agg.posts, Errors: agg.errors}
		if agg.posts > 0 {
			item.ErrorRatePct = float64(agg.errors) / float64(agg.posts) * 100
		}
		snapshot.Endpoints[endpoint] = item
	}
	snapshot.Analysis = analyzeRPCSnapshot(snapshot, o.config, intervalSummary)
	return snapshot
}

func analyzeRPCSnapshot(snapshot RPCObserverSnapshot, config RPCObserverConfig, intervalSummary bool) []string {
	if snapshot.HTTPPosts == 0 {
		return []string{"severity=info finding=no_calls"}
	}
	findings := make([]string, 0, 5)
	if snapshot.Multicall.AggregateErrors > 0 {
		findings = append(findings, fmt.Sprintf("severity=warning finding=multicall_fallback aggregate_errors=%d fallback_batches=%d", snapshot.Multicall.AggregateErrors, snapshot.Multicall.FallbackBatches))
	}
	if snapshot.ErrorRatePct >= 20 {
		findings = append(findings, fmt.Sprintf("severity=critical finding=high_error_rate value=%.2f%% threshold=20%%", snapshot.ErrorRatePct))
	} else if snapshot.ErrorRatePct >= 5 {
		findings = append(findings, fmt.Sprintf("severity=warning finding=elevated_error_rate value=%.2f%% threshold=5%%", snapshot.ErrorRatePct))
	}
	if time.Duration(snapshot.P95LatencyMS)*time.Millisecond >= config.SlowThreshold {
		findings = append(findings, fmt.Sprintf("severity=warning finding=slow_p95 value_ms=%d threshold_ms=%d", snapshot.P95LatencyMS, config.SlowThreshold.Milliseconds()))
	}
	if snapshot.PostsPerSecond >= config.HighQPSWarning {
		findings = append(findings, fmt.Sprintf("severity=warning finding=high_post_qps value=%.2f threshold=%.2f", snapshot.PostsPerSecond, config.HighQPSWarning))
	}
	if method, share := dominantMethod(snapshot); share >= 70 {
		findings = append(findings, fmt.Sprintf("severity=info finding=method_concentration method=%s share=%.2f%%", method, share))
	}
	if len(findings) == 0 && intervalSummary {
		findings = append(findings, "severity=info finding=healthy_window")
	}
	return findings
}

func dominantMethod(snapshot RPCObserverSnapshot) (string, float64) {
	if snapshot.JSONRPCMethods == 0 {
		return "", 0
	}
	method := ""
	var calls int64
	for name, item := range snapshot.Methods {
		if item.Calls > calls {
			method, calls = name, item.Calls
		}
	}
	return method, float64(calls) / float64(snapshot.JSONRPCMethods) * 100
}

func logTopMethods(logger *log.Logger, methods map[string]RPCMethodSnapshot, limit int) {
	type pair struct {
		name string
		item RPCMethodSnapshot
	}
	items := make([]pair, 0, len(methods))
	for name, item := range methods {
		items = append(items, pair{name, item})
	}
	sort.Slice(items, func(i, j int) bool { return items[i].item.Calls > items[j].item.Calls })
	if len(items) > limit {
		items = items[:limit]
	}
	for _, item := range items {
		logger.Printf("[bsc-rpc-method] method=%s calls=%d errors=%d error_rate_pct=%.2f avg_latency_ms=%.1f p95_latency_ms=%d",
			item.name, item.item.Calls, item.item.Errors, item.item.ErrorRatePct, item.item.AvgLatencyMS, item.item.P95LatencyMS)
	}
}

func logTopCallers(logger *log.Logger, callers map[string]RPCCallerSnapshot, limit int) {
	type pair struct {
		name string
		item RPCCallerSnapshot
	}
	items := make([]pair, 0, len(callers))
	for name, item := range callers {
		items = append(items, pair{name, item})
	}
	sort.Slice(items, func(i, j int) bool { return items[i].item.Methods > items[j].item.Methods })
	if len(items) > limit {
		items = items[:limit]
	}
	for _, item := range items {
		logger.Printf("[bsc-rpc-caller] caller=%s posts=%d methods=%d errors=%d error_rate_pct=%.2f",
			item.name, item.item.Posts, item.item.Methods, item.item.Errors, item.item.ErrorRatePct)
	}
}

func logRPCEndpoints(logger *log.Logger, endpoints map[string]RPCEndpointSnapshot) {
	keys := make([]string, 0, len(endpoints))
	for endpoint := range endpoints {
		keys = append(keys, endpoint)
	}
	sort.Strings(keys)
	for _, endpoint := range keys {
		item := endpoints[endpoint]
		logger.Printf("[bsc-rpc-endpoint] endpoint=%s posts=%d errors=%d error_rate_pct=%.2f", endpoint, item.Posts, item.Errors, item.ErrorRatePct)
	}
}

type rpcRequestEnvelope struct {
	ID     json.RawMessage `json:"id"`
	Method string          `json:"method"`
}

type rpcResponseEnvelope struct {
	ID    json.RawMessage   `json:"id"`
	Error *rpcResponseError `json:"error"`
}

type rpcResponseError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func parseRPCRequest(body []byte) (map[string]int64, map[string]string) {
	counts := make(map[string]int64)
	ids := make(map[string]string)
	for _, item := range splitRPCEnvelopes(body) {
		var request rpcRequestEnvelope
		if json.Unmarshal(item, &request) != nil {
			continue
		}
		method := strings.TrimSpace(request.Method)
		if method == "" {
			method = "unknown"
		}
		counts[method]++
		if len(request.ID) > 0 {
			ids[string(request.ID)] = method
		}
	}
	if len(counts) == 0 {
		counts["unknown"] = 1
	}
	return counts, ids
}

func parseRPCResponseErrors(body []byte, requestIDs map[string]string) (map[string]int64, []string) {
	errorsByMethod := make(map[string]int64)
	details := make([]string, 0, 5)
	for _, item := range splitRPCEnvelopes(body) {
		var response rpcResponseEnvelope
		if json.Unmarshal(item, &response) != nil || response.Error == nil {
			continue
		}
		method := requestIDs[string(response.ID)]
		if method == "" {
			method = "unknown"
		}
		errorsByMethod[method]++
		if len(details) < 5 {
			details = append(details, fmt.Sprintf("%s:%d:%s", method, response.Error.Code, compactLogValue(response.Error.Message)))
		}
	}
	return errorsByMethod, details
}

func splitRPCEnvelopes(body []byte) []json.RawMessage {
	body = bytes.TrimSpace(body)
	if len(body) == 0 {
		return nil
	}
	if body[0] == '[' {
		var items []json.RawMessage
		if json.Unmarshal(body, &items) == nil {
			return items
		}
		return nil
	}
	return []json.RawMessage{append(json.RawMessage(nil), body...)}
}

func readAndRestoreRequestBody(request *http.Request) ([]byte, error) {
	if request == nil || request.Body == nil {
		return nil, nil
	}
	body, err := io.ReadAll(request.Body)
	_ = request.Body.Close()
	request.Body = io.NopCloser(bytes.NewReader(body))
	return body, err
}

func detectRPCCaller() string {
	pcs := make([]uintptr, 32)
	count := runtime.Callers(3, pcs)
	frames := runtime.CallersFrames(pcs[:count])
	for {
		frame, more := frames.Next()
		name := frame.Function
		if strings.Contains(name, "seedx-launchpad/backend/") && !strings.Contains(name, "rpc_observer") && !strings.Contains(name, "DialObservedEthClient") {
			return name
		}
		if !more {
			break
		}
	}
	return "unknown"
}

func sanitizedRPCEndpoint(raw string) string {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Host == "" {
		return "unknown"
	}
	return parsed.Scheme + "://" + parsed.Host
}

func isHTTPRPCURL(raw string) bool {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	return err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https")
}

func sumCounts(counts map[string]int64) int64 {
	var total int64
	for _, count := range counts {
		total += count
	}
	return total
}

func formatCounts(counts map[string]int64) string {
	keys := make([]string, 0, len(counts))
	for key := range counts {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, key := range keys {
		parts = append(parts, fmt.Sprintf("%s:%d", key, counts[key]))
	}
	return strings.Join(parts, ",")
}

func compactLogValue(value string) string {
	value = strings.Join(strings.Fields(value), " ")
	if len(value) > 240 {
		return value[:240]
	}
	return value
}

func average(values []int64) float64 {
	if len(values) == 0 {
		return 0
	}
	var total int64
	for _, value := range values {
		total += value
	}
	return float64(total) / float64(len(values))
}

func percentile(values []int64, pct int) int64 {
	if len(values) == 0 {
		return 0
	}
	copyValues := append([]int64(nil), values...)
	sort.Slice(copyValues, func(i, j int) bool { return copyValues[i] < copyValues[j] })
	if pct >= 100 {
		return copyValues[len(copyValues)-1]
	}
	index := (pct*len(copyValues) + 99) / 100
	if index < 1 {
		index = 1
	}
	return copyValues[index-1]
}
