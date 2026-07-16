package chain

import (
	"bytes"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestObservedRPCTransportRecordsBatchAndRPCError(t *testing.T) {
	var logs bytes.Buffer
	ConfigureRPCObserver(RPCObserverConfig{
		Enabled:         true,
		LogEachCall:     true,
		SummaryInterval: time.Hour,
		SlowThreshold:   time.Hour,
		HighQPSWarning:  100000,
		Logger:          log.New(&logs, "", 0),
	})
	t.Cleanup(func() { ConfigureRPCObserver(RPCObserverConfig{}) })

	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(writer, `[{"jsonrpc":"2.0","id":1,"result":"0x1"},{"jsonrpc":"2.0","id":2,"error":{"code":-32000,"message":"boom"}}]`)
	}))
	defer server.Close()

	body := `[{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]},{"jsonrpc":"2.0","id":2,"method":"eth_call","params":[]}]`
	request, err := http.NewRequest(http.MethodPost, server.URL+"/secret-api-key", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	transport := &observedRPCTransport{base: http.DefaultTransport, endpoint: sanitizedRPCEndpoint(request.URL.String()), observer: currentRPCObserver()}
	response, err := transport.RoundTrip(request)
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()

	snapshot := GetRPCObserverSnapshot()
	if snapshot.HTTPPosts != 1 || snapshot.JSONRPCMethods != 2 {
		t.Fatalf("unexpected totals: posts=%d methods=%d", snapshot.HTTPPosts, snapshot.JSONRPCMethods)
	}
	if snapshot.FailedPosts != 1 || snapshot.JSONRPCErrors != 1 {
		t.Fatalf("unexpected errors: posts=%d rpc=%d", snapshot.FailedPosts, snapshot.JSONRPCErrors)
	}
	if snapshot.Methods["eth_call"].Errors != 1 || snapshot.Methods["eth_blockNumber"].Errors != 0 {
		t.Fatalf("unexpected method errors: %#v", snapshot.Methods)
	}
	if endpoint := snapshot.Endpoints["http://"+request.URL.Host]; endpoint.Posts != 1 || endpoint.Errors != 1 {
		t.Fatalf("unexpected endpoint metrics: %#v", snapshot.Endpoints)
	}
	if !strings.Contains(logs.String(), "methods=eth_blockNumber:1,eth_call:1") || strings.Contains(logs.String(), "secret-api-key") {
		t.Fatalf("unexpected call log: %s", logs.String())
	}
	if !strings.Contains(logs.String(), `rpc_error_details="eth_call:-32000:boom"`) {
		t.Fatalf("RPC error detail missing from call log: %s", logs.String())
	}
	if !containsFinding(snapshot.Analysis, "high_error_rate") {
		t.Fatalf("expected high error analysis, got %#v", snapshot.Analysis)
	}

	currentRPCObserver().flush(time.Now().Add(time.Minute))
	for _, marker := range []string{"[bsc-rpc-summary]", "[bsc-rpc-method]", "[bsc-rpc-caller]", "[bsc-rpc-endpoint]", "[bsc-rpc-analysis]"} {
		if !strings.Contains(logs.String(), marker) {
			t.Fatalf("periodic output missing %s: %s", marker, logs.String())
		}
	}
}

func TestObservedRPCTransportMarksHTTPFailurePerMethod(t *testing.T) {
	ConfigureRPCObserver(RPCObserverConfig{Enabled: true, SummaryInterval: time.Hour, Logger: log.New(io.Discard, "", 0)})
	t.Cleanup(func() { ConfigureRPCObserver(RPCObserverConfig{}) })

	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		http.Error(writer, "unavailable", http.StatusServiceUnavailable)
	}))
	defer server.Close()

	request, err := http.NewRequest(http.MethodPost, server.URL, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"eth_getLogs","params":[]}`))
	if err != nil {
		t.Fatal(err)
	}
	transport := &observedRPCTransport{base: http.DefaultTransport, endpoint: sanitizedRPCEndpoint(server.URL), observer: currentRPCObserver()}
	response, err := transport.RoundTrip(request)
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()

	snapshot := GetRPCObserverSnapshot()
	if snapshot.FailedPosts != 1 || snapshot.Methods["eth_getLogs"].Errors != 1 {
		t.Fatalf("HTTP failure was not attributed: %#v", snapshot)
	}
}

func TestSanitizedRPCEndpointRemovesCredentialsAndPath(t *testing.T) {
	got := sanitizedRPCEndpoint("https://user:pass@example.com/v3/secret?key=value")
	if got != "https://example.com" {
		t.Fatalf("unexpected sanitized endpoint: %s", got)
	}
}

func containsFinding(findings []string, needle string) bool {
	for _, finding := range findings {
		if strings.Contains(finding, needle) {
			return true
		}
	}
	return false
}
