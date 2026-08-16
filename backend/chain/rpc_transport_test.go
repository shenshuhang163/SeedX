package chain

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestResilientRPCTransportFailsOverAndKeepsCircuitOpen(t *testing.T) {
	var primaryCalls atomic.Int64
	primary := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		primaryCalls.Add(1)
		http.Error(writer, "rate limit exceeded", http.StatusTooManyRequests)
	}))
	defer primary.Close()

	var fallbackCalls atomic.Int64
	fallback := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		fallbackCalls.Add(1)
		writer.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(writer, `{"jsonrpc":"2.0","id":1,"result":"0x7b"}`)
	}))
	defer fallback.Close()

	transport, err := newResilientRPCTransport([]string{primary.URL, fallback.URL}, RPCTransportConfig{
		MaxInFlight: 4, MaxRetries: 1, RetryBaseDelay: time.Millisecond, CircuitOpenDuration: time.Minute,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		request, err := http.NewRequest(http.MethodPost, primary.URL, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}`))
		if err != nil {
			t.Fatal(err)
		}
		response, err := transport.RoundTrip(request)
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(response.Body)
		_ = response.Body.Close()
		if response.StatusCode != http.StatusOK || !strings.Contains(string(body), `"result":"0x7b"`) {
			t.Fatalf("status=%d body=%s", response.StatusCode, body)
		}
	}
	if primaryCalls.Load() != 1 || fallbackCalls.Load() != 2 {
		t.Fatalf("primary=%d fallback=%d, want 1/2", primaryCalls.Load(), fallbackCalls.Load())
	}
}

func TestResilientRPCTransportFailsOverReadOnEndpointHTTP400(t *testing.T) {
	var primaryCalls atomic.Int64
	primary := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		primaryCalls.Add(1)
		http.Error(writer, "endpoint unavailable", http.StatusBadRequest)
	}))
	defer primary.Close()

	var fallbackCalls atomic.Int64
	fallback := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		fallbackCalls.Add(1)
		writer.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(writer, `{"jsonrpc":"2.0","id":1,"result":"0xaa36a7"}`)
	}))
	defer fallback.Close()

	transport, err := newResilientRPCTransport([]string{primary.URL, fallback.URL}, RPCTransportConfig{
		MaxInFlight: 4, MaxRetries: 1, RetryBaseDelay: time.Millisecond, CircuitOpenDuration: time.Minute,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	request, _ := http.NewRequest(http.MethodPost, primary.URL, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}`))
	response, err := transport.RoundTrip(request)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(response.Body)
	_ = response.Body.Close()
	if response.StatusCode != http.StatusOK || primaryCalls.Load() != 1 || fallbackCalls.Load() != 1 || !strings.Contains(string(body), `"result":"0xaa36a7"`) {
		t.Fatalf("status=%d primary=%d fallback=%d body=%s", response.StatusCode, primaryCalls.Load(), fallbackCalls.Load(), body)
	}
}

func TestResilientRPCTransportDoesNotRetryTransactionSubmission(t *testing.T) {
	var primaryCalls atomic.Int64
	primary := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		primaryCalls.Add(1)
		http.Error(writer, "unavailable", http.StatusServiceUnavailable)
	}))
	defer primary.Close()
	var fallbackCalls atomic.Int64
	fallback := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		fallbackCalls.Add(1)
		writer.WriteHeader(http.StatusOK)
	}))
	defer fallback.Close()

	transport, err := newResilientRPCTransport([]string{primary.URL, fallback.URL}, RPCTransportConfig{
		MaxInFlight: 4, MaxRetries: 2, RetryBaseDelay: time.Millisecond, CircuitOpenDuration: time.Second,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	request, _ := http.NewRequest(http.MethodPost, primary.URL, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"eth_sendRawTransaction","params":["0x01"]}`))
	response, err := transport.RoundTrip(request)
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	if response.StatusCode != http.StatusServiceUnavailable || primaryCalls.Load() != 1 || fallbackCalls.Load() != 0 {
		t.Fatalf("status=%d primary=%d fallback=%d", response.StatusCode, primaryCalls.Load(), fallbackCalls.Load())
	}
}

func TestResilientRPCTransportFailsOverOnJSONRPCRateLimit(t *testing.T) {
	var primaryCalls atomic.Int64
	primary := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		primaryCalls.Add(1)
		writer.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(writer, `{"jsonrpc":"2.0","id":1,"error":{"code":-32005,"message":"rate limit exceeded"}}`)
	}))
	defer primary.Close()
	var fallbackCalls atomic.Int64
	fallback := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		fallbackCalls.Add(1)
		writer.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(writer, `{"jsonrpc":"2.0","id":1,"result":"0x7b"}`)
	}))
	defer fallback.Close()

	transport, err := newResilientRPCTransport([]string{primary.URL, fallback.URL}, RPCTransportConfig{
		MaxInFlight: 4, MaxRetries: 1, RetryBaseDelay: time.Millisecond, CircuitOpenDuration: time.Second,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	request, _ := http.NewRequest(http.MethodPost, primary.URL, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[]}`))
	response, err := transport.RoundTrip(request)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(response.Body)
	_ = response.Body.Close()
	if primaryCalls.Load() != 1 || fallbackCalls.Load() != 1 || !strings.Contains(string(body), `"result":"0x7b"`) {
		t.Fatalf("primary=%d fallback=%d body=%s", primaryCalls.Load(), fallbackCalls.Load(), body)
	}
}

func TestResilientRPCTransportDoesNotRetryContractRevert(t *testing.T) {
	var primaryCalls atomic.Int64
	primary := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		primaryCalls.Add(1)
		writer.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(writer, `{"jsonrpc":"2.0","id":1,"error":{"code":3,"message":"execution reverted"}}`)
	}))
	defer primary.Close()
	var fallbackCalls atomic.Int64
	fallback := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		fallbackCalls.Add(1)
		writer.WriteHeader(http.StatusOK)
	}))
	defer fallback.Close()

	transport, err := newResilientRPCTransport([]string{primary.URL, fallback.URL}, RPCTransportConfig{
		MaxInFlight: 4, MaxRetries: 1, RetryBaseDelay: time.Millisecond, CircuitOpenDuration: time.Second,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	request, _ := http.NewRequest(http.MethodPost, primary.URL, strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[]}`))
	response, err := transport.RoundTrip(request)
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	if primaryCalls.Load() != 1 || fallbackCalls.Load() != 0 {
		t.Fatalf("primary=%d fallback=%d, contract revert must not be retried", primaryCalls.Load(), fallbackCalls.Load())
	}
}
