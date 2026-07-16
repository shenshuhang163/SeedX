package services

import "testing"

func TestWebSocketProjectSubscriptionsAreValidatedAndBounded(t *testing.T) {
	client := &Client{Projects: map[string]bool{}, SupportConversations: map[uint64]bool{}}
	if client.SubscribeProject("not-an-address") {
		t.Fatal("invalid project address was accepted")
	}
	for index := 1; index <= maxProjectSubscriptions; index++ {
		address := "0x" + leftPadHex(index, 40)
		if !client.SubscribeProject(address) {
			t.Fatalf("valid project subscription %d was rejected", index)
		}
	}
	if client.SubscribeProject("0xffffffffffffffffffffffffffffffffffffffff") {
		t.Fatal("project subscription limit was not enforced")
	}
}

func leftPadHex(value, width int) string {
	const digits = "0123456789abcdef"
	result := make([]byte, width)
	for index := range result {
		result[index] = '0'
	}
	for pos := width - 1; value > 0 && pos >= 0; pos-- {
		result[pos] = digits[value%16]
		value /= 16
	}
	return string(result)
}
