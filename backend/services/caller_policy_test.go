package services

import "testing"

func TestClassifyWalletType(t *testing.T) {
	tests := []struct {
		name string
		code []byte
		want string
	}{
		{name: "eoa", code: nil, want: "eoa"},
		{name: "eip7702", code: append([]byte{0xef, 0x01, 0x00}, make([]byte, 20)...), want: "eip7702"},
		{name: "contract", code: []byte{0x60, 0x00}, want: "contract"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := classifyWalletType(tt.code); got != tt.want {
				t.Fatalf("classifyWalletType() = %q, want %q", got, tt.want)
			}
		})
	}
}
