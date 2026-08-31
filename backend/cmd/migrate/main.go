package main

import (
	"context"
	"flag"
	"log"
	"os"
	"path/filepath"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/repositories"
)

func main() {
	logger := log.New(os.Stdout, "[migrate] ", log.LstdFlags)
	apply := flag.Bool("apply", false, "apply pending migrations")
	dryRun := flag.Bool("dry-run", false, "plan migrations without applying them")
	lint := flag.Bool("lint", false, "lint migration files and applied checksums")
	resetMainnet := flag.Bool("reset-mainnet", false, "drop all tables and reapply the SeedX Robinhood mainnet baseline; requires SEEDX_MAINNET_RESET_CONFIRM=SEEDX_ROBINHOOD_MAINNET_20260831")
	dir := flag.String("dir", "", "migrations directory; defaults to backend/migrations")
	flag.Parse()

	migrationsDir, err := resolveMigrationsDir(*dir)
	if err != nil {
		logger.Fatalf("resolve migrations dir failed: %v", err)
	}

	var store *repositories.Store
	if !*lint || shouldUseStoreForLint() {
		store, err = repositories.InitStore()
		if err != nil {
			if *lint {
				logger.Printf("mysql unavailable for checksum lint: %v", err)
			} else {
				logger.Fatalf("mysql init failed: %v", err)
			}
		} else {
			app.SetStore(store)
			defer store.Close()
		}
	}

	if *lint {
		report, err := repositories.LintMigrationFiles(migrationsDir, store)
		if err != nil {
			logger.Fatalf("lint migrations failed: %v", err)
		}
		if len(report.Issues) == 0 {
			logger.Printf("migration lint passed with no issues")
			return
		}
		for _, issue := range report.Issues {
			logger.Printf("%s %s: %s", issue.Severity, issue.Version, issue.Message)
		}
		if report.HasErrors() {
			logger.Fatalf("migration lint failed")
		}
		logger.Printf("migration lint passed with warnings=%d", len(report.Issues))
		return
	}

	if store == nil || !store.Enabled() {
		logger.Fatalf("mysql store unavailable; set mysql_enabled=true and mysql_dsn before migrating")
	}

	if *resetMainnet {
		if os.Getenv("SEEDX_MAINNET_RESET_CONFIRM") != "SEEDX_ROBINHOOD_MAINNET_20260831" {
			logger.Fatalf("refusing mainnet reset; set SEEDX_MAINNET_RESET_CONFIRM=SEEDX_ROBINHOOD_MAINNET_20260831")
		}
		if !*apply {
			logger.Fatalf("mainnet reset requires -apply")
		}
		if err := resetDatabase(store); err != nil {
			logger.Fatalf("reset database failed: %v", err)
		}
		logger.Printf("SeedX Robinhood mainnet 20260831 database reset completed; applying baseline migrations")
	}

	if *dryRun || !*apply {
		plan, err := repositories.PlanMigrations(store, migrationsDir)
		if err != nil {
			logger.Fatalf("plan migrations failed: %v", err)
		}
		pending := 0
		for _, item := range plan {
			status := "pending"
			if item.Applied {
				status = "applied"
			} else {
				pending++
			}
			logger.Printf("%s %s checksum=%s", status, item.Version, item.Checksum)
		}
		logger.Printf("dry run finished; pending=%d; rerun with -apply to execute", pending)
		return
	}

	result, err := repositories.RunMigrations(store, migrationsDir)
	if err != nil {
		logger.Fatalf("run migrations failed: %v", err)
	}
	for _, item := range result.Skipped {
		logger.Printf("skipped %s", item.Version)
	}
	for _, item := range result.Applied {
		logger.Printf("applied %s checksum=%s", item.Version, item.Checksum)
	}
	logger.Printf("migration finished; planned=%d applied=%d skipped=%d", len(result.Planned), len(result.Applied), len(result.Skipped))
}

func resetDatabase(store *repositories.Store) (returnErr error) {
	ctx := context.Background()
	conn, err := store.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()

	rows, err := conn.QueryContext(ctx, `
		SELECT TABLE_NAME
		FROM INFORMATION_SCHEMA.TABLES
		WHERE TABLE_SCHEMA = DATABASE()
		  AND TABLE_TYPE = 'BASE TABLE'
	`)
	if err != nil {
		return err
	}
	defer rows.Close()
	tables := []string{}
	for rows.Next() {
		var table string
		if err := rows.Scan(&table); err != nil {
			return err
		}
		tables = append(tables, table)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	if err := rows.Close(); err != nil {
		return err
	}

	if _, err := conn.ExecContext(ctx, "SET FOREIGN_KEY_CHECKS=0"); err != nil {
		return err
	}
	defer func() {
		if _, err := conn.ExecContext(ctx, "SET FOREIGN_KEY_CHECKS=1"); returnErr == nil && err != nil {
			returnErr = err
		}
	}()
	for _, table := range tables {
		if _, err := conn.ExecContext(ctx, "DROP TABLE IF EXISTS `"+table+"`"); err != nil {
			return err
		}
	}
	return nil
}

func resolveMigrationsDir(raw string) (string, error) {
	if raw != "" {
		return filepath.Abs(raw)
	}
	wd, err := os.Getwd()
	if err != nil {
		return "", err
	}
	candidates := []string{
		filepath.Join(wd, "migrations"),
		filepath.Join(wd, "backend", "migrations"),
		filepath.Join(wd, "..", "migrations"),
		filepath.Join(wd, "..", "backend", "migrations"),
	}
	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && info.IsDir() {
			return filepath.Abs(candidate)
		}
	}
	return filepath.Abs(filepath.Join(wd, "migrations"))
}

func shouldUseStoreForLint() bool {
	value := os.Getenv("MIGRATION_LINT_CHECKSUMS")
	return value == "1" || value == "true" || value == "TRUE"
}
