package repositories

import (
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"

	"seedx-launchpad/backend/models"
)

func TestCreditPointAccountPersistsLevelAchievementTime(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("create sql mock: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	store := &Store{db: db, runner: db, enabled: true}
	repo := NewIndexerRepository(store)
	achievedAt := time.Date(2026, 8, 8, 1, 2, 3, 0, time.UTC)
	address := "0x1111111111111111111111111111111111111111"

	mock.ExpectExec("INSERT IGNORE INTO point_accounts").
		WithArgs(address).
		WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectQuery("SELECT effective_points, base_points, direct_referral_reward, team_operation_reward, personal_level").
		WithArgs(address).
		WillReturnRows(sqlmock.NewRows([]string{
			"effective_points", "base_points", "direct_referral_reward", "team_operation_reward", "personal_level",
		}).AddRow("9999.500000", "9999.500000", "0.000000", "0.000000", "L0"))
	mock.ExpectExec("UPDATE point_accounts").
		WithArgs("10000.500000", "10000.500000", "0.000000", "0.000000", true, achievedAt, "L1", address).
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec("INSERT IGNORE INTO point_level_history").
		WithArgs(address, "L0", "L1", "10000.500000", nil, uint64(9), achievedAt).
		WillReturnResult(sqlmock.NewResult(1, 1))

	err = repo.creditPointAccount(pointCredit{
		Address: address, SourceType: "base_buy", Points: "1.000000",
		LogIndex: 9, BlockTime: achievedAt,
	}, "1.000000")
	if err != nil {
		t.Fatalf("credit point account: %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("SQL expectations: %v", err)
	}
}

func TestPointProjectionHorizonUsesPersistedTimes(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("create sql mock: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	createdAt := time.Date(2026, 8, 8, 2, 0, 0, 0, time.UTC)
	boundAt := time.Date(2026, 8, 8, 1, 0, 0, 0, time.UTC)
	mock.ExpectQuery("SELECT MAX\\(created_at\\), MAX\\(referrer_bound_at\\) FROM users").
		WillReturnRows(sqlmock.NewRows([]string{"created_at", "referrer_bound_at"}).AddRow(createdAt, boundAt))

	events := []models.IndexedChainEvent{{EventName: "Buy", BlockTime: "2026-08-07T12:00:00Z"}}
	got, err := pointProjectionHorizon(db, events)
	if err != nil {
		t.Fatalf("point projection horizon: %v", err)
	}
	if !got.Equal(createdAt) {
		t.Fatalf("horizon = %s, want %s", got, createdAt)
	}
}

func TestPledgePointBaseUsesGovernanceEventOrderWithinBlock(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("create sql mock: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	store := &Store{db: db, runner: db, enabled: true}
	repo := NewIndexerRepository(store)
	project := "0x3333333333333333333333333333333333333333"
	mock.ExpectQuery("executed_block_number < \\?").
		WithArgs(project, uint64(100), uint64(100), uint(5)).
		WillReturnRows(sqlmock.NewRows([]string{"new_value"}))
	mock.ExpectQuery("SELECT old_value FROM project_governance_proposals").
		WithArgs(project).
		WillReturnRows(sqlmock.NewRows([]string{"old_value"}).AddRow("10000"))

	got, err := repo.pledgePointBase(project, "2026-08-08T00:00:00Z", "80000000", "21000000", 100, 5)
	if err != nil || got != "20" {
		t.Fatalf("pledge point base = %s, err=%v, want 20", got, err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("SQL expectations: %v", err)
	}
}

func TestListDirectReferralsReturnsRewardEarnedFromEachChild(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("create sql mock: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	store := &Store{db: db, runner: db, enabled: true}
	repo := NewPointRepository(store)
	address := "0x1111111111111111111111111111111111111111"
	child := "0x2222222222222222222222222222222222222222"
	joinedAt := time.Date(2026, 8, 8, 3, 0, 0, 0, time.UTC)

	mock.ExpectQuery("SELECT COUNT\\(1\\) FROM users WHERE referrer_address = \\?").
		WithArgs(address).
		WillReturnRows(sqlmock.NewRows([]string{"count"}).AddRow(1))
	mock.ExpectQuery("SELECT u.address, COALESCE\\(u.invite_code").
		WithArgs(address, address, 30, 0).
		WillReturnRows(sqlmock.NewRows([]string{
			"address", "invite_code", "joined_at", "effective_points", "personal_level", "base_points", "referral_reward",
		}).AddRow(child, "ABCDEFGH2", joinedAt, "120.000000", "L0", "100.000000", "10.000000"))

	page, err := repo.ListDirectReferrals(address, 30, 0)
	if err != nil {
		t.Fatalf("list direct referrals: %v", err)
	}
	if len(page.Items) != 1 || page.Items[0].ReferralReward != "10.000000" || page.Items[0].JoinedAt != joinedAt.Format(time.RFC3339) {
		t.Fatalf("unexpected direct referral item: %#v", page.Items)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("SQL expectations: %v", err)
	}
}
