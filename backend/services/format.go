package services

import (
	"fmt"
	"math/big"
	"strconv"
)

func formatFloat(value *big.Float, precision int) string {
	if value == nil {
		return "0"
	}
	return value.Text('f', precision)
}

func formatFloat64(value float64, precision int) string {
	return fmt.Sprintf("%.*f", precision, value)
}

func formatInt64(value int64) string {
	return strconv.FormatInt(value, 10)
}
