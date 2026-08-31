package main

import (
	"context"
	"log"
	"os"
	"os/signal"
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
	"seedx-launchpad/backend/routers"
	"seedx-launchpad/backend/services"
)

func main() {
	services.ConfigureRPCObservability(log.New(os.Stdout, "[server] ", log.LstdFlags))
	store, err := repositories.InitStore()
	if err != nil {
		log.Printf("mysql disabled due to init error: %v", err)
	} else {
		app.SetStore(store)
		defer store.Close()
		if store.Enabled() {
			log.Printf("mysql storage enabled")
		} else {
			log.Printf("mysql storage disabled; Robinhood mainnet read APIs require MySQL")
		}
	}

	checks := services.RuntimeConfigChecks()
	logRuntimeConfigChecks(checks)
	if errors := services.RuntimeConfigErrorMessages(checks); services.StrictRuntimeConfigEnabled() && len(errors) > 0 {
		log.Fatalf("strict runtime config validation failed: %s", strings.Join(errors, "; "))
	}

	// 启用优雅关闭
	web.BConfig.Listen.Graceful = true
	web.BConfig.CopyRequestBody = true
	web.BConfig.Listen.ServerTimeOut = positiveConfigInt64("http_server_timeout_seconds", 30)
	web.BeeApp.Server.IdleTimeout = time.Duration(positiveConfigInt64("http_idle_timeout_seconds", 60)) * time.Second
	web.BeeApp.Server.MaxHeaderBytes = 1 << 20

	// 信号处理: 确保资源清理
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	inlineIndexerEnabled, _ := web.AppConfig.Bool("indexer_inline_enabled")
	if store != nil && store.Enabled() && inlineIndexerEnabled {
		startBackgroundIndexer(ctx, store)
	} else if store != nil && store.Enabled() {
		log.Printf("[server-indexer] inline indexer disabled; standalone worker owns indexing")
	}
	if store != nil && store.Enabled() {
		repo := repositories.NewKlineRepository(store)
		if rebuilt, err := repo.BackfillChartHistory(); err != nil {
			log.Printf("[kline-history] Beijing-aligned history backfill failed: %v", err)
		} else if rebuilt > 0 {
			log.Printf("[kline-history] rebuilt %d project(s)", rebuilt)
		}
	}
	websocketEnabled, _ := web.AppConfig.Bool("websocket_enabled")
	if store != nil && store.Enabled() && websocketEnabled {
		go services.RunKlineBroadcaster(ctx, 2*time.Second, log.New(os.Stdout, "[kline-ws] ", log.LstdFlags))
	}

	routers.Init()
	web.Run()
}

func positiveConfigInt64(key string, fallback int64) int64 {
	value, err := web.AppConfig.Int64(key)
	if err != nil || value <= 0 {
		return fallback
	}
	return value
}

func logRuntimeConfigChecks(checks []models.RuntimeConfigCheck) {
	for _, check := range checks {
		if check.Status == "ok" {
			continue
		}
		log.Printf("runtime config %s [%s]: %s", check.Name, check.Status, check.Message)
	}
}

func startBackgroundIndexer(ctx context.Context, store *repositories.Store) {
	if store == nil || !store.Enabled() {
		return
	}

	chainID, _ := web.AppConfig.Int64("chain_id")
	if chainID == 0 {
		chainID = 56
	}
	rpcURL := strings.TrimSpace(web.AppConfig.DefaultString("chain_rpc_url", ""))
	platformAddress := strings.TrimSpace(web.AppConfig.DefaultString("chain_platform_contract", ""))

	var reader chain.ProjectChainReader
	var scanner *chain.EventScanner
	enabled, _ := web.AppConfig.Bool("chain_enabled")
	if enabled && rpcURL != "" {
		if rpcReader, err := chain.NewRPCProjectChainReader(rpcURL, chainID, strings.TrimSpace(web.AppConfig.DefaultString("chain_uniswap_v4_state_view", ""))); err == nil {
			reader = rpcReader
		}
		if rpcScanner, err := chain.NewEventScanner(rpcURL, chainID); err == nil {
			scanner = rpcScanner
		}
	}

	if reader == nil {
		log.Printf("[server-indexer] chain reader unavailable; background indexer disabled")
		return
	}

	repo := repositories.NewIndexerRepository(store)
	logger := log.New(os.Stdout, "[server-indexer] ", log.LstdFlags)
	indexer := jobs.NewPersistentEventIndexer(reader, scanner, repo, chainID, platformAddress, logger)

	// Collect initial project addresses
	projectAddresses := []string{}
	for _, raw := range []string{
		os.Getenv("CHAIN_PROJECT_ADDRESSES"),
		web.AppConfig.DefaultString("chain_project_addresses", ""),
	} {
		projectAddresses = appendProjectAddresses(projectAddresses, raw)
	}

	log.Printf("[server-indexer] starting inline event indexer loop")
	go func() {
		if err := indexer.RunLoop(ctx, 15*time.Second, projectAddresses); err != nil && err != context.Canceled {
			log.Printf("[server-indexer] indexer loop error: %v", err)
		}
	}()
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
