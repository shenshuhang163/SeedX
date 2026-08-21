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

	if err := repo.insertTierEconomicPolicyAudit(event); err != nil {
		t.Fatalf("insertTierEconomicPolicyAudit: %v", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatalf("sql expectations: %v", err)
	}
}
