package repositories

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

type MigrationPlanItem struct {
	Version  string
	Path     string
	Checksum string
	Applied  bool
}

type MigrationResult struct {
	Planned []MigrationPlanItem
	Applied []MigrationPlanItem
	Skipped []MigrationPlanItem
}

type MigrationLintIssue struct {
	Severity string
	Version  string
	Message  string
}

type MigrationLintReport struct {
	Issues []MigrationLintIssue
}

func (r MigrationLintReport) HasErrors() bool {
	for _, issue := range r.Issues {
		if issue.Severity == "error" {
			return true
		}
	}
	return false
}

func PlanMigrations(store *Store, migrationsDir string) ([]MigrationPlanItem, error) {
	if store == nil || !store.Enabled() {
		return nil, errors.New("mysql store unavailable")
	}
	files, err := migrationFiles(migrationsDir)
	if err != nil {
		return nil, err
	}
	if err := ensureSchemaMigrations(store.DB()); err != nil {
		return nil, err
	}

	plan := make([]MigrationPlanItem, 0, len(files))
	for _, path := range files {
		raw, err := os.ReadFile(path)
		if err != nil {
			return nil, err
		}
		version := filepath.Base(path)
		checksum := sha256Hex(raw)
		applied, appliedChecksum, err := migrationState(store.DB(), version)
		if err != nil {
			return nil, err
		}
		if applied && !strings.EqualFold(appliedChecksum, checksum) {
			return nil, fmt.Errorf("applied migration %s checksum differs from file on disk", version)
		}
		plan = append(plan, MigrationPlanItem{
			Version:  version,
			Path:     path,
			Checksum: checksum,
			Applied:  applied,
		})
	}
	return plan, nil
}

func RunMigrations(store *Store, migrationsDir string) (MigrationResult, error) {
	result := MigrationResult{}
	if store == nil || !store.Enabled() {
		return result, errors.New("mysql store unavailable")
	}
	plan, err := PlanMigrations(store, migrationsDir)
	if err != nil {
		return result, err
	}
	result.Planned = plan

	for _, item := range plan {
		if item.Applied {
			result.Skipped = append(result.Skipped, item)
			continue
		}
		raw, err := os.ReadFile(item.Path)
		if err != nil {
			return result, err
		}
		statements := SplitSQLStatements(string(raw))
		ctx := context.Background()
		if err := func() error {
			// DDL auto-commits in MySQL, so resumable migrations use session-scoped
			// information_schema guards. Pin every statement to one connection so
			// PREPARE/EXECUTE and user variables cannot move across pooled sessions.
			conn, err := store.db.Conn(ctx)
			if err != nil {
				return err
			}
			defer conn.Close()

			for index, statement := range statements {
				if strings.TrimSpace(statement) == "" {
					continue
				}
				if _, err := conn.ExecContext(ctx, statement); err != nil {
					return fmt.Errorf("apply %s statement %d: %w", item.Version, index+1, err)
				}
			}
			if _, err := conn.ExecContext(ctx, `
				INSERT INTO schema_migrations (version, checksum, applied_at)
				VALUES (?, ?, ?)
				ON DUPLICATE KEY UPDATE checksum = VALUES(checksum)
			`, item.Version, item.Checksum, time.Now().UTC()); err != nil {
				return fmt.Errorf("record %s: %w", item.Version, err)
			}
			return nil
		}(); err != nil {
			return result, err
		}
		result.Applied = append(result.Applied, item)
	}
	return result, nil
}

func LintMigrationFiles(migrationsDir string, store *Store) (MigrationLintReport, error) {
	files, err := migrationFiles(migrationsDir)
	if err != nil {
		return MigrationLintReport{}, err
	}
	report := MigrationLintReport{}
	prefixes := map[string][]string{}
	for _, path := range files {
		version := filepath.Base(path)
		prefix := migrationNumericPrefix(version)
		if prefix == "" {
			report.Issues = append(report.Issues, MigrationLintIssue{
				Severity: "error",
				Version:  version,
				Message:  "migration filename must start with a numeric prefix",
			})
		} else {
			prefixes[prefix] = append(prefixes[prefix], version)
		}

		raw, err := os.ReadFile(path)
		if err != nil {
			return MigrationLintReport{}, err
		}
		statements := SplitSQLStatements(string(raw))
		if len(statements) == 0 {
			report.Issues = append(report.Issues, MigrationLintIssue{
				Severity: "error",
				Version:  version,
				Message:  "migration contains no executable SQL statements",
			})
		}
		for _, statement := range statements {
			normalized := strings.ToUpper(strings.Join(strings.Fields(statement), " "))
			switch {
			case strings.HasPrefix(normalized, "TRUNCATE "):
				report.Issues = append(report.Issues, MigrationLintIssue{
					Severity: "error",
					Version:  version,
					Message:  "TRUNCATE is not allowed in industrial migrations",
				})
			case strings.HasPrefix(normalized, "DELETE FROM ") && !strings.Contains(normalized, " WHERE "):
				report.Issues = append(report.Issues, MigrationLintIssue{
					Severity: "error",
					Version:  version,
					Message:  "DELETE statements must include an explicit WHERE clause",
				})
			case strings.HasPrefix(normalized, "DROP TABLE ") && !strings.Contains(normalized, "IF EXISTS"):
				report.Issues = append(report.Issues, MigrationLintIssue{
					Severity: "error",
					Version:  version,
					Message:  "DROP TABLE must use IF EXISTS and be called out as destructive",
				})
			case strings.HasPrefix(normalized, "ALTER TABLE ") &&
				!strings.Contains(normalized, " MODIFY ") &&
				!strings.Contains(normalized, "IF NOT EXISTS") &&
				!strings.Contains(normalized, "INFORMATION_SCHEMA"):
				report.Issues = append(report.Issues, MigrationLintIssue{
					Severity: "warning",
					Version:  version,
					Message:  "ALTER TABLE is not visibly idempotent; guard with information_schema when possible",
				})
			}
		}
	}

	for prefix, versions := range prefixes {
		if len(versions) <= 1 {
			continue
		}
		sort.Strings(versions)
		message := fmt.Sprintf("duplicate migration numeric prefix %s: %s", prefix, strings.Join(versions, ", "))
		report.Issues = append(report.Issues, MigrationLintIssue{
			Severity: "error",
			Version:  prefix,
			Message:  message,
		})
	}

	if store != nil && store.Enabled() {
		checksumIssues, err := lintAppliedMigrationChecksums(store, files)
		if err != nil {
			return MigrationLintReport{}, err
		}
		report.Issues = append(report.Issues, checksumIssues...)
	}
	sort.SliceStable(report.Issues, func(i, j int) bool {
		if report.Issues[i].Severity != report.Issues[j].Severity {
			return report.Issues[i].Severity == "error"
		}
		return report.Issues[i].Version < report.Issues[j].Version
	})
	return report, nil
}

func SplitSQLStatements(input string) []string {
	input = strings.TrimPrefix(input, "\uFEFF")
	statements := []string{}
	var builder strings.Builder
	var quote rune
	escaped := false
	lineComment := false
	blockComment := false
	runes := []rune(input)

	for i := 0; i < len(runes); i++ {
		ch := runes[i]
		next := rune(0)
		if i+1 < len(runes) {
			next = runes[i+1]
		}

		if lineComment {
			if ch == '\n' {
				lineComment = false
				builder.WriteRune(ch)
			}
			continue
		}
		if blockComment {
			if ch == '*' && next == '/' {
				blockComment = false
				i++
			}
			continue
		}
		if quote == 0 && ch == '-' && next == '-' {
			prevWhitespace := i == 0 || runes[i-1] == '\n' || runes[i-1] == '\r' || runes[i-1] == ' ' || runes[i-1] == '\t'
			afterMarker := i+2 >= len(runes) || runes[i+2] == ' ' || runes[i+2] == '\t' || runes[i+2] == '\r' || runes[i+2] == '\n'
			if prevWhitespace && afterMarker {
				lineComment = true
				i++
				continue
			}
		}
		if quote == 0 && ch == '#' {
			lineComment = true
			continue
		}
		if quote == 0 && ch == '/' && next == '*' {
			blockComment = true
			i++
			continue
		}

		builder.WriteRune(ch)
		if quote != 0 {
			if escaped {
				escaped = false
				continue
			}
			if ch == '\\' && quote != '`' {
				escaped = true
				continue
			}
			if ch == quote {
				quote = 0
			}
			continue
		}
		if ch == '\'' || ch == '"' || ch == '`' {
			quote = ch
			continue
		}
		if ch == ';' {
			statement := strings.TrimSpace(strings.TrimSuffix(builder.String(), ";"))
			if statement != "" {
				statements = append(statements, statement)
			}
			builder.Reset()
		}
	}
	statement := strings.TrimSpace(builder.String())
	if statement != "" {
		statements = append(statements, statement)
	}
	return statements
}

func migrationFiles(migrationsDir string) ([]string, error) {
	entries, err := os.ReadDir(migrationsDir)
	if err != nil {
		return nil, err
	}
	files := []string{}
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(strings.ToLower(entry.Name()), ".sql") {
			continue
		}
		files = append(files, filepath.Join(migrationsDir, entry.Name()))
	}
	sort.Strings(files)
	return files, nil
}

func migrationNumericPrefix(version string) string {
	matches := regexp.MustCompile(`^(\d+)_`).FindStringSubmatch(version)
	if len(matches) != 2 {
		return ""
	}
	return matches[1]
}

func lintAppliedMigrationChecksums(store *Store, files []string) ([]MigrationLintIssue, error) {
	if err := ensureSchemaMigrations(store.DB()); err != nil {
		return nil, err
	}
	checksums := map[string]string{}
	for _, path := range files {
		raw, err := os.ReadFile(path)
		if err != nil {
			return nil, err
		}
		checksums[filepath.Base(path)] = sha256Hex(raw)
	}

	rows, err := store.DB().Query(`SELECT version, checksum FROM schema_migrations`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	issues := []MigrationLintIssue{}
	for rows.Next() {
		var version, appliedChecksum string
		if err := rows.Scan(&version, &appliedChecksum); err != nil {
			return nil, err
		}
		currentChecksum, ok := checksums[version]
		if !ok {
			issues = append(issues, MigrationLintIssue{
				Severity: "error",
				Version:  version,
				Message:  "applied migration is missing from the migrations directory",
			})
			continue
		}
		if !strings.EqualFold(currentChecksum, appliedChecksum) {
			issues = append(issues, MigrationLintIssue{
				Severity: "error",
				Version:  version,
				Message:  "applied migration checksum differs from the file on disk",
			})
		}
	}
	return issues, rows.Err()
}

func ensureSchemaMigrations(db sqlRunner) error {
	_, err := db.Exec(`
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version VARCHAR(255) NOT NULL PRIMARY KEY,
			checksum CHAR(64) NOT NULL,
			applied_at DATETIME(3) NOT NULL
		) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
	`)
	return err
}

func migrationState(db sqlRunner, version string) (bool, string, error) {
	var checksum string
	err := db.QueryRow(`SELECT checksum FROM schema_migrations WHERE version = ?`, version).Scan(&checksum)
	if errors.Is(err, sql.ErrNoRows) {
		return false, "", nil
	}
	if err != nil {
		return false, "", err
	}
	return true, checksum, nil
}

func sha256Hex(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}
