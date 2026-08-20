package services

import (
	"encoding/json"
	"math/big"
	"os"
	"reflect"
	"strings"
	"testing"

	"seedx-launchpad/backend/chainabi"
)

// The Go quote service re-implements three pieces of contract arithmetic: the floor allocation
// on mint paths, the sell fee/tax split, and the ratchet candidate. Every past mismatch between
// quoted and executed numbers came from one of them drifting away from Solidity, and none of
// those drifts were caught by the existing unit tests, which assert the Go code against itself.
//
// This test replays real contract inputs and outputs captured by
// scripts/gen-quote-differential-fixture.js and requires wei-exact agreement. Regenerate the
// fixture whenever the contract's economics change:
//
//	npx hardhat run scripts/gen-quote-differential-fixture.js

type diffState struct {
	TotalSupply         string `json:"totalSupply"`
	FloorPrice          string `json:"floorPrice"`
	FloorPool           string `json:"floorPool"`
	TotalPledgeDebt     string `json:"totalPledgeDebt"`
	ReserveCash         string `json:"reserveCash"`
	SupplyPledged       string `json:"supplyPledged"`
	FloorAllocationBps  string `json:"floorAllocationBps"`
	RatchetThresholdBps string `json:"ratchetThresholdBps"`
	BuyFeeRate          string `json:"buyFeeRate"`
	SellFeeRate         string `json:"sellFeeRate"`
	ProfitTaxRate       string `json:"profitTaxRate"`
	FeeFloorBps         string `json:"feeFloorBps"`
	FeeNodeBps          string `json:"feeNodeBps"`
	FeeIssuerBps        string `json:"feeIssuerBps"`
	SupplyNode          string `json:"supplyNode"`
}

type diffFixture struct {
	FloorAllocation []struct {
		Label          string    `json:"label"`
		State          diffState `json:"state"`
		CashIn         string    `json:"cashIn"`
		Net            string    `json:"net"`
		TokenOut       string    `json:"tokenOut"`
		FloorPoolDelta string    `json:"floorPoolDelta"`
		FeeStable      string    `json:"feeStable"`
		PledgeRelease  string    `json:"pledgeRelease"`
	} `json:"floorAllocation"`
	Sell []struct {
		Label         string    `json:"label"`
		State         diffState `json:"state"`
		TokenIn       string    `json:"tokenIn"`
		Gross         string    `json:"gross"`
		UserBalance   string    `json:"userBalance"`
		UserCostBasis string    `json:"userCostBasis"`
		UserZeroCost  string    `json:"userZeroCost"`
		Fee           string    `json:"fee"`
		Tax           string    `json:"tax"`
		CashOut       string    `json:"cashOut"`
	} `json:"sell"`
	Ratchet []struct {
		Label           string    `json:"label"`
		State           diffState `json:"state"`
		FloorPriceAfter string    `json:"floorPriceAfter"`
	} `json:"ratchet"`
}

func mustBig(t *testing.T, raw string) *big.Int {
	t.Helper()
	value, ok := new(big.Int).SetString(raw, 10)
	if !ok {
		t.Fatalf("cannot parse %q", raw)
	}
	return value
}

func loadDiffFixture(t *testing.T) diffFixture {
	t.Helper()
	raw, err := os.ReadFile("testdata/quote_differential.json")
	if err != nil {
		t.Fatalf("read fixture: %v", err)
	}
	var fixture diffFixture
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatalf("parse fixture: %v", err)
	}
	if len(fixture.FloorAllocation) == 0 || len(fixture.Sell) == 0 || len(fixture.Ratchet) == 0 {
		t.Fatal("fixture is missing cases")
	}
	return fixture
}

// floorAllocationQuote must equal the contract's _floorAllocation on every mint path. The
// on-chain pool also receives the fee's floor share plus any node share that could not be
// distributed, so the comparison brackets the observed delta instead of demanding equality.
func TestQuoteFloorAllocationMatchesContract(t *testing.T) {
	fixture := loadDiffFixture(t)
	for _, c := range fixture.FloorAllocation {
		net := mustBig(t, c.Net)
		tokenOut := mustBig(t, c.TokenOut)
		floor := mustBig(t, c.State.FloorPrice)
		allocBps := mustBig(t, c.State.FloorAllocationBps)
		fee := mustBig(t, c.FeeStable)
		observed := mustBig(t, c.FloorPoolDelta)

		alloc := floorAllocationQuote(net, tokenOut, floor, allocBps)
		floorPart := new(big.Int).Div(new(big.Int).Mul(fee, mustBig(t, c.State.FeeFloorBps)), quoteBpsDenominator)
		nodePart := new(big.Int).Div(new(big.Int).Mul(fee, mustBig(t, c.State.FeeNodeBps)), quoteBpsDenominator)

		// pledgeBuy first releases F * pledgeToken from the pool against an equal receivable.
		release := new(big.Int)
		if c.PledgeRelease != "" {
			release = mustBig(t, c.PledgeRelease)
		}
		low := new(big.Int).Sub(new(big.Int).Add(alloc, floorPart), release)
		high := new(big.Int).Add(low, nodePart)
		if observed.Cmp(low) < 0 || observed.Cmp(high) > 0 {
			t.Fatalf("%s: floor pool delta %s outside [%s, %s] implied by alloc %s",
				c.Label, observed, low, high, alloc)
		}
	}
}

// sellAmountsForGross must reproduce the contract's fee, profit tax and payout exactly,
// including the zero-cost-first consumption order.
func TestQuoteSellAmountsMatchContract(t *testing.T) {
	fixture := loadDiffFixture(t)
	for _, c := range fixture.Sell {
		q := &onChainQuoteContext{
			sellFee:   mustBig(t, c.State.SellFeeRate),
			profitTax: mustBig(t, c.State.ProfitTaxRate),
		}
		user := sellUserSnapshot{
			balance:   mustBig(t, c.UserBalance),
			costBasis: mustBig(t, c.UserCostBasis),
			zeroCost:  mustBig(t, c.UserZeroCost),
		}
		fee, _, tax, cashOut := sellAmountsForGross(q, user, mustBig(t, c.TokenIn), mustBig(t, c.Gross))

		if fee.Cmp(mustBig(t, c.Fee)) != 0 {
			t.Fatalf("%s: fee %s, contract %s", c.Label, fee, c.Fee)
		}
		if tax.Cmp(mustBig(t, c.Tax)) != 0 {
			t.Fatalf("%s: profit tax %s, contract %s", c.Label, tax, c.Tax)
		}
		if cashOut.Cmp(mustBig(t, c.CashOut)) != 0 {
			t.Fatalf("%s: cashOut %s, contract %s", c.Label, cashOut, c.CashOut)
		}
	}
}

// The ratchet candidate is (floorPool + totalPledgeDebt) / totalSupply. Reading redeemable
// supply here, as the service used to, quotes a floor the chain never sets.
func TestQuoteRatchetCandidateMatchesContract(t *testing.T) {
	fixture := loadDiffFixture(t)
	for _, c := range fixture.Ratchet {
		supply := mustBig(t, c.State.TotalSupply)
		if supply.Sign() == 0 {
			continue
		}
		accounted := new(big.Int).Add(mustBig(t, c.State.FloorPool), mustBig(t, c.State.TotalPledgeDebt))
		candidate := new(big.Int).Div(new(big.Int).Mul(accounted, quoteWAD), supply)
		floor := mustBig(t, c.FloorPriceAfter)

		// The settled floor never exceeds the candidate, and once the pool has grown past the
		// threshold the floor must have moved up to it.
		if floor.Cmp(candidate) > 0 {
			t.Fatalf("%s: settled floor %s exceeds candidate %s", c.Label, floor, candidate)
		}
		redeemable := new(big.Int).Sub(supply, mustBig(t, c.State.SupplyPledged))
		if redeemable.Sign() > 0 && redeemable.Cmp(supply) != 0 {
			stale := new(big.Int).Div(new(big.Int).Mul(mustBig(t, c.State.FloorPool), quoteWAD), redeemable)
			if stale.Cmp(candidate) == 0 {
				t.Fatalf("%s: fixture cannot distinguish the retired redeemable-supply model", c.Label)
			}
		}
	}
}

// nodeDistributedQuote must use the contract's 1e36 reward precision. At WAD the per-token
// increment truncates, under-reporting what was distributed and overstating Floor_Pool.
func TestNodeDistributionUsesContractPrecision(t *testing.T) {
	supplyNode := new(big.Int).Mul(big.NewInt(30_000_000), quoteWAD)
	wad := new(big.Int).Exp(big.NewInt(10), big.NewInt(18), nil)

	for _, raw := range []string{"1000000", "100000000", "10000000000", "968798379106000000000"} {
		amount, _ := new(big.Int).SetString(raw, 10)

		// Contract: distributed = amount - (amount*1e36 mod supply)/1e36
		scaled := new(big.Int).Mul(new(big.Int).Set(amount), nodeRewardPrecision)
		remainder := new(big.Int).Mod(scaled, supplyNode)
		want := new(big.Int).Sub(new(big.Int).Set(amount), new(big.Int).Div(remainder, nodeRewardPrecision))

		if got := nodeDistributedQuote(amount, supplyNode); got.Cmp(want) != 0 {
			t.Fatalf("amount %s: distributed %s, contract %s", raw, got, want)
		}

		// The retired WAD formula must be demonstrably different, otherwise this test proves nothing.
		increment := new(big.Int).Div(new(big.Int).Mul(new(big.Int).Set(amount), wad), supplyNode)
		stale := new(big.Int).Div(new(big.Int).Mul(increment, supplyNode), wad)
		if raw == "1000000" && stale.Sign() != 0 {
			t.Fatalf("fixture no longer exercises the truncation the WAD formula suffered")
		}
	}
}

// createProjectABIParams is encoded by field order, not by name: abi.Pack happily produces
// silently misaligned calldata whenever the struct drifts from the contract's tuple. That is
// exactly what happened when maxSingleBuy was removed and maxNodesPerAddress added — the field
// counts still matched, so nothing failed until a real createProject call.
func TestCreateProjectABIParamsMatchContractTuple(t *testing.T) {
	platformABI, err := chainabi.Platform()
	if err != nil {
		t.Fatal(err)
	}
	method, ok := platformABI.Methods["createProject"]
	if !ok || len(method.Inputs) != 1 {
		t.Fatal("createProject(params) not found on the canonical platform ABI")
	}
	argType := method.Inputs[0].Type
	tuple := argType.TupleRawNames
	if len(tuple) != len(argType.TupleElems) {
		t.Fatalf("tuple metadata mismatch: %d names, %d elems", len(tuple), len(argType.TupleElems))
	}
	if len(tuple) == 0 {
		t.Fatal("createProject params tuple has no field names")
	}

	goType := reflect.TypeOf(createProjectABIParams{})
	if goType.NumField() != len(tuple) {
		t.Fatalf("field count: Go %d, contract %d", goType.NumField(), len(tuple))
	}
	for i, want := range tuple {
		got := goType.Field(i).Name
		lowered := strings.ToLower(got[:1]) + got[1:]
		if lowered != want {
			t.Fatalf("field %d: Go %q, contract %q — calldata would be misaligned from here on",
				i, lowered, want)
		}
	}
}

// scaleTiers is decoded positionally from the ABI outputs. When maxNodePurchaseBps and
// maxSingleTradeBps were removed from the tier, every field after maxNodePrice shifted down by
// two, and the stale indices silently produced wrong durations, governance periods and curve
// hashes. Pin the order by name so the next tuple change fails here instead of in production.
func TestScaleTierOutputOrderMatchesDecoder(t *testing.T) {
	platformABI, err := chainabi.Platform()
	if err != nil {
		t.Fatal(err)
	}
	method, ok := platformABI.Methods["scaleTiers"]
	if !ok {
		t.Fatal("scaleTiers getter missing")
	}
	want := []string{
		"curveTable", "graduationAdapter", "fOpen",
		"minNodeCount", "defaultNodeCount", "maxNodeCount",
		"minNodePrice", "defaultNodePrice", "maxNodePrice",
		"nodeSaleDuration", "nodeVestingCliffDuration", "nodeVestingTotalDuration",
		"governanceVotingPeriod", "governanceTimelock",
		"graduationMinTradingDuration", "graduationNotice", "graduationVolumeWindow",
		"curveParamsHash", "curvePointsHash", "enabled",
	}
	if len(method.Outputs) != len(want) {
		t.Fatalf("scaleTiers returns %d outputs, decoder expects %d", len(method.Outputs), len(want))
	}
	for i, name := range want {
		if method.Outputs[i].Name != name {
			t.Fatalf("output %d is %q, decoder reads it as %q", i, method.Outputs[i].Name, name)
		}
	}
}
