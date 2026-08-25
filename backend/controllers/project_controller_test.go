package controllers

import (
	"errors"
	"testing"
)

func TestProjectCreateRequestDecodeMessage(t *testing.T) {
	tests := []struct {
		name string
		err  error
		want string
	}{
		{
			name: "other unknown field",
			err:  errors.New(`json: unknown field "legacyField"`),
			want: "unsupported request field: legacyField",
		},
		{
			name: "malformed json",
			err:  errors.New("unexpected end of JSON input"),
			want: "invalid request body",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := projectCreateRequestDecodeMessage(test.err); got != test.want {
				t.Fatalf("projectCreateRequestDecodeMessage() = %q, want %q", got, test.want)
			}
		})
	}
}
