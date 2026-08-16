package repositories

import (
	"testing"
	"time"

	"github.com/DATA-DOG/go-sqlmock"

	"seedx-launchpad/backend/models"
)

func TestPointMultiplierPrefersProjectOverride(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	store := &Store{db: db, runner: db, enabled: true}
	repo := NewIndexerRepository(store)
	project := "0x7dad51ee31040da59a7fe5ff60b3e8fd499d1d31"
	tier := "0x8ba13e97c182dded16b38dca767cb7eec95abf53928bb8e0159c1d24ea7b18e4"
	projectKey := models.ProjectPointMultiplierConfigPrefix + project
	tierKey := models.PointMultiplierConfigPrefix + tier

	mock.ExpectQuery("SELECT scale_tier FROM projects").WithArgs(project).
		WillReturnRows(sqlmock.NewRows([]string{"scale_tier"}).AddRow(tier))
	mock.ExpectQuery("SELECT JSON_UNQUOTE").
		WithArgs(projectKey, tierKey, sqlmock.AnyArg(), projectKey).
		WillReturnRows(sqlmock.NewRows([]string{"multiplier"}).AddRow("2.5"))

	got, err := repo.pointMultiplier(project, time.Now().UTC())
	if err != nil {
		t.Fatal(err)
	}
	if got != "2.5" {
		t.Fatalf("point multiplier = %s, want project override 2.5", got)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
