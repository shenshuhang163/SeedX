package repositories

import (
	"database/sql"
	"errors"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"

	"seedx-launchpad/backend/models"
)

func TestApplyEventProjectionRollsBackWhenPointProjectionFails(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("create sql mock: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	store := &Store{db: db, runner: db, enabled: true}
	repo := NewIndexerRepository(store)
	forcedFailure := errors.New("forced point projection failure")

	mock.ExpectBegin()
	mock.ExpectQuery("SELECT projection_status").
		WillReturnRows(sqlmock.NewRows([]string{"projection_status"}).AddRow("pending"))
	mock.ExpectExec("INSERT IGNORE INTO operation_ledger").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectExec("INSERT IGNORE INTO users").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectExec("INSERT INTO user_project_positions").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectQuery("SELECT lock_name FROM point_projection_locks").
		WillReturnRows(sqlmock.NewRows([]string{"lock_name"}).AddRow("global"))
	mock.ExpectQuery("SELECT scale_tier FROM projects").
		WillReturnError(sql.ErrNoRows)
	mock.ExpectExec("INSERT IGNORE INTO users").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectQuery("SELECT EXISTS").WillReturnError(forcedFailure)
	mock.ExpectRollback()

	event := models.IndexedChainEvent{
		ChainID:         11155111,
		ContractAddress: "0x3333333333333333333333333333333333333333",
		EventName:       "Buy",
		TxHash:          "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		LogIndex:        1,
		BlockNumber:     123,
		BlockTime:       "2026-07-15 12:00:00",
		ProjectAddress:  "0x3333333333333333333333333333333333333333",
		UserAddress:     "0x1111111111111111111111111111111111111111",
		RawJSON:         `{"cashIn":"100000000","fee":"0","tokenOut":"1000000000000000000"}`,
	}

	applied, err := repo.ApplyEventProjection(event)
	if err == nil || !strings.Contains(err.Error(), forcedFailure.Error()) {
		t.Fatalf("ApplyEventProjection error = %v, want forced point projection failure", err)
	}
	if applied {
		t.Fatal("event must not be marked applied after a referral reward failure")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("transaction expectations: %v", err)
	}
}
