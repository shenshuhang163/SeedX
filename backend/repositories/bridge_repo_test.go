package repositories

import (
	"regexp"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestBridgeTransactionHashWriteAuthority(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	repo := NewBridgeRepository(&Store{db: db, runner: db, enabled: true})
	orderID := "order-1"
	sourceTxHash := "0xe53021eaa63d100b08338197d26953e2219bcbad828267dd936c549ff643aad7"
	destinationTxHash := "0x9da7bc54dfe6229d6980fd62250d472f23dfe0f41a1cdc870c81a08b3445f254"

	mock.ExpectExec(regexp.QuoteMeta(
		"SET source_tx_hash = COALESCE(NULLIF(source_tx_hash, ''), NULLIF(?, ''))",
	)).WithArgs(sourceTxHash, destinationTxHash, orderID).
		WillReturnResult(sqlmock.NewResult(0, 1))
	if err := repo.RecordTransactions(orderID, sourceTxHash, destinationTxHash); err != nil {
		t.Fatalf("RecordTransactions: %v", err)
	}

	mock.ExpectExec(regexp.QuoteMeta(
		"SET source_tx_hash = COALESCE(NULLIF(?, ''), source_tx_hash)",
	)).WithArgs(sourceTxHash, destinationTxHash, orderID).
		WillReturnResult(sqlmock.NewResult(0, 1))
	if err := repo.RecordRelayTransactions(orderID, sourceTxHash, destinationTxHash); err != nil {
		t.Fatalf("RecordRelayTransactions: %v", err)
	}

	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
