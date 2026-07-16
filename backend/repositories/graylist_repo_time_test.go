package repositories

import (
	"database/sql/driver"
	"testing"
	"time"

	"seedx-launchpad/backend/models"

	"github.com/DATA-DOG/go-sqlmock"
)

type beijingUnixTime struct {
	unix int64
}

func (expected beijingUnixTime) Match(value driver.Value) bool {
	actual, ok := value.(time.Time)
	if !ok || actual.Unix() != expected.unix {
		return false
	}
	_, offset := actual.Zone()
	return offset == 8*60*60
}

func TestInsertGraduationAnnouncementUsesBeijingTimeValues(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()

	repo := NewGraylistRepository(&Store{db: db, runner: db, enabled: true})
	mock.ExpectExec("INSERT INTO graduation_announcements").
		WithArgs(
			"0x1111111111111111111111111111111111111111",
			"0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
			beijingUnixTime{unix: 1784038804},
			beijingUnixTime{unix: 1784039104},
			"0",
			"194",
		).
		WillReturnResult(sqlmock.NewResult(1, 1))

	event := models.IndexedChainEvent{
		ProjectAddress: "0x1111111111111111111111111111111111111111",
		TxHash:         "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
		BlockTime:      "2026-07-14 22:20:04.000",
		RawJSON:        `{"announceTime":"1784038804","executableAt":"1784039104","volume30d":"0","turnoverRate":"194"}`,
	}
	if err := repo.InsertGraduationAnnouncementFromEvent(event); err != nil {
		t.Fatal(err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
