package repositories

import (
	"database/sql"
	"errors"
	"fmt"
	"math/big"
	"strconv"
	"strings"
	"time"

	"github.com/beego/beego/v2/server/web"

	"seedx-launchpad/backend/models"
)

type ProjectRepository struct {
	store *Store
}

type ProjectTradingConfig struct {
	BuyFeeRate         string
	SellFeeRate        string
	ProfitTaxRate      string
	MinSingleBuyStable string
}

type ProjectFeeState struct {
	FeeFloorBps      uint16
	FeeNodeBps       uint16
	FeeIssuerBps     uint16
	FeePlatformBps   uint16
	TaxFloorBps      uint16
	TaxNodeBps       uint16
	TaxIssuerBps     uint16
	TaxPlatformBps   uint16
	LPFeeNodeBps     uint16
	LPFeeCreatorBps  uint16
	LPFeePlatformBps uint16
	PlatformPayout   string
}

func NewProjectRepository(store *Store) *ProjectRepository {
	return &ProjectRepository{store: store}
}

func (r *ProjectRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *ProjectRepository) GetProjectFeeState(projectAddress string) (*ProjectFeeState, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	state := &ProjectFeeState{}
	err := r.store.DB().QueryRow(`
		SELECT
			fee_floor_bps,
			fee_node_bps,
			fee_issuer_bps,
			fee_platform_bps,
			tax_floor_bps,
			tax_node_bps,
			tax_issuer_bps,
			tax_platform_bps,
			lp_fee_node_bps,
			lp_fee_creator_bps,
			lp_fee_platform_bps,
			platform_payout_addr
		FROM projects
		WHERE project_address = ?
	`, projectAddress).Scan(
		&state.FeeFloorBps,
		&state.FeeNodeBps,
		&state.FeeIssuerBps,
		&state.FeePlatformBps,
		&state.TaxFloorBps,
		&state.TaxNodeBps,
		&state.TaxIssuerBps,
		&state.TaxPlatformBps,
		&state.LPFeeNodeBps,
		&state.LPFeeCreatorBps,
		&state.LPFeePlatformBps,
		&state.PlatformPayout,
	)
	if err != nil {
		return nil, err
	}
	state.PlatformPayout = strings.ToLower(strings.TrimSpace(state.PlatformPayout))
	return state, nil
}

func (r *ProjectRepository) ListProjects() ([]models.ProjectListItem, error) {
	return r.ListProjectsFiltered("", "", 100)
}

func (r *ProjectRepository) ListProjectsFiltered(keyword string, status string, limit int) ([]models.ProjectListItem, error) {
	page, err := r.ListProjectsPage(keyword, status, limit, 0)
	if err != nil {
		return nil, err
	}
	return page.Items, nil
}

func (r *ProjectRepository) ListProjectsPage(keyword string, status string, limit, offset int) (*models.ProjectListResponse, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	if offset < 0 {
		offset = 0
	}
	where := []string{"1=1"}
	args := []interface{}{}
	keyword = strings.TrimSpace(keyword)
	if keyword != "" {
		like := "%" + keyword + "%"
		where = append(where, "(p.token_name LIKE ? OR p.token_symbol LIKE ? OR p.project_address LIKE ?)")
		args = append(args, like, strings.ToUpper(like), strings.ToLower(like))
	}
	status = strings.ToLower(strings.TrimSpace(status))
	if status != "" {
		where = append(where, "LOWER(p.state) = ?")
		args = append(args, status)
	}
	var total uint64
	if err := r.store.DB().QueryRow(
		`SELECT COUNT(1) FROM projects p WHERE `+strings.Join(where, " AND "),
		args...,
	).Scan(&total); err != nil {
		return nil, err
	}

	queryArgs := append(append([]interface{}{}, args...), limit, offset)

	rows, err := r.store.DB().Query(`
		SELECT
			p.project_address,
			p.token_name,
			p.token_symbol,
			p.issuer_address,
			p.scale_tier,
			p.state,
			pm.p,
			pm.market_price,
			pm.market_price_source,
			pm.f,
			pm.s_user_total,
			(pm.s_node + pm.s_pledged),
			p.node_price_stable * p.node_sold,
			pm.circulating_market_cap,
			pm.locked_market_cap,
			pm.total_market_cap,
			pm.circulating_market_cap_pct,
			pm.locked_market_cap_pct,
			pm.fdv,
			p.node_sold,
			p.node_count,
			pm.node_progress_pct,
			p.created_at,
			pm.updated_at,
			COALESCE(p.logo_url, ''),
			COALESCE(p.website, ''),
			COALESCE(p.twitter, ''),
			COALESCE(p.telegram, '')
		FROM projects p
		LEFT JOIN project_metrics pm ON pm.project_address = p.project_address
		WHERE `+strings.Join(where, " AND ")+`
		ORDER BY p.created_at DESC
		LIMIT ? OFFSET ?
	`, queryArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]models.ProjectListItem, 0)
	for rows.Next() {
		var item models.ProjectListItem
		var currentPrice, marketPrice, marketPriceSource, floorPrice, currentSupply, lockedSupply sql.NullString
		var nodeFundraise, circulatingMarketCap, lockedMarketCap, totalMarketCap, circulatingPct, lockedPct, fdv, nodeProgressPct sql.NullString
		var nodeSold, nodeCount sql.NullInt64
		var createdAt, updatedAt sql.NullTime

		if err := rows.Scan(
			&item.ProjectAddress,
			&item.TokenName,
			&item.TokenSymbol,
			&item.IssuerAddress,
			&item.ScaleTier,
			&item.State,
			&currentPrice,
			&marketPrice,
			&marketPriceSource,
			&floorPrice,
			&currentSupply,
			&lockedSupply,
			&nodeFundraise,
			&circulatingMarketCap,
			&lockedMarketCap,
			&totalMarketCap,
			&circulatingPct,
			&lockedPct,
			&fdv,
			&nodeSold,
			&nodeCount,
			&nodeProgressPct,
			&createdAt,
			&updatedAt,
			&item.LogoURL,
			&item.Website,
			&item.Twitter,
			&item.Telegram,
		); err != nil {
			return nil, err
		}

		item.CurrentPrice = displayStoredDecimal(currentPrice)
		item.MarketPrice = displayStoredDecimal(marketPrice)
		item.MarketPriceSource = nullString(marketPriceSource)
		item.FloorPrice = displayStoredDecimal(floorPrice)
		item.CurrentSupply = displayStoredDecimal(currentSupply)
		item.LockedSupply = displayStoredDecimal(lockedSupply)
		item.NodeFundraiseStable = displayStoredDecimal(nodeFundraise)
		item.CirculatingMarketCap = displayStoredDecimal(circulatingMarketCap)
		item.LockedMarketCap = displayStoredDecimal(lockedMarketCap)
		item.TotalMarketCap = displayStoredDecimal(totalMarketCap)
		item.MarketCap = item.TotalMarketCap
		item.CirculatingMarketCapPct = displayStoredDecimal(circulatingPct)
		item.LockedMarketCapPct = displayStoredDecimal(lockedPct)
		item.FDV = displayStoredDecimal(fdv)
		if nodeSold.Valid {
			item.NodeSold = nodeSold.Int64
		}
		if nodeCount.Valid {
			item.NodeCount = nodeCount.Int64
		}
		item.NodeProgressPct = displayStoredDecimal(nodeProgressPct)
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		if updatedAt.Valid {
			item.UpdatedAt = updatedAt.Time.Format(timeLayout)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return &models.ProjectListResponse{
		Items:          items,
		Total:          total,
		Limit:          limit,
		Offset:         offset,
		PaginationMeta: models.NewPaginationMeta(total, limit, offset),
	}, nil
}

func (r *ProjectRepository) IsSymbolAvailable(symbol string) (bool, error) {
	if !r.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}

	var count int
	err := r.store.DB().QueryRow(
		`SELECT COUNT(1) FROM projects WHERE token_symbol = ?`,
		strings.ToUpper(strings.TrimSpace(symbol)),
	).Scan(&count)
	return count == 0, err
}

func (r *ProjectRepository) SavePendingCreateMetadata(issuerAddress string, req models.ProjectPreviewRequest) error {
	if !r.IsAvailable() {
		return nil
	}
	issuerAddress = strings.ToLower(strings.TrimSpace(issuerAddress))
	tokenSymbol := strings.ToUpper(strings.TrimSpace(req.TokenSymbol))
	tokenName := strings.TrimSpace(req.TokenName)
	logoURL := models.NormalizeManagedLogoURL(req.LogoURL)
	website := strings.TrimSpace(req.Website)
	twitter := strings.TrimSpace(req.Twitter)
	telegram := strings.TrimSpace(req.Telegram)
	description := strings.TrimSpace(req.Description)
	if logoURL == "" && website == "" && twitter == "" && telegram == "" && description == "" {
		return nil
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO project_pending_metadata (
			issuer_address, token_symbol, token_name, logo_url, website, twitter, telegram, description
		)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`, issuerAddress, tokenSymbol, tokenName, logoURL, website, twitter, telegram, nullableString(description))
	if isMissingDiagnosticTable(err) {
		return nil
	}
	return err
}

func (r *ProjectRepository) GetProject(projectAddress string) (*models.ProjectDetail, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}

	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	project := &models.ProjectDetail{}
	var createdAt sql.NullTime
	err := r.store.DB().QueryRow(`
		SELECT project_address, token_name, token_symbol, issuer_address, scale_tier, state,
		       COALESCE(description, ''), platform_payout_addr, COALESCE(alt_token_address, ''), alt_token_per_node, alt_token_decimals,
		       node_count, node_sold, node_price_stable, max_nodes_per_address, buy_fee_rate, sell_fee_rate, profit_tax_rate,
		       min_single_buy_stable, created_at,
		       COALESCE(logo_url, ''), COALESCE(website, ''), COALESCE(twitter, ''), COALESCE(telegram, '')
		FROM projects
		WHERE project_address = ?
	`, projectAddress).Scan(
		&project.ProjectAddress,
		&project.TokenName,
		&project.TokenSymbol,
		&project.IssuerAddress,
		&project.ScaleTier,
		&project.State,
		&project.Description,
		&project.PlatformPayoutAddr,
		&project.AltTokenAddress,
		&project.AltTokenPerNode,
		&project.AltTokenDecimals,
		&project.NodeCount,
		&project.NodeSold,
		&project.NodePriceStable,
		&project.MaxNodesPerAddress,
		&project.BuyFeeRate,
		&project.SellFeeRate,
		&project.ProfitTaxRate,
		&project.MinSingleBuyStable,
		&createdAt,
		&project.LogoURL,
		&project.Website,
		&project.Twitter,
		&project.Telegram,
	)
	if err != nil {
		return nil, err
	}
	if createdAt.Valid {
		project.CreatedAt = createdAt.Time.Format(timeLayout)
	}

	project.Metrics, _ = r.GetProjectMetrics(projectAddress)
	project.OnChainState, _ = r.GetOnChainState(projectAddress)
	project.ScaleTierSnapshot = r.getScaleTierSnapshot(project.ScaleTier)

	return project, nil
}

func (r *ProjectRepository) HydrateProjectedState(state *models.OnChainProjectState) {
	if !r.IsAvailable() || state == nil {
		return
	}
	projectAddress := strings.ToLower(strings.TrimSpace(state.ProjectAddress))
	var taxFloor, taxNode, taxIssuer, taxPlatform, lpNode, lpCreator, lpPlatform uint64
	if err := r.store.DB().QueryRow(`
		SELECT tax_floor_bps, tax_node_bps, tax_issuer_bps, tax_platform_bps,
		       lp_fee_node_bps, lp_fee_creator_bps, lp_fee_platform_bps
		FROM projects WHERE project_address = ?
	`, projectAddress).Scan(&taxFloor, &taxNode, &taxIssuer, &taxPlatform, &lpNode, &lpCreator, &lpPlatform); err == nil {
		state.TaxFloorBps = strconv.FormatUint(taxFloor, 10)
		state.TaxNodeBps = strconv.FormatUint(taxNode, 10)
		state.TaxIssuerBps = strconv.FormatUint(taxIssuer, 10)
		state.TaxPlatformBps = strconv.FormatUint(taxPlatform, 10)
		state.LPFeeNodeBps = strconv.FormatUint(lpNode, 10)
		state.LPFeeCreatorBps = strconv.FormatUint(lpCreator, 10)
		state.LPFeePlatformBps = strconv.FormatUint(lpPlatform, 10)
	}
	var executedAt sql.NullTime
	if err := r.store.DB().QueryRow(`
		SELECT execute_time FROM graduation_announcements
		WHERE project_address = ? AND status = 'executed'
		ORDER BY execute_time DESC, id DESC LIMIT 1
	`, projectAddress).Scan(&executedAt); err == nil && executedAt.Valid {
		state.GraduatedAt = uint64(executedAt.Time.Unix())
	}
}

func (r *ProjectRepository) GetProjectTradingConfig(projectAddress string) (*ProjectTradingConfig, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	cfg := &ProjectTradingConfig{}
	err := r.store.DB().QueryRow(`
		SELECT buy_fee_rate, sell_fee_rate, profit_tax_rate, min_single_buy_stable
		FROM projects
		WHERE project_address = ?
	`, projectAddress).Scan(
		&cfg.BuyFeeRate,
		&cfg.SellFeeRate,
		&cfg.ProfitTaxRate,
		&cfg.MinSingleBuyStable,
	)
	if err != nil {
		return nil, err
	}
	return cfg, nil
}

func (r *ProjectRepository) GetProjectMetrics(projectAddress string) (models.ProjectMetrics, error) {
	var metrics models.ProjectMetrics
	if !r.IsAvailable() {
		return metrics, errors.New("mysql store unavailable")
	}

	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	var updatedAt sql.NullTime
	err := r.store.DB().QueryRow(`
		SELECT pm.project_address, pm.p, pm.market_price, pm.market_price_source, pm.market_price_live, pm.block_number,
		       pm.f, pm.s_total, pm.s_user_total, pm.s_node, pm.s_pledged, (pm.s_node + pm.s_pledged),
		       pm.floor_pool, pm.market_pool, pm.r_cash, pm.circulating_market_cap,
		       pm.locked_market_cap, pm.total_market_cap, pm.circulating_market_cap_pct, pm.locked_market_cap_pct, pm.fdv,
		       COALESCE(p.node_sold, 0), COALESCE(p.node_count, 0), pm.node_progress_pct, pm.updated_at
		FROM project_metrics pm
		LEFT JOIN projects p ON p.project_address = pm.project_address
		WHERE pm.project_address = ?
	`, projectAddress).Scan(
		&metrics.ProjectAddress,
		&metrics.CurrentPrice,
		&metrics.MarketPrice,
		&metrics.MarketPriceSource,
		&metrics.MarketPriceLive,
		&metrics.MarketPriceSnapshotBlock,
		&metrics.FloorPrice,
		&metrics.SupplyTotal,
		&metrics.SupplyUserTotal,
		&metrics.SupplyNode,
		&metrics.SupplyPledged,
		&metrics.LockedSupply,
		&metrics.FloorPool,
		&metrics.MarketPool,
		&metrics.ReserveCash,
		&metrics.CirculatingMarketCap,
		&metrics.LockedMarketCap,
		&metrics.TotalMarketCap,
		&metrics.CirculatingMarketCapPct,
		&metrics.LockedMarketCapPct,
		&metrics.FDV,
		&metrics.NodeSold,
		&metrics.NodeCount,
		&metrics.NodeProgressPct,
		&updatedAt,
	)
	if updatedAt.Valid {
		metrics.LastUpdatedAt = updatedAt.Time.Format(timeLayout)
	}
	metrics.MarketCap = metrics.TotalMarketCap
	return metrics, err
}

func (r *ProjectRepository) GetOnChainState(projectAddress string) (models.OnChainProjectState, error) {
	var state models.OnChainProjectState
	if !r.IsAvailable() {
		return state, errors.New("mysql store unavailable")
	}

	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	var syncedAt sql.NullTime
	err := r.store.DB().QueryRow(`
		SELECT project_address, block_number, project_state, current_price, market_price, market_price_source, market_price_live, floor_price,
		       supply_total, supply_user_total, supply_node, supply_pledged, floor_pool,
		       market_pool, reserve_cash, ratchet_threshold, synced_at
		FROM project_onchain_snapshots
		WHERE project_address = ?
		ORDER BY block_number DESC
		LIMIT 1
	`, projectAddress).Scan(
		&state.ProjectAddress,
		&state.BlockNumber,
		&state.ProjectState,
		&state.CurrentPrice,
		&state.MarketPrice,
		&state.MarketPriceSource,
		&state.MarketPriceLive,
		&state.FloorPrice,
		&state.SupplyTotal,
		&state.SupplyUserTotal,
		&state.SupplyNode,
		&state.SupplyPledged,
		&state.FloorPool,
		&state.MarketPool,
		&state.ReserveCash,
		&state.RatchetThreshold,
		&syncedAt,
	)
	if err != nil {
		return state, err
	}
	if chainID, err := strconv.ParseInt(strings.TrimSpace(web.AppConfig.DefaultString("chain_id", "4663")), 10, 64); err == nil && chainID > 0 {
		state.ChainID = chainID
	} else {
		state.ChainID = 4663
	}
	state.CurveSupply = state.SupplyTotal
	state.MarketPriceSnapshotBlock = state.BlockNumber
	state.DataSource = "mysql-snapshot"
	if syncedAt.Valid {
		state.LastSyncedAt = syncedAt.Time.Format(timeLayout)
	}
	return state, nil
}

func (r *ProjectRepository) GetUserPosition(projectAddress, address string) (*models.UserPosition, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	address = strings.ToLower(strings.TrimSpace(address))

	position := &models.UserPosition{}
	var altTokenLocked sql.NullString
	var altTokenClaimed sql.NullString
	var nodeLockedTotal sql.NullString
	var nodeTokenUnit sql.NullString
	var referrerAddress sql.NullString
	var nodeStartedAt sql.NullTime
	err := r.store.DB().QueryRow(`
		SELECT upp.address, upp.token_balance, upp.cost_basis_stable, upp.node_token_amount, upp.node_count, upp.pledged_amount,
		       upp.pledge_debt_stable, upp.pledge_cost_basis_stable,
		       upp.claimable_fee_stable, upp.claimable_tax_stable, upp.claimable_unlocked_token, upp.claimable_alt_token,
		       upp.alt_token_locked, upp.alt_token_claimed, COALESCE(users.referrer_address, ''),
		       upp.node_locked_total, upp.node_started_at,
		       COALESCE(
		           projects.node_price_stable / NULLIF((
		               SELECT st.f_open
		               FROM scale_tier_configs st
		               WHERE st.tier_id = projects.scale_tier AND st.enabled = 1
		               ORDER BY st.version DESC
		               LIMIT 1
		           ), 0),
		           0
		       ) AS node_token_unit
		FROM user_project_positions upp
		INNER JOIN projects ON projects.project_address = upp.project_address
		LEFT JOIN users ON users.address = upp.address
		WHERE upp.project_address = ? AND upp.address = ?
	`, projectAddress, address).Scan(
		&position.Address,
		&position.TokenBalance,
		&position.CostBasisStable,
		&position.NodeTokenAmount,
		&position.NodeCount,
		&position.PledgedAmount,
		&position.PledgeDebtStable,
		&position.PledgeCostBasisStable,
		&position.ClaimableFeeStable,
		&position.ClaimableTaxStable,
		&position.ClaimableUnlockedToken,
		&position.ClaimableAltToken,
		&altTokenLocked,
		&altTokenClaimed,
		&referrerAddress,
		&nodeLockedTotal,
		&nodeStartedAt,
		&nodeTokenUnit,
	)
	if err != nil {
		return nil, err
	}
	if altTokenLocked.Valid && altTokenClaimed.Valid {
		position.AltTokenLocked = nullString(altTokenLocked)
		position.AltTokenClaimed = nullString(altTokenClaimed)
	} else {
		position.AltTokenLocked = "0"
		position.AltTokenClaimed = "0"
	}
	position.NodeLockedTotal = nullString(nodeLockedTotal)
	position.VotingPower = formatGovernanceVotesDisplayWithUnit(position.NodeTokenAmount, nullString(nodeTokenUnit))
	position.ReferrerAddress = nullString(referrerAddress)
	if nodeStartedAt.Valid {
		position.NodeStartedAt = nodeStartedAt.Time.Format(timeLayout)
	}
	applyNodeReleaseView(position, nullString(nodeTokenUnit))

	_ = r.store.DB().QueryRow(`
		SELECT COALESCE(SUM(points), 0)
		FROM points_ledger
		WHERE project_address = ? AND address = ?
	`, projectAddress, address).Scan(&position.Points)
	return position, nil
}

// GetUserPositionEnrichment reads the off-chain fields that are not exposed by
// the project contract without depending on an indexed position row.
func (r *ProjectRepository) GetUserPositionEnrichment(projectAddress, address string) (*models.UserPosition, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	address = strings.ToLower(strings.TrimSpace(address))

	enrichment := &models.UserPosition{Address: address}
	err := r.store.DB().QueryRow(`
		SELECT
			COALESCE((
				SELECT SUM(points)
				FROM points_ledger
				WHERE project_address = ? AND address = ?
			), 0),
			COALESCE((
				SELECT referrer_address
				FROM users
				WHERE address = ?
				LIMIT 1
			), '')
	`, projectAddress, address, address).Scan(&enrichment.Points, &enrichment.ReferrerAddress)
	if err != nil {
		return nil, err
	}
	return enrichment, nil
}

func (r *ProjectRepository) CacheUserClaimables(projectAddress, address, fees, taxes, unlocked, altToken, pledgeCostBasis string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	address = strings.ToLower(strings.TrimSpace(address))
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, address)
	_, err := r.store.DB().Exec(`
		INSERT INTO user_project_positions (
			address, project_address, claimable_fee_stable, claimable_tax_stable,
			claimable_unlocked_token, claimable_alt_token, pledge_cost_basis_stable, claimables_synced_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(3))
		ON DUPLICATE KEY UPDATE
			claimable_fee_stable = VALUES(claimable_fee_stable),
			claimable_tax_stable = VALUES(claimable_tax_stable),
			claimable_unlocked_token = VALUES(claimable_unlocked_token),
			claimable_alt_token = VALUES(claimable_alt_token),
			pledge_cost_basis_stable = VALUES(pledge_cost_basis_stable),
			claimables_synced_at = CURRENT_TIMESTAMP(3)
	`, address, projectAddress, fees, taxes, unlocked, altToken, pledgeCostBasis)
	return err
}

func (r *ProjectRepository) EnsureIssuerPositions(address string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	address = strings.ToLower(strings.TrimSpace(address))
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, address)
	_, err := r.store.DB().Exec(`
		INSERT IGNORE INTO user_project_positions (address, project_address)
		SELECT ?, project_address
		FROM projects
		WHERE issuer_address = ?
	`, address, address)
	return err
}

func (r *ProjectRepository) GetUserPortfolio(address string) (*models.UserPortfolioSummary, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}

	address = strings.ToLower(strings.TrimSpace(address))
	summary := &models.UserPortfolioSummary{Address: address}

	var projectCount sql.NullInt64
	if err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM user_project_positions
		WHERE address = ?
	`, address).Scan(&projectCount); err != nil {
		return nil, err
	}
	summary.ProjectCount = int(projectCount.Int64)

	var totalBalance, totalCostBasis, totalVotingPower, totalPledged, totalDebt, totalPledgeCostBasis sql.NullString
	var totalClaimable, totalClaimableFees, totalClaimableTaxes, totalClaimableUnlocked, totalAltClaimable sql.NullString
	if err := r.store.DB().QueryRow(`
		SELECT
			COALESCE(SUM(token_balance), 0),
			COALESCE(SUM(cost_basis_stable), 0),
			COALESCE(SUM(node_count), 0),
			COALESCE(SUM(node_token_amount), 0),
			COALESCE(SUM(pledged_amount), 0),
			COALESCE(SUM(pledge_debt_stable), 0),
			COALESCE(SUM(pledge_cost_basis_stable), 0),
			COALESCE(SUM(claimable_fee_stable + claimable_tax_stable), 0),
			COALESCE(SUM(claimable_fee_stable), 0),
			COALESCE(SUM(claimable_tax_stable), 0),
			COALESCE(SUM(claimable_unlocked_token), 0),
			COALESCE(SUM(claimable_alt_token), 0)
		FROM user_project_positions
		WHERE address = ?
	`, address).Scan(
		&totalBalance,
		&totalCostBasis,
		&summary.TotalNodeCount,
		&totalVotingPower,
		&totalPledged,
		&totalDebt,
		&totalPledgeCostBasis,
		&totalClaimable,
		&totalClaimableFees,
		&totalClaimableTaxes,
		&totalClaimableUnlocked,
		&totalAltClaimable,
	); err != nil {
		return nil, err
	}
	summary.TotalBalance = nullString(totalBalance)
	summary.TotalCostBasis = nullString(totalCostBasis)
	summary.TotalVotingPower = nullString(totalVotingPower)
	summary.TotalPledged = nullString(totalPledged)
	summary.TotalDebtStable = nullString(totalDebt)
	summary.TotalPledgeCostBasisStable = nullString(totalPledgeCostBasis)
	summary.TotalClaimable = nullString(totalClaimable)
	summary.TotalClaimableFeesStable = nullString(totalClaimableFees)
	summary.TotalClaimableTaxesStable = nullString(totalClaimableTaxes)
	summary.TotalClaimableUnlockedToken = nullString(totalClaimableUnlocked)
	summary.TotalAltClaimable = nullString(totalAltClaimable)

	rows, err := r.store.DB().Query(`
		SELECT upp.project_address, p.token_name, p.token_symbol, p.state, upp.token_balance, upp.cost_basis_stable,
		       upp.node_token_amount, upp.node_count, upp.pledged_amount, upp.pledge_debt_stable, upp.pledge_cost_basis_stable,
		       upp.claimable_fee_stable, upp.claimable_tax_stable, upp.claimable_unlocked_token, upp.claimable_alt_token,
		       upp.alt_token_locked, upp.alt_token_claimed, upp.node_locked_total, upp.node_started_at, upp.updated_at,
		       COALESCE(
		           p.node_price_stable / NULLIF((
		               SELECT st.f_open
		               FROM scale_tier_configs st
		               WHERE st.tier_id = p.scale_tier AND st.enabled = 1
		               ORDER BY st.version DESC
		               LIMIT 1
		           ), 0),
		           0
		       ) AS node_token_unit
		FROM user_project_positions upp
		INNER JOIN projects p ON p.project_address = upp.project_address
		WHERE upp.address = ?
		ORDER BY upp.updated_at DESC, upp.project_address ASC
	`, address)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var item models.PortfolioItem
		var updatedAt sql.NullTime
		var nodeLockedTotal sql.NullString
		var nodeTokenUnit sql.NullString
		var nodeStartedAt sql.NullTime
		if err := rows.Scan(
			&item.ProjectAddress,
			&item.TokenName,
			&item.TokenSymbol,
			&item.State,
			&item.TokenBalance,
			&item.CostBasisStable,
			&item.NodeTokenAmount,
			&item.NodeCount,
			&item.PledgedAmount,
			&item.PledgeDebtStable,
			&item.PledgeCostBasisStable,
			&item.ClaimableFeeStable,
			&item.ClaimableTaxStable,
			&item.ClaimableUnlockedToken,
			&item.ClaimableAltToken,
			&item.AltTokenLocked,
			&item.AltTokenClaimed,
			&nodeLockedTotal,
			&nodeStartedAt,
			&updatedAt,
			&nodeTokenUnit,
		); err != nil {
			return nil, err
		}
		item.NodeLockedTotal = nullString(nodeLockedTotal)
		item.VotingPower = formatGovernanceVotesDisplayWithUnit(item.NodeTokenAmount, nullString(nodeTokenUnit))
		if nodeStartedAt.Valid {
			item.NodeStartedAt = nodeStartedAt.Time.Format(timeLayout)
		}
		applyPortfolioNodeReleaseView(&item, nullString(nodeTokenUnit))
		if updatedAt.Valid {
			item.UpdatedAt = updatedAt.Time.Format(timeLayout)
		}
		summary.Positions = append(summary.Positions, item)
	}
	return summary, rows.Err()
}

func (r *ProjectRepository) GetCreatedProjects(address string, limit int, offset int) (*models.CreatedProjectsSummary, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}

	address = strings.ToLower(strings.TrimSpace(address))
	if limit <= 0 || limit > 100 {
		limit = 30
	}
	if offset < 0 {
		offset = 0
	}
	summary := &models.CreatedProjectsSummary{
		Address: address,
		Items:   []models.CreatedProjectItem{},
	}
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM projects WHERE issuer_address = ?`, address).Scan(&summary.Total); err != nil {
		return nil, err
	}

	var totalClaimableFee, totalClaimableTax, totalClaimedFee, totalClaimedTax, totalCreatorLP sql.NullString
	if err := r.store.DB().QueryRow(`
		SELECT
			COALESCE((
				SELECT SUM(COALESCE(upp.claimable_fee_stable, 0))
				FROM projects p
				LEFT JOIN user_project_positions upp
					ON upp.project_address = p.project_address AND upp.address = p.issuer_address
				WHERE p.issuer_address = ?
			), 0),
			COALESCE((
				SELECT SUM(COALESCE(upp.claimable_tax_stable, 0))
				FROM projects p
				LEFT JOIN user_project_positions upp
					ON upp.project_address = p.project_address AND upp.address = p.issuer_address
				WHERE p.issuer_address = ?
			), 0),
			COALESCE((
				SELECT SUM(COALESCE(ut.amount_stable, 0))
				FROM projects p
				LEFT JOIN user_transactions ut
					ON ut.project_address = p.project_address
					AND ut.address = p.issuer_address
					AND ut.tx_type = 'claim_fees'
				WHERE p.issuer_address = ?
			), 0),
			COALESCE((
				SELECT SUM(COALESCE(ut.amount_stable, 0))
				FROM projects p
				LEFT JOIN user_transactions ut
					ON ut.project_address = p.project_address
					AND ut.address = p.issuer_address
					AND ut.tx_type = 'claim_taxes'
				WHERE p.issuer_address = ?
			), 0),
			COALESCE((
				SELECT SUM(COALESCE(fil.amount, 0))
				FROM projects p
				LEFT JOIN fee_income_ledger fil
					ON fil.project_address = p.project_address
					AND fil.income_type = 'lp_fee_creator'
				WHERE p.issuer_address = ?
			), 0)
	`, address, address, address, address, address).Scan(&totalClaimableFee, &totalClaimableTax, &totalClaimedFee, &totalClaimedTax, &totalCreatorLP); err != nil {
		return nil, err
	}

	summary.TotalClaimableFeeStable = nullString(totalClaimableFee)
	summary.TotalClaimableTaxStable = nullString(totalClaimableTax)
	summary.TotalClaimableStable = decimalAdd(summary.TotalClaimableFeeStable, summary.TotalClaimableTaxStable)
	summary.TotalClaimedFeeStable = nullString(totalClaimedFee)
	summary.TotalClaimedTaxStable = nullString(totalClaimedTax)
	summary.TotalClaimedStable = decimalAdd(summary.TotalClaimedFeeStable, summary.TotalClaimedTaxStable)
	summary.TotalEarnedFeeStable = decimalAdd(summary.TotalClaimableFeeStable, summary.TotalClaimedFeeStable)
	summary.TotalEarnedTaxStable = decimalAdd(summary.TotalClaimableTaxStable, summary.TotalClaimedTaxStable)
	summary.TotalEarnedStable = decimalAdd(summary.TotalEarnedFeeStable, summary.TotalEarnedTaxStable)
	summary.TotalCreatorLPFeeDistributedStable = nullString(totalCreatorLP)

	rows, err := r.store.DB().Query(`
		SELECT
			p.project_address,
			p.token_name,
			p.token_symbol,
			p.state,
			p.scale_tier,
			COALESCE(p.logo_url, ''),
			p.created_at,
			p.updated_at,
			COALESCE(pm.p, '0'),
			COALESCE(pm.f, '0'),
			COALESCE(pm.s_total, '0'),
			COALESCE(p.node_sold, 0),
			COALESCE(p.node_count, 0),
			COALESCE(pm.node_progress_pct, '0'),
			COALESCE(upp.claimable_fee_stable, 0),
			COALESCE(upp.claimable_tax_stable, 0),
			COALESCE(claims.claimed_fee_stable, 0),
			COALESCE(claims.claimed_tax_stable, 0),
			COALESCE(lp.creator_lp_fee_distributed_stable, 0)
		FROM projects p
		LEFT JOIN user_project_positions upp
			ON upp.project_address = p.project_address AND upp.address = p.issuer_address
		LEFT JOIN project_metrics pm
			ON pm.project_address = p.project_address
		LEFT JOIN (
			SELECT
				project_address,
				SUM(CASE WHEN tx_type = 'claim_fees' THEN COALESCE(amount_stable, 0) ELSE 0 END) AS claimed_fee_stable,
				SUM(CASE WHEN tx_type = 'claim_taxes' THEN COALESCE(amount_stable, 0) ELSE 0 END) AS claimed_tax_stable
			FROM user_transactions
			WHERE address = ?
				AND tx_type IN ('claim_fees', 'claim_taxes')
			GROUP BY project_address
		) claims ON claims.project_address = p.project_address
		LEFT JOIN (
			SELECT
				project_address,
				SUM(COALESCE(amount, 0)) AS creator_lp_fee_distributed_stable
			FROM fee_income_ledger
			WHERE income_type = 'lp_fee_creator'
			GROUP BY project_address
		) lp ON lp.project_address = p.project_address
		WHERE p.issuer_address = ?
		ORDER BY p.created_at DESC, p.project_address ASC
		LIMIT ? OFFSET ?
	`, address, address, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var item models.CreatedProjectItem
		var createdAt sql.NullTime
		var updatedAt sql.NullTime
		if err := rows.Scan(
			&item.ProjectAddress,
			&item.TokenName,
			&item.TokenSymbol,
			&item.State,
			&item.ScaleTier,
			&item.LogoURL,
			&createdAt,
			&updatedAt,
			&item.CurrentPrice,
			&item.FloorPrice,
			&item.CurrentSupply,
			&item.NodeSold,
			&item.NodeCount,
			&item.NodeProgressPct,
			&item.ClaimableFeeStable,
			&item.ClaimableTaxStable,
			&item.ClaimedFeeStable,
			&item.ClaimedTaxStable,
			&item.TotalCreatorLPFeeDistributed,
		); err != nil {
			return nil, err
		}
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		if updatedAt.Valid {
			item.UpdatedAt = updatedAt.Time.Format(timeLayout)
		}
		item.ClaimableTotalStable = decimalAdd(item.ClaimableFeeStable, item.ClaimableTaxStable)
		item.ClaimedTotalStable = decimalAdd(item.ClaimedFeeStable, item.ClaimedTaxStable)
		item.TotalEarnedFeeStable = decimalAdd(item.ClaimableFeeStable, item.ClaimedFeeStable)
		item.TotalEarnedTaxStable = decimalAdd(item.ClaimableTaxStable, item.ClaimedTaxStable)
		item.TotalEarnedStable = decimalAdd(item.TotalEarnedFeeStable, item.TotalEarnedTaxStable)
		summary.Items = append(summary.Items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	summary.ProjectCount = int(summary.Total)
	summary.Limit = limit
	summary.Offset = offset
	summary.PaginationMeta = models.NewPaginationMeta(summary.Total, summary.Limit, summary.Offset)
	return summary, nil
}

// ListCreatedProjectAddresses supports issuer-wide live aggregate refreshes
// while GetCreatedProjects returns only the requested detail page.
func (r *ProjectRepository) ListCreatedProjectAddresses(address string) ([]string, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	rows, err := r.store.DB().Query(`
		SELECT project_address
		FROM projects
		WHERE issuer_address = ?
		ORDER BY created_at DESC, project_address ASC
	`, strings.ToLower(strings.TrimSpace(address)))
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	addresses := make([]string, 0)
	for rows.Next() {
		var projectAddress string
		if err := rows.Scan(&projectAddress); err != nil {
			return nil, err
		}
		addresses = append(addresses, strings.ToLower(projectAddress))
	}
	return addresses, rows.Err()
}

func (r *ProjectRepository) GetProjectHistory(projectAddress string, query models.ProjectHistoryQuery) (*models.PagedResponse[models.ProjectHistoryItem], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if query.Limit <= 0 || query.Limit > 100 {
		query.Limit = 50
	}
	if query.Offset < 0 {
		query.Offset = 0
	}
	countSQL, countArgs := buildProjectHistoryCountQuery(projectAddress, query)
	var total uint64
	if err := r.store.DB().QueryRow(countSQL, countArgs...).Scan(&total); err != nil {
		return nil, err
	}
	historySQL, args := buildProjectHistoryQuery(projectAddress, query)
	rows, err := r.store.DB().Query(historySQL, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []models.ProjectHistoryItem
	for rows.Next() {
		var item models.ProjectHistoryItem
		var blockTime sql.NullTime
		var rawJSON string
		if err := rows.Scan(
			&item.EventType,
			&item.TxHash,
			&item.BlockNumber,
			&blockTime,
			&item.ActorAddress,
			&rawJSON,
		); err != nil {
			return nil, err
		}
		if blockTime.Valid {
			item.BlockTime = blockTime.Time.Format(timeLayout)
		}
		item.Summary = summarizeProjectHistoryEvent(item.EventType, rawJSON)
		item.AmountStable, item.AmountToken = projectHistoryAmounts(item.EventType, rawJSON)
		item.Price, item.PriceSource = historicalTradePrice(item.EventType, rawJSON, item.AmountStable, item.AmountToken)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, query.Limit, query.Offset), nil
}

func (r *ProjectRepository) GetUserPledgeHistory(projectAddress string, address string, query models.PledgeHistoryQuery) (*models.PagedResponse[models.PledgeHistoryItem], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	address = strings.ToLower(strings.TrimSpace(address))

	limit := query.Limit
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	if query.Offset < 0 {
		query.Offset = 0
	}

	countSQL, countArgs := buildPledgeHistoryCountQuery(projectAddress, address, query)
	var total uint64
	if err := r.store.DB().QueryRow(countSQL, countArgs...).Scan(&total); err != nil {
		return nil, err
	}
	querySQL, args := buildPledgeHistoryQuery(projectAddress, address, query, limit)
	rows, err := r.store.DB().Query(querySQL, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []models.PledgeHistoryItem
	for rows.Next() {
		var item models.PledgeHistoryItem
		var rawJSON string
		var blockTime sql.NullTime
		if err := rows.Scan(
			&item.EventType,
			&item.TxHash,
			&item.BlockNumber,
			&blockTime,
			&item.Address,
			&rawJSON,
		); err != nil {
			return nil, err
		}
		item.Address = strings.ToLower(item.Address)
		if blockTime.Valid {
			item.BlockTime = blockTime.Time.Format(timeLayout)
		}
		switch item.EventType {
		case "PledgeCreated":
			item.TokenAmount = decimalFromWeiString(stringFromPayload(rawJSON, "pledgedToken"))
			item.BoughtToken = decimalFromWeiString(stringFromPayload(rawJSON, "boughtToken"))
			item.BorrowedStable = decimalFromStableString(stringFromPayload(rawJSON, "borrowed"))
			item.UserPayStable = decimalFromStableString(stringFromPayload(rawJSON, "userPay"))
			item.FloorPrice = decimalFromStableString(stringFromPayload(rawJSON, "floorPrice"))
			item.Summary = "已发起质押买入：质押代币已转入项目合约，并同步记录本次稳定币债务。"
		case "Unpledged":
			item.TokenAmount = decimalFromWeiString(stringFromPayload(rawJSON, "tokenAmount"))
			item.UnlockCostStable = decimalFromStableString(stringFromPayload(rawJSON, "unlockCost"))
			item.FloorPrice = decimalFromStableString(stringFromPayload(rawJSON, "floorPrice"))
			item.Summary = "已解除部分质押：按比例偿还稳定币债务后，对应质押代币已解锁。"
		default:
			item.Summary = "已记录其他质押相关事件。"
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, query.Offset), nil
}

func (r *ProjectRepository) GetProjectGovernance(projectAddress string, limit int, offset int) (*models.ProjectGovernanceResponse, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	var total uint64
	if err := r.store.DB().QueryRow(`SELECT COUNT(1) FROM project_governance_proposals WHERE project_address = ?`, projectAddress).Scan(&total); err != nil {
		return nil, err
	}

	var nodeTokenUnitStr string
	_ = r.store.DB().QueryRow(`
		SELECT COALESCE(
		    projects.node_price_stable / NULLIF((
		        SELECT st.f_open
		        FROM scale_tier_configs st
		        WHERE st.tier_id = projects.scale_tier AND st.enabled = 1
		        ORDER BY st.version DESC
		        LIMIT 1
		    ), 0),
		    0
		) AS node_token_unit
		FROM projects
		WHERE project_address = ?
	`, projectAddress).Scan(&nodeTokenUnitStr)
	if nodeTokenUnitStr == "" {
		nodeTokenUnitStr = "0"
	}

	rows, err := r.store.DB().Query(`
		SELECT proposal_id, project_address, proposer_address, action, param_id, param_key, param_label,
		       value_unit, old_value, new_value, old_value_display, new_value_display, change_summary, metadata_uri,
		       vote_start_time, vote_end_time, queued_time, snapshot_total_voting_power, snapshot_node_epoch,
		       for_votes, against_votes, status, created_tx_hash,
		       COALESCE(executed_tx_hash, ''), created_at, executed_at
		FROM project_governance_proposals
		WHERE project_address = ?
		ORDER BY proposal_id DESC
		LIMIT ? OFFSET ?
	`, projectAddress, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	resp := &models.ProjectGovernanceResponse{
		ProjectAddress: projectAddress,
		NodeTokenUnit:  nodeTokenUnitStr,
	}
	for rows.Next() {
		var item models.GovernanceProposalItem
		var createdAt sql.NullTime
		var executedAt sql.NullTime
		if err := rows.Scan(
			&item.ProposalID,
			&item.ProjectAddress,
			&item.ProposerAddress,
			&item.Action,
			&item.ParamID,
			&item.ParamKey,
			&item.ParamLabel,
			&item.ValueUnit,
			&item.OldValue,
			&item.NewValue,
			&item.OldValueDisplay,
			&item.NewValueDisplay,
			&item.ChangeSummary,
			&item.MetadataURI,
			&item.VoteStartTime,
			&item.VoteEndTime,
			&item.QueuedTime,
			&item.SnapshotVotingPower,
			&item.SnapshotNodeEpoch,
			&item.ForVotes,
			&item.AgainstVotes,
			&item.Status,
			&item.CreatedTxHash,
			&item.ExecutedTxHash,
			&createdAt,
			&executedAt,
		); err != nil {
			return nil, err
		}
		item.ProjectAddress = strings.ToLower(item.ProjectAddress)
		item.ProposerAddress = strings.ToLower(item.ProposerAddress)
		item.CreatedTxHash = strings.ToLower(item.CreatedTxHash)
		item.ExecutedTxHash = strings.ToLower(item.ExecutedTxHash)
		item.Status = deriveGovernanceProposalStatus(item.Status, item.VoteEndTime)
		item.ForVotesDisplay = formatGovernanceVotesDisplayWithUnit(item.ForVotes, nodeTokenUnitStr)
		item.AgainstVotesDisplay = formatGovernanceVotesDisplayWithUnit(item.AgainstVotes, nodeTokenUnitStr)
		item.SnapshotVotingPower = formatGovernanceVotesDisplayWithUnit(item.SnapshotVotingPower, nodeTokenUnitStr)
		item.ForVotes = item.ForVotesDisplay
		item.AgainstVotes = item.AgainstVotesDisplay
		if createdAt.Valid {
			item.CreatedAt = createdAt.Time.Format(timeLayout)
		}
		if executedAt.Valid {
			item.ExecutedAt = executedAt.Time.Format(timeLayout)
		}
		item.Votes, _ = r.listGovernanceVotes(projectAddress, item.ProposalID, nodeTokenUnitStr)
		resp.Items = append(resp.Items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	resp.ProposalCount = int(total)
	resp.Total = total
	resp.Limit = limit
	resp.Offset = offset
	resp.PaginationMeta = models.NewPaginationMeta(total, limit, offset)
	return resp, nil
}

func (r *ProjectRepository) listGovernanceVotes(projectAddress string, proposalID uint64, nodeTokenUnit string) ([]models.GovernanceVoteItem, error) {
	rows, err := r.store.DB().Query(`
		SELECT proposal_id, project_address, voter_address, support, weight, tx_hash, block_number, block_time
		FROM project_governance_votes
		WHERE project_address = ? AND proposal_id = ?
		ORDER BY block_number ASC, id ASC
	`, strings.ToLower(strings.TrimSpace(projectAddress)), proposalID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	votes := []models.GovernanceVoteItem{}
	for rows.Next() {
		var item models.GovernanceVoteItem
		var blockTime sql.NullTime
		if err := rows.Scan(
			&item.ProposalID,
			&item.ProjectAddress,
			&item.VoterAddress,
			&item.Support,
			&item.Weight,
			&item.TxHash,
			&item.BlockNumber,
			&blockTime,
		); err != nil {
			return nil, err
		}
		item.ProjectAddress = strings.ToLower(item.ProjectAddress)
		item.VoterAddress = strings.ToLower(item.VoterAddress)
		item.TxHash = strings.ToLower(item.TxHash)
		item.WeightDisplay = formatGovernanceVotesDisplayWithUnit(item.Weight, nodeTokenUnit)
		item.Weight = item.WeightDisplay
		if blockTime.Valid {
			item.BlockTime = blockTime.Time.Format(timeLayout)
		}
		votes = append(votes, item)
	}
	return votes, rows.Err()
}

func formatGovernanceVotesDisplay(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "0"
	}
	if strings.Contains(raw, ".") {
		raw = strings.TrimRight(strings.TrimRight(raw, "0"), ".")
	}
	if raw == "" {
		return "0"
	}
	return raw
}

func deriveGovernanceProposalStatus(status string, endTime uint64) string {
	status = strings.ToLower(strings.TrimSpace(status))
	if status == "active" && endTime > 0 && uint64(time.Now().Unix()) >= endTime {
		return "pending_tally"
	}
	return status
}

func formatGovernanceVotesDisplayWithUnit(raw string, nodeTokenUnit string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "0"
	}
	unitVal := strings.TrimSpace(nodeTokenUnit)
	if unitVal == "" || unitVal == "0" {
		return formatGovernanceVotesDisplay(raw)
	}
	unitRat, ok := new(big.Rat).SetString(normalizeDecimal(unitVal))
	if !ok || unitRat.Sign() <= 0 {
		return formatGovernanceVotesDisplay(raw)
	}
	valRat, ok := new(big.Rat).SetString(normalizeDecimal(raw))
	if !ok {
		return "0"
	}
	res := new(big.Rat).Quo(valRat, unitRat)
	return trimDecimal(res.FloatString(4))
}

func (r *ProjectRepository) GetProjectIndexingStatus(projectAddress string, chainID int64, platformAddress string) (*models.ProjectIndexingStatus, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	platformAddress = strings.ToLower(strings.TrimSpace(platformAddress))

	status := &models.ProjectIndexingStatus{
		ProjectAddress: projectAddress,
		ChainID:        chainID,
		Status:         "not_started",
		DataSource:     "mysql-indexer",
	}

	var eventsIndexed sql.NullInt64
	var lastEventBlock sql.NullInt64
	var lastEventAt sql.NullTime
	_ = r.store.DB().QueryRow(`
		SELECT COUNT(1), MAX(block_number), MAX(block_time)
		FROM chain_events
		WHERE project_address = ?
	`, projectAddress).Scan(&eventsIndexed, &lastEventBlock, &lastEventAt)
	if eventsIndexed.Valid && eventsIndexed.Int64 > 0 {
		status.EventsIndexed = uint64(eventsIndexed.Int64)
	}
	if lastEventBlock.Valid && lastEventBlock.Int64 > 0 {
		status.LastEventBlock = uint64(lastEventBlock.Int64)
	}
	if lastEventAt.Valid {
		status.LastEventAt = lastEventAt.Time.Format(timeLayout)
	}

	var snapshotBlock sql.NullInt64
	var snapshotAt sql.NullTime
	_ = r.store.DB().QueryRow(`
		SELECT block_number, synced_at
		FROM project_onchain_snapshots
		WHERE project_address = ?
		ORDER BY block_number DESC
		LIMIT 1
	`, projectAddress).Scan(&snapshotBlock, &snapshotAt)
	if snapshotBlock.Valid && snapshotBlock.Int64 > 0 {
		status.LastSnapshotBlock = uint64(snapshotBlock.Int64)
	}
	if snapshotAt.Valid {
		status.LastSnapshotAt = snapshotAt.Time.Format(timeLayout)
	}

	var metricsBlock sql.NullInt64
	var metricsUpdatedAt sql.NullTime
	_ = r.store.DB().QueryRow(`
		SELECT block_number, updated_at
		FROM project_metrics
		WHERE project_address = ?
	`, projectAddress).Scan(&metricsBlock, &metricsUpdatedAt)
	if metricsBlock.Valid && metricsBlock.Int64 > 0 {
		status.MetricsBlock = uint64(metricsBlock.Int64)
	}
	if metricsUpdatedAt.Valid {
		status.MetricsUpdatedAt = metricsUpdatedAt.Time.Format(timeLayout)
	}

	status.ProjectCheckpoint = r.checkpointFor(chainID, projectAddress)
	if platformAddress != "" {
		status.PlatformCheckpoint = r.checkpointFor(chainID, platformAddress)
	}

	if status.LastEventBlock > status.MetricsBlock {
		status.UnappliedEventLag = status.LastEventBlock - status.MetricsBlock
	}
	if status.LastEventBlock > status.LastSnapshotBlock {
		status.SnapshotLag = status.LastEventBlock - status.LastSnapshotBlock
	}
	if status.LastEventBlock > status.ProjectCheckpoint {
		status.CheckpointLag = status.LastEventBlock - status.ProjectCheckpoint
	}

	status.NeedsReconcile = status.UnappliedEventLag > 0 || status.SnapshotLag > 0
	switch {
	case status.EventsIndexed == 0 && status.LastSnapshotBlock == 0:
		status.Status = "not_started"
		status.RecommendedAction = "run worker with this project address and verify RPC/project configuration"
	case status.CheckpointLag > 0:
		status.Status = "syncing"
		status.RecommendedAction = "run worker until checkpoint reaches the latest project event block"
	case status.NeedsReconcile:
		status.Status = "stalled"
		status.RecommendedAction = "run go run ./cmd/reconcile -apply for this project, then run worker once"
	default:
		status.Status = "healthy"
		status.RecommendedAction = "none"
	}

	return status, nil
}

func (r *ProjectRepository) checkpointFor(chainID int64, contractAddress string) uint64 {
	contractAddress = strings.ToLower(strings.TrimSpace(contractAddress))
	if contractAddress == "" {
		return 0
	}
	var checkpoint sql.NullInt64
	_ = r.store.DB().QueryRow(`
		SELECT MAX(last_scanned_block)
		FROM indexer_checkpoints
		WHERE chain_id = ? AND contract_address = ?
	`, chainID, contractAddress).Scan(&checkpoint)
	if checkpoint.Valid && checkpoint.Int64 > 0 {
		return uint64(checkpoint.Int64)
	}
	return 0
}

func (r *ProjectRepository) GetTransactionIndexStatus(txHash string, chainID int64) (*models.TransactionStatusResponse, error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}

	txHash = strings.ToLower(strings.TrimSpace(txHash))
	resp := &models.TransactionStatusResponse{
		TxHash:     txHash,
		ChainID:    chainID,
		Status:     "not_indexed",
		DataSource: "mysql-indexer",
		Events:     []models.TransactionIndexedEvent{},
	}

	rows, err := r.store.DB().Query(`
		SELECT event_name, COALESCE(project_address, ''), COALESCE(user_address, ''),
		       log_index, block_number, block_time
		FROM chain_events
		WHERE tx_hash = ?
		ORDER BY log_index ASC
	`, txHash)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var event models.TransactionIndexedEvent
		var blockTime sql.NullTime
		if err := rows.Scan(
			&event.EventName,
			&event.ProjectAddress,
			&event.UserAddress,
			&event.LogIndex,
			&event.BlockNumber,
			&blockTime,
		); err != nil {
			return nil, err
		}
		event.ProjectAddress = strings.ToLower(event.ProjectAddress)
		event.UserAddress = strings.ToLower(event.UserAddress)
		if blockTime.Valid {
			event.BlockTime = blockTime.Time.Format(timeLayout)
		}
		if resp.IndexedBlockNumber == 0 || event.BlockNumber < resp.IndexedBlockNumber {
			resp.IndexedBlockNumber = event.BlockNumber
		}
		if resp.IndexedAt == "" {
			resp.IndexedAt = event.BlockTime
		}
		resp.Events = append(resp.Events, event)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	resp.Indexed = len(resp.Events) > 0
	if resp.Indexed {
		resp.Status = "indexed"
		resp.BlockNumber = resp.IndexedBlockNumber
	}

	var checkpoint sql.NullInt64
	_ = r.store.DB().QueryRow(`
		SELECT MAX(last_scanned_block)
		FROM indexer_checkpoints
		WHERE chain_id = ?
	`, chainID).Scan(&checkpoint)
	if checkpoint.Valid && checkpoint.Int64 > 0 {
		resp.CheckpointBlock = uint64(checkpoint.Int64)
		if resp.BlockNumber > 0 && resp.CheckpointBlock >= resp.BlockNumber {
			resp.CheckpointLag = resp.CheckpointBlock - resp.BlockNumber
		}
	}

	return resp, nil
}

func (r *ProjectRepository) getScaleTierSnapshot(scaleTier string) models.ScaleTierSnapshot {
	snapshot := models.ScaleTierSnapshot{ScaleTier: scaleTier}
	if !r.IsAvailable() {
		return snapshot
	}

	_ = r.store.DB().QueryRow(`
		SELECT tier_id, tier_name, version, curve_table_address, graduation_adapter, f_open,
		       min_node_count, default_node_count, max_node_count,
		       min_node_price, default_node_price, max_node_price, node_sale_duration,
		       node_vesting_cliff_duration, node_vesting_total_duration,
		       governance_voting_period, governance_timelock, graduation_min_trading_duration, graduation_notice, graduation_volume_window, graduation_turnover_threshold_bps,
		       curve_params_hash, curve_points_hash, curve_code_hash, curve_runtime_code_hash,
		       curve_factory_created, curve_registered, curve_production_table, dependency_integrity_verified, integrity_snapshot_block, enabled
		FROM scale_tier_configs
		WHERE tier_id = ?
		ORDER BY effective_block DESC, version DESC
		LIMIT 1
	`, scaleTier).Scan(
		&snapshot.ScaleTier,
		&snapshot.TierName,
		&snapshot.Version,
		&snapshot.CurveTableAddress,
		&snapshot.GraduationAdapter,
		&snapshot.FOpen,
		&snapshot.MinNodeCount,
		&snapshot.DefaultNodeCount,
		&snapshot.MaxNodeCount,
		&snapshot.MinNodePrice,
		&snapshot.DefaultNodePrice,
		&snapshot.MaxNodePrice,
		&snapshot.NodeSaleDuration,
		&snapshot.NodeVestingCliffDuration,
		&snapshot.NodeVestingTotalDuration,
		&snapshot.GovernanceVotingPeriod,
		&snapshot.GovernanceTimelock,
		&snapshot.GraduationMinTradingDuration,
		&snapshot.GraduationNotice,
		&snapshot.GraduationVolumeWindow,
		&snapshot.GraduationTurnoverBps,
		&snapshot.CurveParamsHash,
		&snapshot.CurvePointsHash,
		&snapshot.CurveCodeHash,
		&snapshot.CurveRuntimeCodeHash,
		&snapshot.CurveFactoryCreated,
		&snapshot.CurveRegistered,
		&snapshot.CurveProductionTable,
		&snapshot.DependencyIntegrityVerified,
		&snapshot.IntegritySnapshotBlock,
		&snapshot.Enabled,
	)
	return snapshot
}

const timeLayout = "2006-01-02T15:04:05-07:00"

func buildProjectHistoryQuery(projectAddress string, query models.ProjectHistoryQuery) (string, []interface{}) {
	args := []interface{}{projectAddress}
	where := `
		SELECT event_name, tx_hash, block_number, block_time, COALESCE(user_address, ''), CAST(raw_json AS CHAR)
		FROM chain_events
		WHERE project_address = ?`
	where, args = appendProjectHistoryFilters(where, args, query)
	order := "DESC"
	if strings.EqualFold(strings.TrimSpace(query.SortOrder), "asc") {
		order = "ASC"
	}
	where += " ORDER BY block_number " + order + ", log_index " + order + " LIMIT ? OFFSET ?"
	args = append(args, query.Limit, query.Offset)
	return where, args
}

func buildProjectHistoryCountQuery(projectAddress string, query models.ProjectHistoryQuery) (string, []interface{}) {
	args := []interface{}{projectAddress}
	where := `
		SELECT COUNT(1)
		FROM chain_events
		WHERE project_address = ?`
	return appendProjectHistoryFilters(where, args, query)
}

func appendProjectHistoryFilters(where string, args []interface{}, query models.ProjectHistoryQuery) (string, []interface{}) {
	if len(query.EventTypes) > 0 {
		placeholders := make([]string, 0, len(query.EventTypes))
		for _, eventType := range query.EventTypes {
			placeholders = append(placeholders, "?")
			args = append(args, eventType)
		}
		where += " AND event_name IN (" + strings.Join(placeholders, ", ") + ")"
	}
	if actorAddress := strings.TrimSpace(query.ActorAddress); actorAddress != "" {
		where += " AND user_address = ?"
		args = append(args, strings.ToLower(actorAddress))
	}
	if query.StartTime != "" {
		where += " AND block_time >= ?"
		args = append(args, query.StartTime)
	}
	if query.EndTime != "" {
		where += " AND block_time <= ?"
		args = append(args, query.EndTime)
	}
	return where, args
}

func buildPledgeHistoryQuery(projectAddress, address string, query models.PledgeHistoryQuery, limit int) (string, []interface{}) {
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	args := []interface{}{projectAddress, address}
	where := `
		SELECT event_name, tx_hash, block_number, block_time, COALESCE(user_address, ''), raw_json
		FROM chain_events
		WHERE project_address = ?
		  AND user_address = ?`
	where, args = appendPledgeHistoryFilters(where, args, query)
	if query.StartBlock > 0 {
		where += " AND block_number >= ?"
		args = append(args, query.StartBlock)
	}
	if query.EndBlock > 0 {
		where += " AND block_number <= ?"
		args = append(args, query.EndBlock)
	}
	where += " AND event_name IN ('PledgeCreated', 'Unpledged')"
	order := "DESC"
	if strings.EqualFold(strings.TrimSpace(query.SortOrder), "asc") {
		order = "ASC"
	}
	where += " ORDER BY block_number " + order + ", log_index " + order + " LIMIT ? OFFSET ?"
	args = append(args, limit, query.Offset)
	return where, args
}

func buildPledgeHistoryCountQuery(projectAddress, address string, query models.PledgeHistoryQuery) (string, []interface{}) {
	args := []interface{}{projectAddress, address}
	where := `
		SELECT COUNT(1)
		FROM chain_events
		WHERE project_address = ?
		  AND user_address = ?`
	where, args = appendPledgeHistoryFilters(where, args, query)
	if query.StartBlock > 0 {
		where += " AND block_number >= ?"
		args = append(args, query.StartBlock)
	}
	if query.EndBlock > 0 {
		where += " AND block_number <= ?"
		args = append(args, query.EndBlock)
	}
	where += " AND event_name IN ('PledgeCreated', 'Unpledged')"
	return where, args
}

func appendPledgeHistoryFilters(where string, args []interface{}, query models.PledgeHistoryQuery) (string, []interface{}) {
	types := query.EventTypes
	if len(types) == 0 {
		if eventType := strings.TrimSpace(query.EventType); eventType != "" && eventType != "all" {
			types = []string{eventType}
		}
	}
	if len(types) > 0 {
		placeholders := make([]string, 0, len(types))
		for _, eventType := range types {
			placeholders = append(placeholders, "?")
			args = append(args, eventType)
		}
		where += " AND event_name IN (" + strings.Join(placeholders, ", ") + ")"
	}
	if query.StartTime != "" {
		where += " AND block_time >= ?"
		args = append(args, query.StartTime)
	}
	if query.EndTime != "" {
		where += " AND block_time <= ?"
		args = append(args, query.EndTime)
	}
	return where, args
}

func nullString(value sql.NullString) string {
	if value.Valid {
		return value.String
	}
	return ""
}

func displayStoredDecimal(value sql.NullString) string {
	if !value.Valid {
		return ""
	}
	return trimDecimal(value.String)
}

func applyNodeReleaseView(position *models.UserPosition, nodeTokenUnit string) {
	if position == nil {
		return
	}
	position.UnreleasedNodeToken = decimalPositiveSub(position.NodeTokenAmount, position.ClaimableUnlockedToken)
	position.NodeReleaseProgressPct = decimalPercentComplete(position.NodeLockedTotal, position.UnreleasedNodeToken)
	position.IsFullNode = decimalGte(position.UnreleasedNodeToken, nodeTokenUnit)
}

func applyPortfolioNodeReleaseView(item *models.PortfolioItem, nodeTokenUnit string) {
	if item == nil {
		return
	}
	item.UnreleasedNodeToken = decimalPositiveSub(item.NodeTokenAmount, item.ClaimableUnlockedToken)
	item.NodeReleaseProgressPct = decimalPercentComplete(item.NodeLockedTotal, item.UnreleasedNodeToken)
	item.IsFullNode = decimalGte(item.UnreleasedNodeToken, nodeTokenUnit)
}

func decimalPositiveSub(left string, right string) string {
	value := decimalSub(left, right)
	if strings.HasPrefix(value, "-") {
		return "0"
	}
	return value
}

func decimalPercentComplete(total string, unreleased string) string {
	totalRat, ok := new(big.Rat).SetString(normalizeDecimal(total))
	if !ok || totalRat.Sign() <= 0 {
		return "0"
	}
	unreleasedRat, ok := new(big.Rat).SetString(normalizeDecimal(unreleased))
	if !ok || unreleasedRat.Sign() < 0 {
		unreleasedRat = new(big.Rat)
	}
	vestedRat := new(big.Rat).Sub(totalRat, unreleasedRat)
	if vestedRat.Sign() < 0 {
		vestedRat = new(big.Rat)
	}
	vestedRat.Mul(vestedRat, big.NewRat(100, 1))
	vestedRat.Quo(vestedRat, totalRat)
	return trimDecimal(vestedRat.FloatString(6))
}

func decimalGte(left string, right string) bool {
	leftRat, ok := new(big.Rat).SetString(normalizeDecimal(left))
	if !ok {
		leftRat = new(big.Rat)
	}
	rightRat, ok := new(big.Rat).SetString(normalizeDecimal(right))
	if !ok || rightRat.Sign() <= 0 {
		return leftRat.Sign() > 0
	}
	return leftRat.Cmp(rightRat) >= 0
}

func decimalAdd(left string, right string) string {
	l, ok := new(big.Rat).SetString(normalizeDecimal(left))
	if !ok {
		l = new(big.Rat)
	}
	r, ok := new(big.Rat).SetString(normalizeDecimal(right))
	if !ok {
		r = new(big.Rat)
	}
	return trimDecimal(new(big.Rat).Add(l, r).FloatString(18))
}

func decimalBps(numerator string, denominator string) uint64 {
	n, ok := new(big.Rat).SetString(normalizeDecimal(numerator))
	if !ok || n.Sign() <= 0 {
		return 0
	}
	d, ok := new(big.Rat).SetString(normalizeDecimal(denominator))
	if !ok || d.Sign() <= 0 {
		return 0
	}
	n.Mul(n, big.NewRat(10000, 1))
	n.Quo(n, d)
	out, _ := n.Float64()
	if out < 0 {
		return 0
	}
	return uint64(out)
}

func summarizeProjectHistoryEvent(eventName string, rawJSON string) string {
	switch eventName {
	case "AltTokenClaimed":
		return "已领取托管中的附属代币。"
	case "Approval":
		return "已记录一笔项目代币授权。"
	case "ProjectCreated":
		return "项目已创建，进入节点认购阶段。"
	case "NodeSubscribed":
		nodes := intFromPayload(rawJSON, "nodes")
		if nodes > 0 {
			return "已记录节点认购，认购数量为 " + strconv.FormatInt(nodes, 10) + " 个节点名额。"
		}
		return "已记录节点认购。"
	case "TradingStarted":
		return "节点认购结束，曲线交易已开启。"
	case "Buy":
		return "钱包已通过 SeedX 曲线买入项目代币。"
	case "Sell":
		return "钱包已将项目代币卖回 SeedX 储备池。"
	case "CostBasisUpdated":
		return "已更新账户的链上成本基准。"
	case "CreationFeeUpdated":
		return "平台项目创建费已更新。"
	case "CurveTableCommitmentRegistered":
		return "曲线表承诺已登记。"
	case "CurveTableRegistered":
		return "曲线表配置已登记。"
	case "ExternalPoolMigrationCreated":
		return "已创建外部流动性池迁移记录。"
	case "FeePolicyUpdated":
		return "项目手续费与分账策略已更新。"
	case "PledgeCreated":
		return "已发起质押买入，并生成对应稳定币债务。"
	case "Unpledged":
		return "已偿还对应债务并解除质押代币。"
	case "NodeLocked":
		return "钱包已锁定代币，成为有效节点。"
	case "UnlockedClaimed":
		return "已领取解锁后的节点代币。"
	case "FeesClaimed":
		return "已领取可提取的手续费收益。"
	case "TaxesClaimed":
		return "已领取可提取的税费收益。"
	case "ProposalCreated":
		return "治理提案已创建，进入投票阶段。"
	case "VoteCast":
		return "已完成一次治理投票。"
	case "ProposalExecuted":
		return "治理提案已执行完成。"
	case "ProposalTallied":
		return "治理提案已完成计票。"
	case "GraduationAnnounced":
		return "项目已发布毕业公告，进入公告等待期。"
	case "GraduationExecuted":
		return "项目已完成毕业迁移。"
	case "LaunchFailed":
		return "节点认购未满足发射条件，项目已进入发射失败状态。"
	case "LPFeeDistributed":
		return "外部流动性池手续费已完成分配。"
	case "NativeReceived":
		return "多签合约已收到原生币。"
	case "PlatformIncomeRecorded":
		return "平台收入已在链上登记。"
	case "ProductionCurveCreated":
		return "生产曲线实例已创建。"
	case "ProfitTaxCharged":
		return "本次卖出盈利税已完成计提。"
	case "RefundClaimed":
		return "用户已领取节点认购退款。"
	case "ScaleTierUpdated":
		return "平台项目规模档位已更新。"
	case "ScaleTierVersionUpdated":
		return "平台项目规模档位版本已更新。"
	case "SignerAdded":
		return "多签签名人已新增。"
	case "SignerRemoved":
		return "多签签名人已移除。"
	case "SignerReplaced":
		return "多签签名人已替换。"
	case "ThresholdUpdated":
		return "多签审批阈值已更新。"
	case "TransactionApproved":
		return "多签交易已获得一笔批准。"
	case "TransactionExecuted":
		return "多签交易已执行。"
	case "TransactionSubmitted":
		return "多签交易已提交。"
	case "UniswapV4Graduated":
		return "项目已通过适配器完成 Uniswap v4 毕业。"
	case "FloorRatchet":
		return "地板价已上调。"
	case "Transfer":
		return "已记录一笔代币转账。"
	default:
		return "已记录其他链上事件。"
	}
}

func projectHistoryAmounts(eventName string, rawJSON string) (string, string) {
	switch eventName {
	case "NodeSubscribed":
		return decimalFromStableString(stringFromPayload(rawJSON, "usdtAmount")), decimalFromWeiString(stringFromPayload(rawJSON, "tokenAmount"))
	case "Buy":
		return decimalFromStableString(stringFromPayload(rawJSON, "cashIn")), decimalFromWeiString(stringFromPayload(rawJSON, "tokenOut"))
	case "Sell":
		return decimalFromStableString(stringFromPayload(rawJSON, "cashOut")), decimalFromWeiString(stringFromPayload(rawJSON, "tokenIn"))
	case "PledgeCreated":
		return decimalFromStableString(stringFromPayload(rawJSON, "borrowed")), decimalFromWeiString(stringFromPayload(rawJSON, "pledgedToken"))
	case "Unpledged":
		return decimalFromStableString(stringFromPayload(rawJSON, "unlockCost")), decimalFromWeiString(stringFromPayload(rawJSON, "tokenAmount"))
	case "NodeLocked", "UnlockedClaimed", "Transfer":
		return "", decimalFromWeiString(firstNonEmptyPayload(rawJSON, "tokenAmount", "amount", "value"))
	case "FeesClaimed", "TaxesClaimed":
		return decimalFromStableString(stringFromPayload(rawJSON, "amount")), ""
	default:
		return "", ""
	}
}

func historicalTradePrice(eventName string, rawJSON string, amountStable string, amountToken string) (string, string) {
	switch eventName {
	case "Buy", "Sell", "PledgeCreated", "Unpledged":
	default:
		return "", ""
	}
	rawPrice := decimalFromStableString(stringFromPayload(rawJSON, "currentPrice"))
	if normalizeDecimal(rawPrice) != "0" {
		return rawPrice, "event.currentPrice"
	}
	if normalizeDecimal(amountStable) == "0" || normalizeDecimal(amountToken) == "0" {
		return "", ""
	}
	stable := parseFloatOrZero(amountStable)
	token := parseFloatOrZero(amountToken)
	if stable <= 0 || token <= 0 {
		return "", ""
	}
	return fmt.Sprintf("%.18f", stable/token), "derived.amounts"
}

func firstNonEmptyPayload(rawJSON string, keys ...string) string {
	for _, key := range keys {
		if value := stringFromPayload(rawJSON, key); strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func (r *ProjectRepository) BackfillGovernanceProposals() error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}

	rows, err := r.store.DB().Query(`
		SELECT proposal_id, project_address, param_id, new_value, old_value
		FROM project_governance_proposals
	`)
	if err != nil {
		return err
	}
	defer rows.Close()

	type proposalInfo struct {
		proposalID     uint64
		projectAddress string
		paramID        uint8
		newValue       string
		oldValue       string
	}
	var list []proposalInfo
	for rows.Next() {
		var item proposalInfo
		if err := rows.Scan(&item.proposalID, &item.projectAddress, &item.paramID, &item.newValue, &item.oldValue); err != nil {
			return err
		}
		list = append(list, item)
	}

	for _, item := range list {
		paramKey, paramLabel, valueUnit := governanceParamMeta(uint64(item.paramID))
		oldVal := item.oldValue
		if oldVal == "" {
			column := ""
			switch item.paramID {
			case 5:
				column = "fee_issuer_bps"
			case 8:
				column = "tax_issuer_bps"
			case 10:
				column = "lp_fee_creator_bps"
			case 11:
				column = "lp_fee_platform_bps"
			case 12:
				column = "ratchet_threshold_bps"
			case 13:
				column = "graduation_min_trading_duration"
			}
			if column != "" {
				_ = r.store.DB().QueryRow(
					fmt.Sprintf("SELECT COALESCE(%s, '') FROM projects WHERE project_address = ?", column),
					strings.ToLower(item.projectAddress),
				).Scan(&oldVal)
			}
		}

		oldDisplay := governanceParamDisplay(uint64(item.paramID), oldVal)
		newDisplay := governanceParamDisplay(uint64(item.paramID), item.newValue)
		changeSummary := governanceChangeSummary(paramLabel, oldDisplay, newDisplay)

		_, _ = r.store.DB().Exec(`
			UPDATE project_governance_proposals
			SET param_key = ?,
			    param_label = ?,
			    value_unit = ?,
			    old_value = ?,
			    old_value_display = ?,
			    new_value_display = ?,
			    change_summary = ?,
			    updated_at = CURRENT_TIMESTAMP(3)
			WHERE project_address = ? AND proposal_id = ?
		`, paramKey, paramLabel, valueUnit, oldVal, oldDisplay, newDisplay, changeSummary, item.projectAddress, item.proposalID)
	}

	return nil
}

func (r *ProjectRepository) HasOpenProposalForParam(projectAddress string, paramID uint8) (bool, error) {
	if !r.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	var count int
	err := r.store.DB().QueryRow(`
		SELECT COUNT(1)
		FROM project_governance_proposals
		WHERE project_address = ?
		  AND param_id = ?
		  AND status IN ('active', 'pending_tally', 'passed')
	`, projectAddress, paramID).Scan(&count)
	return count > 0, err
}
