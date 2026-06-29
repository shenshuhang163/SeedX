package services

import (
	"errors"
	"log"
	"strings"

	"github.com/ethereum/go-ethereum/common"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type AdminService struct{}

func NewAdminService() *AdminService {
	return &AdminService{}
}

func (s *AdminService) repo() *repositories.AdminRepository {
	return repositories.NewAdminRepository(app.Store())
}

func (s *AdminService) ListPlatformConfigs() ([]models.PlatformConfigItem, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ListPlatformConfigs()
	}
	return nil, errors.New("mysql store unavailable")
}

func (s *AdminService) UpsertPlatformConfig(req models.UpsertPlatformConfigRequest, operator string) (*models.PlatformConfigActionResponse, error) {
	if strings.TrimSpace(req.ConfigKey) == "" {
		return nil, errors.New("configKey is required")
	}
	if strings.TrimSpace(req.ConfigValueJSON) == "" {
		return nil, errors.New("configValueJson is required")
	}

	item, err := s.repo().UpsertPlatformConfig(models.UpsertPlatformConfigRequest{ConfigKey: req.ConfigKey, ConfigValueJSON: req.ConfigValueJSON, EffectiveAt: req.EffectiveAt, CreatedBy: operator})
	if err != nil {
		return nil, err
	}
	return &models.PlatformConfigActionResponse{Executed: true, Config: item}, nil
}

func (s *AdminService) PublishPlatformAnnouncement(req models.PublishPlatformAnnouncementRequest, operator string) (*models.PublishPlatformAnnouncementResponse, error) {
	if strings.TrimSpace(req.Title) == "" {
		return nil, errors.New("title is required")
	}
	if strings.TrimSpace(req.Body) == "" {
		return nil, errors.New("body is required")
	}

	message, err := s.repo().PublishPlatformAnnouncement(models.PublishPlatformAnnouncementRequest{Title: req.Title, Body: req.Body, PublishedBy: operator})
	if err != nil {
		return nil, err
	}
	return message, nil
}

func (s *AdminService) GetDiagnostics() (*models.AdminDiagnosticsResponse, error) {
	response := &models.AdminDiagnosticsResponse{
		Storage:            "unavailable",
		RuntimeChecks:      RuntimeConfigChecks(),
		IndexerCheckpoints: []models.IndexerCheckpointItem{},
		WorkerStatusRows:   []models.WorkerStatusItem{},
		IndustrialGate: models.IndustrialGateSummary{
			Status:               "blocked",
			LocalModeAvailable:   true,
			VerifyAdminRequired:  true,
			RequiredAuditActions: requiredIndustrialAuditActions(),
			RecommendedAction:    "enable mysql, worker, rpc health, smoke evidence, and VERIFY_ADMIN_PRIVATE_KEY for testnet-evidence gate",
		},
	}

	repo := s.repo()
	if repo.IsAvailable() {
		response.Storage = "mysql"
		checkpoints, latestEventBlock, latestSnapshotBlock, err := repo.GetDiagnostics()
		if err != nil {
			return nil, err
		}
		statusRows, err := repo.ListWorkerStatuses()
		if err != nil {
			return nil, err
		}
		response.IndexerCheckpoints = checkpoints
		response.WorkerStatusRows = statusRows
		response.LatestEventBlock = latestEventBlock
		response.LatestSnapshotBlock = latestSnapshotBlock
	}
	testnetRepo := repositories.NewTestnetRepository(app.Store())
	if testnetRepo.IsAvailable() {
		if worker, err := testnetRepo.GetLatestWorkerRun(); err == nil {
			worker.ConfirmationWindow = configuredConfirmationWindow()
			response.LatestWorkerRun = worker
		}
		if smokeRuns, err := testnetRepo.ListSmokeRuns(1); err == nil && len(smokeRuns) > 0 {
			response.LatestSmokeRun = smokeRuns[0]
		}
		if rpc, err := testnetRepo.LatestRPCHealth(); err == nil {
			response.LatestRPCHealth = rpc
		}
	}
	response.IndustrialGate = buildIndustrialGateSummary(response)
	return response, nil
}

func buildIndustrialGateSummary(response *models.AdminDiagnosticsResponse) models.IndustrialGateSummary {
	summary := models.IndustrialGateSummary{
		Status:               "blocked",
		LocalModeAvailable:   true,
		VerifyAdminRequired:  true,
		LastIndexedBlock:     response.LatestEventBlock,
		LatestWorkerStatus:   response.LatestWorkerRun.Status,
		LatestSmokeStatus:    response.LatestSmokeRun.Status,
		LatestRPCStatus:      response.LatestRPCHealth.Status,
		RequiredAuditActions: requiredIndustrialAuditActions(),
		RecommendedAction:    "run npm run check:industrial -- -Mode testnet-evidence after backend, worker, mysql, and admin verify key are ready",
	}
	hasError := false
	for _, check := range response.RuntimeChecks {
		if check.Status == "fail" && check.Severity == "error" {
			hasError = true
			break
		}
	}
	workerOK := response.LatestWorkerRun.Status == "healthy" || response.LatestWorkerRun.Status == "success"
	smokeOK := response.LatestSmokeRun.Status == "success" || response.LatestSmokeRun.Status == "completed"
	rpcOK := response.LatestRPCHealth.Status == "healthy"
	indexOK := response.LatestEventBlock > 0
	summary.TestnetEvidenceReady = !hasError && workerOK && smokeOK && rpcOK && indexOK
	if summary.TestnetEvidenceReady {
		summary.Status = "ready"
		summary.RecommendedAction = "run testnet-evidence industrial gate and archive the generated run log"
	} else if !hasError && (workerOK || smokeOK || rpcOK || indexOK) {
		summary.Status = "degraded"
	}
	return summary
}

func requiredIndustrialAuditActions() []string {
	return []string{
		"execute_multisig",
		"graylist_upsert",
		"graylist_remove",
		"support_assign",
		"support_reply",
		"support_update_status",
		"support_upsert_canned_reply",
		"support_delete_canned_reply",
		"treasury_income_indexed",
	}
}

func (s *AdminService) graylistRepo() *repositories.GraylistRepository {
	return repositories.NewGraylistRepository(app.Store())
}

// ListGraylist 查询灰名单/黑名单
func (s *AdminService) ListGraylist(level string) ([]models.ProjectGraylist, error) {
	repo := s.graylistRepo()
	if repo.IsAvailable() {
		return repo.List(level)
	}
	return []models.ProjectGraylist{}, nil
}

// UpsertGraylist 添加或更新灰名单
func (s *AdminService) UpsertGraylist(req models.GraylistUpsertRequest, operator string) error {
	repo := s.graylistRepo()
	if !repo.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	// 记录审计日志 (AC-8-4)，写入失败时打印日志而非静默丢弃
	if err := repo.InsertConfigAuditLog("graylist_"+req.Level, req.ProjectAddress, req.Reason, operator); err != nil {
		log.Printf("[admin] 灰名单配置审计日志写入失败 operator=%s project=%s: %v", operator, req.ProjectAddress, err)
	}
	if err := s.repo().InsertAdminActionAuditLog(operator, "graylist_upsert", "project", req.ProjectAddress, "", `{"source":"graylist"}`); err != nil {
		log.Printf("[admin] 灰名单操作审计日志写入失败 operator=%s project=%s: %v", operator, req.ProjectAddress, err)
	}
	return repo.Upsert(req, operator)
}

// RemoveGraylist 移除灰名单
func (s *AdminService) RemoveGraylist(projectAddress, operator string) error {
	repo := s.graylistRepo()
	if !repo.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	// 记录审计日志，写入失败时打印日志而非静默丢弃
	if err := repo.InsertConfigAuditLog("graylist_remove", projectAddress, "", operator); err != nil {
		log.Printf("[admin] 灰名单移除配置审计日志写入失败 operator=%s project=%s: %v", operator, projectAddress, err)
	}
	if err := s.repo().InsertAdminActionAuditLog(operator, "graylist_remove", "project", projectAddress, "", `{"source":"graylist"}`); err != nil {
		log.Printf("[admin] 灰名单移除操作审计日志写入失败 operator=%s project=%s: %v", operator, projectAddress, err)
	}
	return repo.Remove(projectAddress)
}

// ListConfigAuditLogs 查询配置变更审计日志
func (s *AdminService) ListConfigAuditLogs(paramKey string, limit int) ([]models.ConfigAuditLog, error) {
	repo := s.graylistRepo()
	if repo.IsAvailable() {
		return repo.ListConfigAuditLogs(paramKey, limit)
	}
	return []models.ConfigAuditLog{}, nil
}

// GetPublicGraylistRules 公开灰名单判定规则 (AC-10-6)
func (s *AdminService) GetPublicGraylistRules() (interface{}, error) {
	// 返回所有灰名单/黑名单项目及其判定规则，公开透明
	repo := s.graylistRepo()
	if repo.IsAvailable() {
		items, err := repo.List("")
		if err != nil {
			return nil, err
		}
		return map[string]interface{}{
			"rule":  "灰名单/黑名单由平台运营团队根据项目安全性、合规性和社区反馈判定。所有判定规则和记录均公开透明。",
			"items": items,
		}, nil
	}
	return map[string]interface{}{
		"rule":  "灰名单/黑名单由平台运营团队根据项目安全性、合规性和社区反馈判定。所有判定规则和记录均公开透明。",
		"items": []interface{}{},
	}, nil
}

// GetPublicMultisigMembers 公开多签成员名单 (AC-10-6)
func (s *AdminService) GetPublicMultisigMembers() (interface{}, error) {
	overview, err := s.GetMultisigOverview()
	if err != nil {
		return nil, err
	}
	return map[string]interface{}{
		"contractAddress": overview.Policy.ContractAddress,
		"signers":         overview.Policy.Signers,
		"threshold":       overview.Policy.Threshold,
		"snapshotBlock":   overview.SnapshotBlock,
	}, nil
}

func (s *AdminService) ListAdminActionAuditLogs(actionType string, actor string, limit int) ([]models.AdminActionAuditLog, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ListAdminActionAuditLogs(actionType, actor, limit)
	}
	return []models.AdminActionAuditLog{}, nil
}

func (s *AdminService) ListAdminRoles() ([]models.AdminRoleItem, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ListAdminRoles()
	}
	return []models.AdminRoleItem{}, nil
}

func (s *AdminService) ListAdminRoleBindings(address string) ([]models.AdminRoleBindingItem, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ListAdminRoleBindings(address)
	}
	return []models.AdminRoleBindingItem{}, nil
}

func (s *AdminService) UpsertAdminRoleBinding(req models.AdminRoleBindingRequest, operator string) (*models.AdminRoleBindingResponse, error) {
	address := strings.ToLower(strings.TrimSpace(req.AdminAddress))
	roleKey := strings.TrimSpace(req.RoleKey)
	if !common.IsHexAddress(address) {
		return nil, errors.New("adminAddress must be a valid EVM address")
	}
	if roleKey == "" {
		return nil, errors.New("roleKey is required")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	binding, err := repo.UpsertAdminRoleBinding(address, roleKey, operator)
	if err != nil {
		return nil, err
	}
	return &models.AdminRoleBindingResponse{Binding: *binding}, nil
}

func (s *AdminService) DeleteAdminRoleBinding(address string, roleKey string, operator string) (bool, error) {
	address = strings.ToLower(strings.TrimSpace(address))
	roleKey = strings.TrimSpace(roleKey)
	if !common.IsHexAddress(address) {
		return false, errors.New("adminAddress must be a valid EVM address")
	}
	if roleKey == "" {
		return false, errors.New("roleKey is required")
	}
	repo := s.repo()
	if !repo.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}
	return repo.DeleteAdminRoleBinding(address, roleKey, operator)
}

func (s *AdminService) HasPermission(address string, permission string) bool {
	address = strings.ToLower(strings.TrimSpace(address))
	if address == "" {
		return false
	}
	repo := s.repo()
	if repo.IsAvailable() {
		ok, err := repo.HasPermission(address, permission)
		return err == nil && ok
	}
	return false
}
