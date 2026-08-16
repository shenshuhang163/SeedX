package chain

import (
	"math/big"
	"testing"

	"github.com/ethereum/go-ethereum/common"
)

func TestUniswapV4StablePerProjectTokenCurrencyOrder(t *testing.T) {
	q96 := new(big.Int).Lsh(big.NewInt(1), 96)
	stable := common.HexToAddress("0x0000000000000000000000000000000000000001")
	project := common.HexToAddress("0x0000000000000000000000000000000000000002")
	price, err := uniswapV4StablePerProjectToken(q96, stable, project, 6)
	if err != nil {
		t.Fatal(err)
	}
	if price != "1000000000000.000000000000000000" {
		t.Fatalf("unexpected stable/project price: %s", price)
	}

	price, err = uniswapV4StablePerProjectToken(q96, project, stable, 6)
	if err != nil {
		t.Fatal(err)
	}
	if price != "1000000000000.000000000000000000" {
		t.Fatalf("unexpected reversed stable/project price: %s", price)
	}
}

func TestUniswapV4StablePerProjectTokenRejectsZeroPrice(t *testing.T) {
	_, err := uniswapV4StablePerProjectToken(big.NewInt(0), common.Address{}, common.HexToAddress("0x1"), 6)
	if err == nil {
		t.Fatal("expected zero sqrt price to fail")
	}
}

func TestUniswapV4StablePerProjectTokenSepoliaGraduatedPool(t *testing.T) {
	sqrtPrice, ok := new(big.Int).SetString("2507342484353406156906800043962953795", 10)
	if !ok {
		t.Fatal("invalid fixture")
	}
	price, err := uniswapV4StablePerProjectToken(
		sqrtPrice,
		common.HexToAddress("0x864Fa400d0a076B57D4A5789eba33316c06D166f"),
		common.HexToAddress("0xD460D77F00cC8f4686180E5C744F44831a8c2286"),
		6,
	)
	if err != nil {
		t.Fatal(err)
	}
	if price != "0.000998462707544130" {
		t.Fatalf("unexpected Sepolia slot0 price: %s", price)
	}
}
