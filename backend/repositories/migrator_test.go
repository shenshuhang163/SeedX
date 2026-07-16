package repositories

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestSplitSQLStatements(t *testing.T) {
	input := `
		-- create a table;
		CREATE TABLE example (id INT, note VARCHAR(255));
		INSERT INTO example (id, note) VALUES (1, 'keeps; semicolon');
		/* ignored; block comment */
		SET @stmt = 'ALTER TABLE example ADD COLUMN name VARCHAR(32)';
		PREPARE stmt FROM @stmt;
		EXECUTE stmt;
	`
	got := SplitSQLStatements(input)
	want := []string{
		"CREATE TABLE example (id INT, note VARCHAR(255))",
		"INSERT INTO example (id, note) VALUES (1, 'keeps; semicolon')",
		"SET @stmt = 'ALTER TABLE example ADD COLUMN name VARCHAR(32)'",
		"PREPARE stmt FROM @stmt",
		"EXECUTE stmt",
	}
	if len(got) != len(want) {
		t.Fatalf("statement count = %d, want %d: %#v", len(got), len(want), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("statement %d = %q, want %q", i, got[i], want[i])
		}
	}
}

func TestPlanMigrationsRejectsAppliedChecksumDrift(t *testing.T) {
	dir := t.TempDir()
	writeMigration(t, dir, "001_example.sql", "CREATE TABLE IF NOT EXISTS example (id INT);")

	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	mock.ExpectExec("CREATE TABLE IF NOT EXISTS schema_migrations").WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectQuery("SELECT checksum FROM schema_migrations").WithArgs("001_example.sql").
		WillReturnRows(sqlmock.NewRows([]string{"checksum"}).AddRow(strings.Repeat("0", 64)))

	store := &Store{db: db, runner: db, enabled: true}
	if _, err := PlanMigrations(store, dir); err == nil || !strings.Contains(err.Error(), "checksum differs") {
		t.Fatalf("PlanMigrations error = %v, want checksum drift rejection", err)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestRunMigrationsExecutesSessionGuardOnPinnedConnection(t *testing.T) {
	dir := t.TempDir()
	writeMigration(t, dir, "001_session_guard.sql", `
		SET @seedx_ddl = 'SELECT 1';
		PREPARE seedx_stmt FROM @seedx_ddl;
		EXECUTE seedx_stmt;
		DEALLOCATE PREPARE seedx_stmt;
	`)

	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	mock.ExpectExec("CREATE TABLE IF NOT EXISTS schema_migrations").WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectQuery("SELECT checksum FROM schema_migrations").WithArgs("001_session_guard.sql").
		WillReturnRows(sqlmock.NewRows([]string{"checksum"}))
	mock.ExpectExec("SET @seedx_ddl = 'SELECT 1'").WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectExec("PREPARE seedx_stmt FROM @seedx_ddl").WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectExec("EXECUTE seedx_stmt").WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectExec("DEALLOCATE PREPARE seedx_stmt").WillReturnResult(sqlmock.NewResult(0, 0))
	mock.ExpectExec("INSERT INTO schema_migrations").WillReturnResult(sqlmock.NewResult(1, 1))

	store := &Store{db: db, runner: db, enabled: true}
	result, err := RunMigrations(store, dir)
	if err != nil {
		t.Fatalf("RunMigrations: %v", err)
	}
	if len(result.Applied) != 1 || result.Applied[0].Version != "001_session_guard.sql" {
		t.Fatalf("unexpected result: %#v", result)
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestSplitSQLStatementsStripsUTF8BOMBeforeLeadingComment(t *testing.T) {
	input := "\uFEFF-- baseline schema\nCREATE TABLE example (id INT);"

	got := SplitSQLStatements(input)
	if len(got) != 1 || got[0] != "CREATE TABLE example (id INT)" {
		t.Fatalf("statements = %#v, want the CREATE TABLE statement without BOM or comment", got)
	}
}

func TestLintMigrationFilesRejectsDuplicate010Prefix(t *testing.T) {
	dir := t.TempDir()
	writeMigration(t, dir, "010_alpha.sql", "CREATE TABLE IF NOT EXISTS alpha (id INT);")
	writeMigration(t, dir, "010_beta.sql", "CREATE TABLE IF NOT EXISTS beta (id INT);")

	report, err := LintMigrationFiles(dir, nil)
	if err != nil {
		t.Fatalf("lint migrations: %v", err)
	}
	if !report.HasErrors() {
		t.Fatalf("expected duplicate 010 prefix to fail: %#v", report.Issues)
	}
	if len(report.Issues) != 1 || report.Issues[0].Severity != "error" || !strings.Contains(report.Issues[0].Message, "duplicate migration numeric prefix 010") {
		t.Fatalf("unexpected lint issues: %#v", report.Issues)
	}
}

func TestLintMigrationFilesRejectsNewDuplicatePrefix(t *testing.T) {
	dir := t.TempDir()
	writeMigration(t, dir, "020_alpha.sql", "CREATE TABLE IF NOT EXISTS alpha (id INT);")
	writeMigration(t, dir, "020_beta.sql", "CREATE TABLE IF NOT EXISTS beta (id INT);")

	report, err := LintMigrationFiles(dir, nil)
	if err != nil {
		t.Fatalf("lint migrations: %v", err)
	}
	if !report.HasErrors() {
		t.Fatalf("expected duplicate non-historical prefix to fail: %#v", report.Issues)
	}
}

func TestLintMigrationFilesRejectsDangerousSQL(t *testing.T) {
	dir := t.TempDir()
	writeMigration(t, dir, "020_bad.sql", "DELETE FROM users;")

	report, err := LintMigrationFiles(dir, nil)
	if err != nil {
		t.Fatalf("lint migrations: %v", err)
	}
	if !report.HasErrors() {
		t.Fatalf("expected delete without where to fail: %#v", report.Issues)
	}
}

func TestRepositoryMigrationsLintWithoutErrors(t *testing.T) {
	report, err := LintMigrationFiles(filepath.Join("..", "migrations"), nil)
	if err != nil {
		t.Fatalf("lint repository migrations: %v", err)
	}
	if report.HasErrors() {
		t.Fatalf("expected repository migrations to have no errors: %#v", report.Issues)
	}
}

func writeMigration(t *testing.T, dir, name, sql string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(sql), 0o600); err != nil {
		t.Fatalf("write migration: %v", err)
	}
}
