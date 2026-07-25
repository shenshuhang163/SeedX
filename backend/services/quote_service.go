package services

import (
	"errors"
	"fmt"
	"math/big"
	"strings"

	"seedx-launchpad/backend/models"
)

var quoteWAD = new(big.Int).Exp(big.NewInt(10), big.NewInt(18), nil)

type QuoteService struct{}

func NewQuoteService() *QuoteService { return &QuoteService{} }

type pledgeConstraintError struct {
	message string
	data    models.PledgeQuoteErrorData
}

func (e *pledgeConstraintError) Error() string { return e.message }

func newPledgeConstraintError(message, reasonCode, direction, boundBuyToken, suggestedAction string, snapshotBlock uint64) error {
	return &pledgeConstraintError{
		message: message,
		data: models.PledgeQuoteErrorData{
			ReasonCode:      reasonCode,
			Direction:       direction,
			BoundBuyToken:   boundBuyToken,
			SuggestedAction: suggestedAction,
			SnapshotBlock:   snapshotBlock,
		},
	}
}

func PledgeConstraintErrorData(err error) (*models.PledgeQuoteErrorData, bool) {
	var constraintErr *pledgeConstraintError
	if !errors.As(err, &constraintErr) {
		return nil, false
	}
	data := constraintErr.data
	return &data, true
}

func (s *QuoteService) PreviewBuy(req models.BuyQuoteRequest) (*models.BuyQuoteResponse, error) {
	if strings.TrimSpace(req.ProjectAddress) == "" || strings.TrimSpace(req.CashIn) == "" {
		return nil, errors.New("projectAddress and cashIn are required")
	}
	return s.previewBuyOnChain(req)
}

func (s *QuoteService) PreviewBuyByToken(req models.BuyByTokenQuoteRequest) (*models.BuyByTokenQuoteResponse, error) {
	if strings.TrimSpace(req.ProjectAddress) == "" || strings.TrimSpace(req.TokenOut) == "" {
		return nil, errors.New("projectAddress and tokenOut are required")
	}
	return s.previewBuyByTokenOnChain(req)
}

func (s *QuoteService) PreviewSell(req models.SellQuoteRequest) (*models.SellQuoteResponse, error) {
	if strings.TrimSpace(req.ProjectAddress) == "" || strings.TrimSpace(req.UserAddress) == "" || strings.TrimSpace(req.TokenIn) == "" {
		return nil, errors.New("projectAddress, userAddress and tokenIn are required")
	}
	return s.previewSellOnChain(req)
}

func (s *QuoteService) PreviewSellByCash(req models.SellByCashQuoteRequest) (*models.SellByCashQuoteResponse, error) {
	if strings.TrimSpace(req.ProjectAddress) == "" || strings.TrimSpace(req.UserAddress) == "" || strings.TrimSpace(req.CashOut) == "" {
		return nil, errors.New("projectAddress, userAddress and cashOut are required")
	}
	return s.previewSellByCashOnChain(req)
}

func (s *QuoteService) PreviewPledge(req models.PledgeQuoteRequest) (*models.PledgeQuoteResponse, error) {
	if strings.TrimSpace(req.ProjectAddress) == "" || strings.TrimSpace(req.PledgeToken) == "" || strings.TrimSpace(req.BuyToken) == "" {
		return nil, errors.New("projectAddress, pledgeToken and buyToken are required")
	}
	return s.previewPledgeOnChain(req)
}

func (s *QuoteService) PledgeBuyRange(req models.PledgeBuyRangeRequest) (*models.PledgeBuyRangeResponse, error) {
	if strings.TrimSpace(req.ProjectAddress) == "" || strings.TrimSpace(req.UserAddress) == "" || strings.TrimSpace(req.PledgeToken) == "" {
		return nil, errors.New("projectAddress, userAddress and pledgeToken are required")
	}
	return s.pledgeBuyRangeOnChain(req)
}

func (s *QuoteService) PreviewUnpledge(req models.UnpledgeQuoteRequest) (*models.UnpledgeQuoteResponse, error) {
	if strings.TrimSpace(req.ProjectAddress) == "" || strings.TrimSpace(req.UserAddress) == "" || strings.TrimSpace(req.TokenAmount) == "" {
		return nil, errors.New("projectAddress, userAddress and tokenAmount are required")
	}
	return s.previewUnpledgeOnChain(req)
}

func parseDecimalToWAD(input string) (*big.Int, error) {
	return parseDecimalToUnits(input, 18)
}

// parseDecimalToUnits converts a user-facing decimal amount using the token's
// actual on-chain decimals. Project tokens are always 18 decimals; USDGTest is 6.
func parseDecimalToUnits(input string, decimals int) (*big.Int, error) {
	return parseDecimalToUnitsWithRounding(input, decimals, false, false)
}

// parseDecimalToUnitsWithRounding converts a displayed decimal to token units.
// Strict mode accepts extra fractional digits only when they are trailing zeroes.
// Floor and ceil mode are used only for slippage bounds where the direction is safe.
func parseDecimalToUnitsWithRounding(input string, decimals int, roundDown bool, roundUp bool) (*big.Int, error) {
	input = strings.TrimSpace(input)
	if input == "" || strings.HasPrefix(input, "-") {
		return nil, errors.New("invalid decimal amount")
	}
	if decimals < 0 || decimals > 77 {
		return nil, errors.New("invalid token decimals")
	}
	parts := strings.Split(input, ".")
	if len(parts) > 2 || parts[0] == "" {
		return nil, errors.New("invalid decimal amount")
	}
	whole := new(big.Int)
	if _, ok := whole.SetString(parts[0], 10); !ok {
		return nil, errors.New("invalid decimal amount")
	}
	unit := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(decimals)), nil)
	value := new(big.Int).Mul(whole, unit)
	if len(parts) == 2 {
		fractionInput := parts[1]
		discardedNonZero := false
		if len(fractionInput) > decimals {
			discarded := fractionInput[decimals:]
			discardedNonZero = strings.Trim(discarded, "0") != ""
			if discardedNonZero && !roundDown && !roundUp {
				return nil, fmt.Errorf("amount has more than %d decimals", decimals)
			}
			fractionInput = fractionInput[:decimals]
		}
		fractionText := fractionInput + strings.Repeat("0", decimals-len(fractionInput))
		fraction := new(big.Int)
		if fractionText != "" {
			if _, ok := fraction.SetString(fractionText, 10); !ok {
				return nil, errors.New("invalid decimal amount")
			}
			value.Add(value, fraction)
		}
		if discardedNonZero && roundUp {
			value.Add(value, big.NewInt(1))
		}
	}
	return value, nil
}

func formatWAD(value *big.Int, precision int) string {
	return formatDecimalUnitsWithPrecision(value, 18, precision)
}

func formatStable(value *big.Int, precision int) string {
	return formatDecimalUnitsWithPrecision(value, protocolStableDecimals(), precision)
}

// decimalFromProtocolStableUnits keeps persisted event values aligned with the
// deployment's stable-token decimals instead of assuming project-token WAD.
func decimalFromProtocolStableUnits(value string) string {
	amount, ok := new(big.Int).SetString(strings.TrimSpace(value), 10)
	if !ok {
		return "0"
	}
	return formatDecimalUnitsWithPrecision(amount, protocolStableDecimals(), protocolStableDecimals())
}

func formatDecimalUnitsWithPrecision(value *big.Int, decimals, precision int) string {
	if value == nil {
		return "0"
	}
	negative := value.Sign() < 0
	abs := new(big.Int).Abs(new(big.Int).Set(value))
	whole, fraction := new(big.Int), new(big.Int)
	unit := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(decimals)), nil)
	whole.QuoRem(abs, unit, fraction)
	if precision < 0 || precision > decimals {
		precision = decimals
	}
	if precision == 0 {
		result := whole.Text(10)
		if negative && result != "0" {
			return "-" + result
		}
		return result
	}
	frac := fraction.Text(10)
	frac = strings.Repeat("0", decimals-len(frac)) + frac
	frac = strings.TrimRight(frac[:precision], "0")
	result := whole.Text(10)
	if frac != "" {
		result += "." + frac
	}
	if negative && result != "0" {
		result = "-" + result
	}
	return result
}

func averagePriceFixed(cash, token *big.Int) *big.Int {
	if token == nil || token.Sign() == 0 {
		return big.NewInt(0)
	}
	return new(big.Int).Div(new(big.Int).Mul(cash, quoteWAD), token)
}

func priceImpactPctFixed(current, next *big.Int) *big.Int {
	if current == nil || current.Sign() == 0 || next == nil {
		return big.NewInt(0)
	}
	delta := new(big.Int).Sub(next, current)
	return new(big.Int).Div(new(big.Int).Mul(delta, new(big.Int).Mul(big.NewInt(100), quoteWAD)), current)
}

func percentWAD(part, total *big.Int) *big.Int {
	if total == nil || total.Sign() == 0 {
		return big.NewInt(0)
	}
	return new(big.Int).Div(new(big.Int).Mul(part, new(big.Int).Mul(big.NewInt(100), quoteWAD)), total)
}
