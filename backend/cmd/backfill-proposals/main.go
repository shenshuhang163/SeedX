package main

import (
	"log"
	"os"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/repositories"
)

func main() {
	logger := log.New(os.Stdout, "[backfill-proposals] ", log.LstdFlags)

	store, err := repositories.InitStore()
	if err != nil {
		logger.Fatalf("mysql init failed: %v", err)
	}
	if store == nil || !store.Enabled() {
		logger.Fatalf("mysql store unavailable; set mysql_enabled=true and mysql_dsn before running backfill")
	}
	defer store.Close()
	app.SetStore(store)

	repo := repositories.NewProjectRepository(store)
	logger.Printf("starting proposals backfill...")
	if err := repo.BackfillGovernanceProposals(); err != nil {
		logger.Fatalf("backfill failed: %v", err)
	}
	logger.Printf("proposals backfill completed successfully!")
}
