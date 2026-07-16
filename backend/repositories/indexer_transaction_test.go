package repositories

import (
	"database/sql"
	"errors"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"

	"seedx-launchpad/backend/models"
)

func TestApplyEventProjectionRollsBackUserPointsWhenReferralRewardFails(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("create sql mock: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	store := &Store{db: db, runner: db, enabled: true}
	repo := NewIndexerRepository(store)
	forcedFailure := errors.New("forced referral reward insert failure")

	mock.ExpectBegin()
	mock.ExpectQuery("SELECT projection_status").
		WillReturnRows(sqlmock.NewRows([]string{"projection_status"}).AddRow("pending"))
	mock.ExpectExec("INSERT IGNORE INTO operation_ledger").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectExec("INSERT IGNORE INTO users").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectExec("INSERT INTO user_project_positions").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectQuery("SELECT scale_tier FROM projects").
		WillReturnError(sql.ErrNoRows)
	mock.ExpectExec("INSERT IGNORE INTO users").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectQuery("SELECT COUNT\\(1\\)").
		WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(0))
	mock.ExpectQuery("SELECT referrer_address FROM users").
		WillReturnRows(sqlmock.NewRows([]string{"referrer_address"}).AddRow("0x2222222222222222222222222222222222222222"))
	mock.ExpectExec("INSERT INTO points_ledger").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectExec("INSERT IGNORE INTO users").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectQuery("SELECT COUNT\\(1\\)").
		WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(0))
	mock.ExpectExec("INSERT INTO points_ledger").
		WillReturnError(forcedFailure)
	mock.ExpectRollback()

	event := models.IndexedChainEvent{
		ChainID:         97,
		ContractAddress: "0x3333333333333333333333333333333333333333",
		EventName:       "Buy",
		TxHash:          "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		LogIndex:        1,
		BlockNumber:     123,
		BlockTime:       "2026-07-15 12:00:00",
		ProjectAddress:  "0x3333333333333333333333333333333333333333",
		UserAddress:     "0x1111111111111111111111111111111111111111",
		RawJSON:         `{"cashIn":"100000000000000000000","fee":"0","tokenOut":"1000000000000000000"}`,
	}

	applied, err := repo.ApplyEventProjection(event)
	if err == nil || !strings.Contains(err.Error(), forcedFailure.Error()) {
		t.Fatalf("ApplyEventProjection error = %v, want forced referral failure", err)
	}
	if applied {
		t.Fatal("event must not be marked applied after a referral reward failure")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("transaction expectations: %v", err)
	}
}
