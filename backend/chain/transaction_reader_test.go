package chain

import (
	"strings"
	"testing"

	"seedx-launchpad/backend/chainabi"
)

func TestDecodeRevertText(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{
			name: "execution reverted message",
			in:   "execution reverted: insufficient liquidity",
			want: "Contract reverted: insufficient liquidity",
		},
		{
			name: "plain reverted message",
			in:   "reverted: timelock not expired",
			want: "Contract reverted: timelock not expired",
		},
		{
			name: "empty message",
			in:   "something else",
			want: "",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := decodeRevertText(tc.in); got != tc.want {
				t.Fatalf("decodeRevertText() = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestDecodeContractErrorCode(t *testing.T) {
	cases := []struct {
		name string
		in   string
		want string
	}{
		{
			name: "allowance",
			in:   "E1",
			want: "ERC-20 allowance is insufficient",
		},
		{
			name: "platform fee",
			in:   "E54",
			want: "platform fee transfer failed",
		},
		{
			name: "unknown code",
			in:   "E999",
			want: "",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := decodeContractErrorCode(tc.in); got != tc.want {
				t.Fatalf("decodeContractErrorCode() = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestDecodeSeedXCustomError(t *testing.T) {
	projectABI, err := chainabi.Project()
	if err != nil {
		t.Fatal(err)
	}
	id := projectABI.Errors["SelfPayTooLow"].ID.Bytes()
	if got := decodeRevertBytes(id[:4]); !strings.Contains(got, "20%") {
		t.Fatalf("unexpected custom error message: %s", got)
	}
}

func TestDecodeInvariantViolationID(t *testing.T) {
	projectABI, err := chainabi.Project()
	if err != nil {
		t.Fatal(err)
	}
	contractError := projectABI.Errors["InvariantViolation"]
	for _, tc := range []struct {
		id   uint8
		want string
	}{{2, "floor pool"}, {3, "reserve cash"}, {5, "supply classification"}, {7, "70%"}, {9, "invariant 9"}} {
		args, err := contractError.Inputs.Pack(tc.id)
		if err != nil {
			t.Fatal(err)
		}
		selector := contractError.ID.Bytes()
		payload := append(append([]byte{}, selector[:4]...), args...)
		if got := decodeRevertBytes(payload); !strings.Contains(strings.ToLower(got), strings.ToLower(tc.want)) {
			t.Fatalf("invariant %d decoded as %q, want substring %q", tc.id, got, tc.want)
		}
	}
}
