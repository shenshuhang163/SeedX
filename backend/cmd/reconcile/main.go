package main

import (
	"flag"
	"log"
	"os"
	"strings"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum/common"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
	"seedx-launchpad/backend/services"
)

func main() {
	logger := log.New(os.Stdout, "[reconcile] ", log.LstdFlags)
	apply := flag.Bool("apply", false, "reset and replay indexed event-derived read models")
	dryRun := flag.Bool("dry-run", false, "scan indexed events without replaying derived read models")
	project := flag.String("project", "", "optional project address to reconcile")
	pointsOnly := flag.Bool("points-only", false, "rebuild only point, referral-tree and team projections")
	verifyIdempotent := flag.Bool("verify-idempotent", false, "for points-only replay, run twice and require an identical semantic fingerprint")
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
	if *pointsOnly && projectAddress != "" {
		logger.Fatalf("-points-only is global and cannot be combined with -project")
	}
	if *verifyIdempotent && !*pointsOnly {
		logger.Fatalf("-verify-idempotent requires -points-only")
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

	var report *models.IndexedReplayReport
	if *pointsOnly {
		report, err = repo.ReplayPointProjections(events)
	} else {
		report, err = repo.ReplayIndexedEvents(events, projectAddress)
	}
	if err != nil {
		logger.Fatalf("replay indexed events failed: %v", err)
	}
	if *pointsOnly {
		firstFingerprint, fingerprintErr := repo.PointProjectionFingerprint()
		if fingerprintErr != nil {
			logger.Fatalf("fingerprint point projections failed: %v", fingerprintErr)
		}
		logger.Printf("point projection fingerprint=%s", firstFingerprint)
		if *verifyIdempotent {
			report, err = repo.ReplayPointProjections(events)
			if err != nil {
				logger.Fatalf("second point replay failed: %v", err)
			}
			secondFingerprint, fingerprintErr := repo.PointProjectionFingerprint()
			if fingerprintErr != nil {
				logger.Fatalf("fingerprint second point projection failed: %v", fingerprintErr)
			}
			if secondFingerprint != firstFingerprint {
				logger.Fatalf("point replay is not idempotent: first=%s second=%s", firstFingerprint, secondFingerprint)
			}
			logger.Printf("point replay idempotency passed fingerprint=%s", secondFingerprint)
		}
		reconciliation, reconciliationErr := repositories.NewPointRepository(app.Store()).Reconciliation()
		if reconciliationErr != nil {
			logger.Fatalf("reconcile point projections failed: %v", reconciliationErr)
		}
		if !reconciliation.Consistent {
			logger.Fatalf("point projections are inconsistent: accounts=%d teams=%d", reconciliation.AccountMismatchCount, reconciliation.TeamMismatchCount)
		}
		logger.Printf("point reconciliation passed")
	}
	logger.Printf("replay finished; applied=%d skipped=%d last_block=%d last_tx=%s",
		report.AppliedEvents, report.SkippedEvents, report.LastBlockNumber, report.LastTxHash)
	for eventName, count := range report.EventCounts {
		logger.Printf("event_count %s=%d", eventName, count)
	}
}
