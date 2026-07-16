package repositories

import (
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestSaveSessionHashesTokenAndPersistsExpiry(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	repo := NewAuthRepository(&Store{db: db, runner: db, enabled: true})
	address := "0x1111111111111111111111111111111111111111"
	token := "raw-bearer-token"
	expiresAt := time.Date(2026, 7, 16, 12, 0, 0, 0, time.UTC)

	mock.ExpectExec("INSERT IGNORE INTO users").WithArgs(address).
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectExec("INSERT INTO sessions").WithArgs(address, tokenHash(token), expiresAt).
		WillReturnResult(sqlmock.NewResult(1, 1))

	if err := repo.SaveSession(address, token, expiresAt); err != nil {
		t.Fatalf("SaveSession: %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestGetSessionRejectsMissingExpiry(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	repo := NewAuthRepository(&Store{db: db, runner: db, enabled: true})
	mock.ExpectQuery("SELECT s.address, s.expires_at, s.revoked_at, s.created_at").
		WillReturnRows(sqlmock.NewRows([]string{"address", "expires_at", "revoked_at", "created_at", "has_admin_role"}).
			AddRow("0x1111111111111111111111111111111111111111", nil, nil, time.Now().UTC(), false))

	_, _, ok, err := repo.GetSession("raw-bearer-token")
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	if ok {
		t.Fatal("session without expires_at must fail closed")
	}
}

func TestGetSessionAppliesAdminLifetimeToExistingSession(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	repo := NewAuthRepository(&Store{db: db, runner: db, enabled: true})
	createdAt := time.Now().UTC().Add(-time.Hour)
	expiresAt := createdAt.Add(12 * time.Hour)
	mock.ExpectQuery("SELECT s.address, s.expires_at, s.revoked_at, s.created_at").
		WillReturnRows(sqlmock.NewRows([]string{"address", "expires_at", "revoked_at", "created_at", "has_admin_role"}).
			AddRow("0x1111111111111111111111111111111111111111", expiresAt, nil, createdAt, true))

	_, effectiveExpiry, ok, err := repo.GetSession("raw-bearer-token")
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	if ok {
		t.Fatal("admin session older than 30 minutes must be invalid")
	}
	wantExpiry := createdAt.Add(30 * time.Minute)
	if !effectiveExpiry.Equal(wantExpiry) {
		t.Fatalf("effective expiry = %s, want %s", effectiveExpiry, wantExpiry)
	}
}
