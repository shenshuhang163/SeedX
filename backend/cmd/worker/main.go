package main

import (
	"context"
	"encoding/json"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum/common"

	"seedx-launchpad/backend/chain"
	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/jobs"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
	"seedx-launchpad/backend/services"
)

func main() {
	logger := log.New(os.Stdout, "[worker] ", log.LstdFlags)
	services.ConfigureRPCObservability(logger)
	store, err := repositories.InitStore()
	if err != nil {
		logger.Printf("mysql disabled due to init error: %v", err)
	} else {
		app.SetStore(store)
		defer store.Close()
	}

	checks := services.RuntimeConfigChecks()
	logRuntimeConfigChecks(logger, checks)
	if errors := services.RuntimeConfigErrorMessages(checks); services.StrictRuntimeConfigEnabled() && len(errors) > 0 {
		logger.Fatalf("strict runtime config validation failed: %s", strings.Join(errors, "; "))
	}
	chainID, _ := web.AppConfig.Int64("chain_id")
	if chainID == 0 {
		chainID = 56
	}
	rpcURL := strings.TrimSpace(web.AppConfig.DefaultString("chain_rpc_url", ""))
	platformAddress := strings.TrimSpace(web.AppConfig.DefaultString("chain_platform_contract", ""))

	var reader chain.ProjectChainReader
	var scanner *chain.EventScanner
	if enabled, _ := web.AppConfig.Bool("chain_enabled"); enabled && rpcURL != "" {
		if rpcReader, err := chain.NewRPCProjectChainReader(rpcURL, chainID, strings.TrimSpace(web.AppConfig.DefaultString("chain_uniswap_v4_state_view", ""))); err == nil {
			reader = rpcReader
		} else {
			logger.Printf("rpc reader disabled: %v", err)
		}
		if rpcScanner, err := chain.NewEventScanner(rpcURL, chainID); err == nil {
			scanner = rpcScanner
		} else {
			logger.Printf("event scanner disabled: %v", err)
		}
	}
	if reader == nil {
		logger.Fatalf("chain reader unavailable; mainnet worker requires RPC access")
	}

	repo := repositories.NewIndexerRepository(app.Store())
	indexer := jobs.NewPersistentEventIndexer(reader, scanner, repo, chainID, platformAddress, logger)

	projectAddresses := initialProjectAddresses(logger)
	if len(projectAddresses) == 0 && logger != nil {
		logger.Printf("no initial project addresses configured; worker will still scan platform events")
	}

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	if strings.EqualFold(os.Getenv("WORKER_RUN_ONCE"), "true") {
		logger.Printf("running event indexer once")
		if err := indexer.RunOnce(ctx, projectAddresses); err != nil {
			logger.Fatalf("worker run once failed: %v", err)
		}
		logger.Printf("worker run once finished")
		return
	}

	interval := configuredWorkerInterval()
	logger.Printf("starting event indexer loop interval=%s", interval)
	if err := indexer.RunLoop(ctx, interval, projectAddresses); err != nil && err != context.Canceled {
		logger.Fatalf("worker stopped with error: %v", err)
	}
	logger.Printf("worker stopped")
}

func configuredWorkerInterval() time.Duration {
	seconds, err := web.AppConfig.Int("indexer_loop_interval_seconds")
	if err != nil || seconds <= 0 {
		seconds = 30
	}
	return time.Duration(seconds) * time.Second
}

func logRuntimeConfigChecks(logger *log.Logger, checks []models.RuntimeConfigCheck) {
	if logger == nil {
		return
	}
	for _, check := range checks {
		if check.Status == "ok" {
			continue
		}
		logger.Printf("runtime config %s [%s]: %s", check.Name, check.Status, check.Message)
	}
}

func initialProjectAddresses(logger *log.Logger) []string {
	addresses := []string{}
	for _, raw := range []string{
		os.Getenv("CHAIN_PROJECT_ADDRESSES"),
		web.AppConfig.DefaultString("chain_project_addresses", ""),
	} {
		addresses = appendProjectAddresses(addresses, raw)
	}

	if latest := latestProjectFromDeployment(logger); latest != "" {
		addresses = appendProjectAddresses(addresses, latest)
	}
	return addresses
}

func appendProjectAddresses(base []string, raw string) []string {
	seen := map[string]bool{}
	for _, address := range base {
		seen[strings.ToLower(address)] = true
	}

	for _, part := range strings.Split(raw, ",") {
		address := strings.ToLower(strings.TrimSpace(part))
		if address == "" || !common.IsHexAddress(address) || seen[address] {
			continue
		}
		seen[address] = true
		base = append(base, address)
	}
	return base
}

func latestProjectFromDeployment(logger *log.Logger) string {
	wd, err := os.Getwd()
	if err != nil {
		return ""
	}
	deploymentFile := filepath.Base(strings.TrimSpace(web.AppConfig.DefaultString("chain_deployment_file", "robinhood-mainnet.json")))
	candidates := []string{
		filepath.Join(wd, "deployments", deploymentFile),
		filepath.Join(wd, "..", "deployments", deploymentFile),
		filepath.Join(wd, "..", "..", "deployments", deploymentFile),
	}
	for _, path := range candidates {
		raw, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		var deployment models.SeedXDeployment
		if err := json.Unmarshal(raw, &deployment); err != nil {
			if logger != nil {
				logger.Printf("failed to parse deployment file %s: %v", path, err)
			}
			continue
		}
		latest := strings.ToLower(strings.TrimSpace(deployment.LatestProject))
		if common.IsHexAddress(latest) {
			return latest
		}
	}
	return ""
}
