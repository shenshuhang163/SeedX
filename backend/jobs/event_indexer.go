package jobs

import (
	"context"
	"fmt"
	"hash/fnv"
	"log"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/beego/beego/v2/server/web"

	"seedx-launchpad/backend/chain"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

const workerSummaryAddress = "0x0000000000000000000000000000000000000000"

type EventIndexer struct {
	reader          chain.ProjectChainReader
	scanner         chainEventScanner
	repo            *repositories.IndexerRepository
	logger          *log.Logger
	chainID         int64
	platformAddress string
}

type chainEventScanner interface {
	LatestBlock(ctx context.Context) (uint64, error)
	Scan(ctx context.Context, contractAddresses []string, fromBlock uint64, toBlock uint64) ([]models.IndexedChainEvent, error)
}

func NewEventIndexer(reader chain.ProjectChainReader, logger *log.Logger) *EventIndexer {
	return &EventIndexer{
		reader: reader,
		logger: logger,
	}
}

func NewPersistentEventIndexer(reader chain.ProjectChainReader, scanner chainEventScanner, repo *repositories.IndexerRepository, chainID int64, platformAddress string, logger *log.Logger) *EventIndexer {
	return &EventIndexer{
		reader:          reader,
		scanner:         scanner,
		repo:            repo,
		chainID:         chainID,
		platformAddress: strings.ToLower(strings.TrimSpace(platformAddress)),
		logger:          logger,
	}
}

func (j *EventIndexer) RunOnce(ctx context.Context, projectAddresses []string) error {
	var latestSeenBlock uint64
	var eventsIndexed uint64
	startedAt := time.Now()
	status := "success"
	errorMessage := ""
	defer func() {
		if j.repo != nil && j.repo.IsAvailable() {
			_ = j.repo.SaveWorkerRunHistory("event_indexer", j.chainID, workerSummaryAddress, startedAt, time.Now(), status, latestSeenBlock, latestSeenBlock, eventsIndexed, errorMessage)
		}
	}()
	allProjects := appendUnique(nil, projectAddresses...)
	if j.repo != nil && j.repo.IsAvailable() && j.scanner != nil {
		indexedProjects, err := j.repo.ListProjectAddresses()
		if err == nil {
			allProjects = appendUnique(allProjects, indexedProjects...)
		}
		shardCount, shardIndex := configuredIndexerShard()
		allProjects = filterProjectShard(allProjects, shardCount, shardIndex)
		seenBlock, indexedCount, err := j.scanAndPersistEvents(ctx, allProjects)
		if err != nil {
			status = "error"
			errorMessage = err.Error()
			return err
		}
		latestSeenBlock = seenBlock
		eventsIndexed = indexedCount
		activeInterval, idleInterval, refreshLimit := configuredStateRefreshPolicy()
		if dueProjects, err := j.repo.ListProjectAddressesDueForRefresh(activeInterval, idleInterval, refreshLimit*shardCount); err == nil {
			projectAddresses = filterProjectShard(dueProjects, shardCount, shardIndex)
			if len(projectAddresses) > refreshLimit {
				projectAddresses = projectAddresses[:refreshLimit]
			}
		} else {
			projectAddresses = allProjects
		}
	} else {
		projectAddresses = allProjects
	}

	if err := j.refreshProjectStates(ctx, appendUnique(nil, projectAddresses...)); err != nil {
		status = "error"
		errorMessage = err.Error()
		return err
	}
	if j.repo != nil && j.repo.IsAvailable() {
		if err := j.repo.SaveWorkerStatus("event_indexer", j.chainID, workerSummaryAddress, latestSeenBlock, latestSeenBlock, 0, time.Now()); err != nil {
			return err
		}
	}
	return nil
}

func (j *EventIndexer) refreshProjectStates(ctx context.Context, projectAddresses []string) error {
	if len(projectAddresses) == 0 {
		return nil
	}
	concurrency := configuredStateConcurrency()
	semaphore := make(chan struct{}, concurrency)
	var wg sync.WaitGroup
	var mu sync.Mutex
	failed := 0
	var firstErr error
	snapshotInterval := configuredSnapshotMinInterval()

	for _, projectAddress := range projectAddresses {
		projectAddress := projectAddress
		select {
		case <-ctx.Done():
			return ctx.Err()
		case semaphore <- struct{}{}:
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer func() { <-semaphore }()
			state, err := j.reader.GetProjectState(projectAddress)
			if err == nil && j.repo != nil && j.repo.IsAvailable() {
				err = j.repo.SaveOnChainStateWithHistoryInterval(*state, snapshotInterval)
			}
			if err != nil {
				mu.Lock()
				failed++
				if firstErr == nil {
					firstErr = err
				}
				mu.Unlock()
				if j.logger != nil {
					j.logger.Printf("indexer state refresh failed for %s: %v", projectAddress, err)
				}
				return
			}
			if j.logger != nil {
				j.logger.Printf("indexed chain state for %s at block %d", state.ProjectAddress, state.BlockNumber)
			}
		}()
	}
	wg.Wait()
	if failed > 0 {
		return fmt.Errorf("%d/%d project state refreshes failed: %w", failed, len(projectAddresses), firstErr)
	}
	return nil
}

func (j *EventIndexer) scanAndPersistEvents(ctx context.Context, projectAddresses []string) (uint64, uint64, error) {
	contracts := []string{}
	_, shardIndex := configuredIndexerShard()
	if j.platformAddress != "" && shardIndex == 0 {
		contracts = append(contracts, j.platformAddress)
		contracts = appendUnique(contracts, strings.TrimSpace(web.AppConfig.DefaultString("platform_multisig_contract", "")))
	}
	contracts = appendUnique(contracts, projectAddresses...)
	if len(contracts) == 0 {
		return 0, 0, nil
	}

	latest, err := j.scanner.LatestBlock(ctx)
	if err != nil {
		return 0, 0, err
	}
	confirmations := configuredEventConfirmations()
	scanTarget := latest
	if confirmations > 0 {
		if latest <= confirmations {
			return latest, 0, nil
		}
		scanTarget = latest - confirmations
	}
	const (
		maxRange uint64 = 500
		minRange uint64 = 1
	)
	var totalEventsIndexed uint64
	groups := map[uint64][]string{}
	groupStarts := make([]uint64, 0)
	for _, contractAddress := range contracts {
		lastScanned, err := j.repo.GetCheckpoint("bsc_event_indexer", j.chainID, contractAddress)
		if err != nil {
			return 0, totalEventsIndexed, err
		}
		if scanTarget < lastScanned {
			_ = j.recordReorgGuard(contractAddress, latest, scanTarget, lastScanned)
			continue
		}
		fromBlock := lastScanned + 1
		if lastScanned == 0 {
			fromBlock = configuredDeploymentStartBlock()
			if fromBlock == 0 {
				fromBlock = 1
			}
		}
		if _, exists := groups[fromBlock]; !exists {
			groupStarts = append(groupStarts, fromBlock)
		}
		groups[fromBlock] = append(groups[fromBlock], contractAddress)
	}
	sort.Slice(groupStarts, func(i, k int) bool { return groupStarts[i] < groupStarts[k] })
	batchSize := configuredEventAddressBatchSize()
	for _, groupStart := range groupStarts {
		for _, contractBatch := range chunkStrings(groups[groupStart], batchSize) {
			fromBlock := groupStart
			rangeSize := maxRange
			for fromBlock <= scanTarget {
				toBlock := scanTarget
				if toBlock > fromBlock+rangeSize {
					toBlock = fromBlock + rangeSize
				}
				if fromBlock > toBlock {
					break
				}

				events, err := j.scanner.Scan(ctx, contractBatch, fromBlock, toBlock)
				if err != nil {
					if rangeSize > minRange {
						rangeSize /= 2
						if rangeSize < minRange {
							rangeSize = minRange
						}
						if j.logger != nil {
							j.logger.Printf("scan retry for address_batch=%d blocks %d-%d after error: %v (new range=%d)", len(contractBatch), fromBlock, toBlock, err, rangeSize)
						}
						continue
					}
					if j.repo != nil && j.repo.IsAvailable() {
						_ = j.repo.SaveScanProgressBatch("bsc_event_indexer", "event_indexer", j.chainID, contractBatch, latest, fromBlock-1, time.Now())
					}
					return 0, totalEventsIndexed, err
				}
				for _, event := range events {
					inserted, err := j.repo.InsertChainEvent(event)
					if err != nil {
						_ = j.repo.RecordIndexerEventFailure(event, "insert_chain_event", err)
						return 0, totalEventsIndexed, err
					}
					if !inserted {
						continue
					}
					totalEventsIndexed++
					if event.EventName == "ProjectCreated" {
						if err := j.repo.UpsertProjectFromCreatedEvent(event); err != nil {
							return 0, totalEventsIndexed, err
						}
						checkpoint := uint64(0)
						if event.BlockNumber > 0 {
							checkpoint = event.BlockNumber - 1
						}
						if err := j.repo.EnsureCheckpoint("bsc_event_indexer", j.chainID, event.ProjectAddress, checkpoint); err != nil {
							return 0, totalEventsIndexed, err
						}
						projectAddresses = appendUnique(projectAddresses, event.ProjectAddress)
					}
					if err := j.repo.ApplyBusinessEffects(event); err != nil {
						// 将单个事件标记失败并隔离，不终止整批扫描
						// 避免一个异常事件阻塞所有后续事件的索引
						_ = j.repo.RecordIndexerEventFailure(event, "business_effects", err)
						if j.logger != nil {
							j.logger.Printf("事件业务处理失败（已隔离） tx=%s log_index=%d event=%s: %v",
								event.TxHash, event.LogIndex, event.EventName, err)
						}
						continue
					}
					_ = j.repo.MarkIndexerEventResolved(event)
				}
				if err := j.repo.SaveScanProgressBatch("bsc_event_indexer", "event_indexer", j.chainID, contractBatch, latest, toBlock, time.Now()); err != nil {
					return 0, totalEventsIndexed, err
				}
				if j.logger != nil {
					j.logger.Printf("scanned address_batch=%d blocks %d-%d events=%d", len(contractBatch), fromBlock, toBlock, len(events))
				}
				if toBlock >= scanTarget {
					break
				}
				fromBlock = toBlock + 1
				if rangeSize < maxRange {
					rangeSize *= 2
					if rangeSize > maxRange {
						rangeSize = maxRange
					}
				}
			}
		}
	}
	return latest, totalEventsIndexed, nil
}

func configuredDeploymentStartBlock() uint64 {
	value, err := web.AppConfig.Int64("chain_deployment_start_block")
	if err != nil || value < 0 {
		return 0
	}
	return uint64(value)
}

func (j *EventIndexer) recordReorgGuard(contractAddress string, latest uint64, scanTarget uint64, lastScanned uint64) error {
	err := fmt.Errorf("indexer checkpoint %d is ahead of confirmed scan target %d at latest block %d; possible RPC lag or testnet reorg", lastScanned, scanTarget, latest)
	if j.logger != nil {
		j.logger.Printf("reorg guard for %s: %v", contractAddress, err)
	}
	if j.repo != nil && j.repo.IsAvailable() {
		event := models.IndexedChainEvent{
			ChainID:         j.chainID,
			ContractAddress: contractAddress,
			EventName:       "ReorgGuard",
			TxHash:          fmt.Sprintf("0x%064x", lastScanned),
			LogIndex:        0,
			BlockNumber:     lastScanned,
			ProjectAddress:  contractAddress,
			RawJSON:         fmt.Sprintf(`{"latest":%d,"scanTarget":%d,"lastScanned":%d}`, latest, scanTarget, lastScanned),
		}
		_ = j.repo.RecordIndexerEventFailure(event, "reorg_guard", err)
		_ = j.repo.SaveWorkerStatus("event_indexer", j.chainID, contractAddress, latest, lastScanned, 0, time.Now())
	}
	return err
}

func configuredEventConfirmations() uint64 {
	value, err := web.AppConfig.Int64("chain_event_confirmations")
	if err != nil || value < 0 {
		return 6
	}
	return uint64(value)
}

func configuredEventAddressBatchSize() int {
	return configuredPositiveInt("indexer_event_address_batch_size", 100, 500)
}

func configuredStateConcurrency() int {
	return configuredPositiveInt("indexer_state_concurrency", 8, 64)
}

func configuredStateRefreshPolicy() (time.Duration, time.Duration, int) {
	active := configuredPositiveInt("indexer_state_refresh_active_seconds", 30, 86400)
	idle := configuredPositiveInt("indexer_state_refresh_idle_seconds", 300, 86400)
	if idle < active {
		idle = active
	}
	limit := configuredPositiveInt("indexer_state_refresh_limit", 200, 10000)
	return time.Duration(active) * time.Second, time.Duration(idle) * time.Second, limit
}

func configuredSnapshotMinInterval() time.Duration {
	seconds := configuredPositiveInt("indexer_snapshot_min_interval_seconds", 300, 86400)
	return time.Duration(seconds) * time.Second
}

func configuredIndexerShard() (int, int) {
	count := configuredPositiveInt("indexer_shard_count", 1, 128)
	index, err := web.AppConfig.Int("indexer_shard_index")
	if err != nil || index < 0 || index >= count {
		index = 0
	}
	return count, index
}

func configuredPositiveInt(key string, fallback int, maximum int) int {
	value, err := web.AppConfig.Int(key)
	if err != nil || value <= 0 {
		return fallback
	}
	if value > maximum {
		return maximum
	}
	return value
}

func chunkStrings(values []string, size int) [][]string {
	if size <= 0 {
		size = 1
	}
	chunks := make([][]string, 0, (len(values)+size-1)/size)
	for start := 0; start < len(values); start += size {
		end := start + size
		if end > len(values) {
			end = len(values)
		}
		chunks = append(chunks, values[start:end])
	}
	return chunks
}

func filterProjectShard(addresses []string, shardCount, shardIndex int) []string {
	if shardCount <= 1 {
		return appendUnique(nil, addresses...)
	}
	filtered := make([]string, 0, len(addresses)/shardCount+1)
	for _, address := range appendUnique(nil, addresses...) {
		hash := fnv.New32a()
		_, _ = hash.Write([]byte(address))
		if int(hash.Sum32()%uint32(shardCount)) == shardIndex {
			filtered = append(filtered, address)
		}
	}
	return filtered
}

func (j *EventIndexer) RunLoop(ctx context.Context, interval time.Duration, projectAddresses []string) error {
	if interval <= 0 {
		interval = 30 * time.Second
	}

	ticker := time.NewTicker(interval)
	defer ticker.Stop()

	for {
		if err := j.RunOnce(ctx, projectAddresses); err != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if j.logger != nil {
				j.logger.Printf("run loop iteration failed: %v", err)
			}
		}

		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
		}
	}
}

func appendUnique(base []string, values ...string) []string {
	seen := make(map[string]bool, len(base)+len(values))
	out := make([]string, 0, len(base)+len(values))
	for _, value := range append(base, values...) {
		value = strings.ToLower(strings.TrimSpace(value))
		if value == "" || seen[value] {
			continue
		}
		seen[value] = true
		out = append(out, value)
	}
	return out
}
