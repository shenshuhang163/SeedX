package repositories

import (
	"database/sql"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
	"seedx-launchpad/backend/models"
)

func TestPlatformRevenueHistoryUniqueColumns(t *testing.T) {
	matcher := sqlmock.QueryMatcherFunc(func(_, query string) error {
		for _, branch := range strings.Split(query, " UNION ALL ") {
			start := strings.Index(branch, "SELECT id,")
			end := strings.Index(branch, " FROM platform_revenue_")
			if start < 0 || end < start {
				return fmt.Errorf("missing revenue projection: %s", branch)
			}
			seen := map[string]bool{}
			columns := strings.Split(branch[start+len("SELECT "):end], ",")
			if len(columns) != 19 {
				return fmt.Errorf("unexpected column count: %d", len(columns))
			}
			for _, column := range columns {
				parts := strings.Fields(column)
				name := parts[len(parts)-1]
				if seen[name] {
					return fmt.Errorf("duplicate derived-table column: %s", name)
				}
				seen[name] = true
			}
		}
		return nil
	})
	for mask := 0; mask < 8; mask++ {
		t.Run(fmt.Sprint(mask), func(t *testing.T) {
			db, mock, err := sqlmock.New(sqlmock.QueryMatcherOption(matcher))
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			var types []string
			for i, kind := range []string{"claim", "batch", "forward"} {
				if mask&(1<<i) != 0 {
					types = append(types, kind)
				}
			}
			mock.ExpectQuery("count").WillReturnRows(sqlmock.NewRows([]string{"total"}).AddRow(0))
			mock.ExpectQuery("page").WillReturnRows(sqlmock.NewRows([]string{"id"}))
			repo := NewAdminRepository(&Store{db: db, runner: db, enabled: true})
			if _, err := repo.ListPlatformRevenueHistory(models.PlatformRevenueHistoryQuery{RecordTypes: types}); err != nil {
				t.Fatal(err)
			}
			if err := mock.ExpectationsWereMet(); err != nil {
				t.Fatal(err)
			}
		})
	}
}

// Optional real-MySQL regression check, restricted to a read-only transaction.
func TestPlatformRevenueHistoryMySQLReadOnly(t *testing.T) {
	dsn := os.Getenv("SEEDX_TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("SEEDX_TEST_MYSQL_DSN not set")
	}
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	tx, err := db.BeginTx(t.Context(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	repo := NewAdminRepository(&Store{db: db, runner: tx, enabled: true})
	for mask := 0; mask < 8; mask++ {
		var types []string
		for i, kind := range []string{"claim", "batch", "forward"} {
			if mask&(1<<i) != 0 {
				types = append(types, kind)
			}
		}
		for _, order := range []string{"asc", "desc"} {
			for _, offset := range []int{0, 50} {
				_, err := repo.ListPlatformRevenueHistory(models.PlatformRevenueHistoryQuery{RecordTypes: types, SortOrder: order, Limit: 50, Offset: offset})
				if err != nil {
					t.Fatalf("types=%v order=%s offset=%d: %v", types, order, offset, err)
				}
			}
		}
	}
}
