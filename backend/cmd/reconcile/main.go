package main

import (
	"flag"
	"log"
	"os"
	"strings"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum/common"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/repositories"
	"seedx-launchpad/backend/services"
)

func main() {
	logger := log.New(os.Stdout, "[reconcile] ", log.LstdFlags)
	apply := flag.Bool("apply", false, "reset and replay indexed event-derived read models")
	dryRun := flag.Bool("dry-run", false, "scan indexed events without replaying derived read models")
	project := flag.String("project", "", "optional project address to reconcile")
	chainIDFlag := flag.Int64("chain-id", 0, "chain id to reconcile; defaults to app.conf chain_id")
	flag.Parse()

	store, err := repositories.InitStore()
	if err != nil {
		logger.Fatalf("mysql init failed: %v", err)
	}
	app.SetStore(store)
	defer store.Close()

	repo := repositories.NewIndexerRepository(app.Store())
	if !repo.IsAvailable() {
		logger.Fatalf("mysql store unavailable; set mysql_enabled=true and mysql_dsn before reconciling")
	}

	for _, check := range services.RuntimeConfigChecks() {
		if check.Status != "ok" {
			logger.Printf("runtime config %s [%s]: %s", check.Name, check.Status, check.Message)
		}
	}

	chainID := *chainIDFlag
	if chainID == 0 {
		chainID, _ = web.AppConfig.Int64("chain_id")
	}
	if chainID == 0 {
		chainID = 56
	}

	projectAddress := strings.ToLower(strings.TrimSpace(*project))
	if projectAddress != "" && !common.IsHexAddress(projectAddress) {
		logger.Fatalf("invalid project address: %s", projectAddress)
	}

	events, err := repo.ListIndexedChainEvents(chainID, projectAddress)
	if err != nil {
		logger.Fatalf("list indexed events failed: %v", err)
	}
	logger.Printf("loaded %d indexed events for chain %d", len(events), chainID)
	if projectAddress != "" {
		logger.Printf("scope project=%s", projectAddress)
	}

	if *dryRun || !*apply {
		logger.Printf("dry run only; rerun with -apply to reset and replay derived read models")
		return
	}

	report, err := repo.ReplayIndexedEvents(events, projectAddress)
	if err != nil {
		logger.Fatalf("replay indexed events failed: %v", err)
	}
	logger.Printf("replay finished; applied=%d skipped=%d last_block=%d last_tx=%s",
		report.AppliedEvents, report.SkippedEvents, report.LastBlockNumber, report.LastTxHash)
	for eventName, count := range report.EventCounts {
		logger.Printf("event_count %s=%d", eventName, count)
	}
}
