package repositories

import (
	"testing"

	"github.com/DATA-DOG/go-sqlmock"

	"seedx-launchpad/backend/models"
)

func TestTierEconomicPolicyVersionClonesCurrentTierProjection(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("create sql mock: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	repo := NewIndexerRepository(&Store{db: db, runner: db, enabled: true})
	event := models.IndexedChainEvent{
		ContractAddress: "0x633a8b7668370dc2444162435c58c1534e488943",
		EventName:       "TierEconomicPolicyUpdated",
		TxHash:          "0x4da7110f928b8849e927438fdd8107d8be5fc2321c65b040e4263fccb6251b92",
		LogIndex:        110,
		BlockNumber:     11535287,
		BlockTime:       "2026-08-21 18:10:00",
		RawJSON:         `{"scaleTier":"0x265a80412072af9b8a45686065947236b4aaaf24e2777b955e2dd9fbae24d854","buyFeeRate":"30000","sellFeeRate":"50000","profitTaxRate":"200000","version":"2"}`,
	}

	mock.ExpectExec("INSERT INTO config_audit_logs").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectExec("INSERT INTO scale_tier_configs").
		WillReturnResult(sqlmock.NewResult(2, 1))
	mock.ExpectExec("UPDATE scale_tier_configs").
		WithArgs("30000", "50000", "200000", "0x265a80412072af9b8a45686065947236b4aaaf24e2777b955e2dd9fbae24d854", uint64(2)).
		WillReturnResult(sqlmock.NewResult(0, 1))

	if err := repo.insertTierEconomicPolicyAudit(event); err != nil {
		t.Fatalf("insertTierEconomicPolicyAudit: %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("sql expectations: %v", err)
	}
}

func TestTierDistributionPolicyVersionClonesCurrentTierProjection(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatalf("create sql mock: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	repo := NewIndexerRepository(&Store{db: db, runner: db, enabled: true})
	event := models.IndexedChainEvent{
		ContractAddress: "0x996693f9efd6ad6852a21e9d32fa5fc53cacb71c",
		EventName:       "TierDistributionPolicyUpdated",
		TxHash:          "0x8ba16df13a1e02c3ec3b32b13482755f1458dfa6691f961f21c01c65936c4cd9",
		LogIndex:        12,
		BlockNumber:     11541490,
		BlockTime:       "2026-08-22 15:20:00",
		RawJSON:         `{"scaleTier":"0x265a80412072af9b8a45686065947236b4aaaf24e2777b955e2dd9fbae24d854","floorBps":"6000","nodeBps":"2000","issuerBps":"1000","platformBps":"1000","version":"3"}`,
	}

	mock.ExpectExec("INSERT INTO config_audit_logs").
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectExec("INSERT INTO scale_tier_configs").
		WithArgs("6000", "2000", "1000", "1000", uint64(3), event.BlockNumber, event.TxHash, event.LogIndex, event.BlockTime, "0x265a80412072af9b8a45686065947236b4aaaf24e2777b955e2dd9fbae24d854").
		WillReturnResult(sqlmock.NewResult(2, 1))

	if err := repo.insertTierDistributionPolicyAudit(event); err != nil {
		t.Fatalf("insertTierDistributionPolicyAudit: %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("sql expectations: %v", err)
	}
}
