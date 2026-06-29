package services

import (
	"strings"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type BadgeService struct{}

func NewBadgeService() *BadgeService {
	return &BadgeService{}
}

func (s *BadgeService) userTransactionRepo() *repositories.UserTransactionRepository {
	return repositories.NewUserTransactionRepository(app.Store())
}

// GetUserBadges 获取用户徽章和进度
func (s *BadgeService) GetUserBadges(address string) (*models.UserBadgeResponse, error) {
	address = strings.ToLower(strings.TrimSpace(address))

	// 获取用户交易历史来计算徽章进度
	txRepo := s.userTransactionRepo()
	tradeCount := int64(0)
	referralCount := int64(0)
	totalPoints := int64(0)

	if txRepo.IsAvailable() {
		resp, err := txRepo.ListUserTransactions(address, models.UserTransactionQuery{Limit: 1000})
		if err == nil && resp != nil {
			tradeCount = int64(len(resp.Items))
		}
	}

	// 持仓相关指标
	nodeCount := int64(0)
	pledgeCount := int64(0)
	totalPledgedStable := int64(0)
	positionCount := int64(0)

	// 治理相关指标
	voteCount := int64(0)
	proposalCount := int64(0)

	// 里程碑相关
	graduationWitness := int64(0)

	db := app.Store()
	if db != nil && db.Enabled() {
		conn := db.DB()

		// 推荐积分
		_ = conn.QueryRow(`SELECT COALESCE(SUM(points), 0) FROM points_ledger WHERE address = ?`, address).Scan(&totalPoints)
		_ = conn.QueryRow(`SELECT COUNT(1) FROM users WHERE referrer_address = ?`, address).Scan(&referralCount)

		// 持仓数据: 节点数量
		_ = conn.QueryRow(`SELECT COALESCE(SUM(node_tokens), 0) FROM user_project_positions WHERE address = ?`, address).Scan(&nodeCount)

		// 持仓数据: 质押次数和总金额
		_ = conn.QueryRow(`SELECT COUNT(1), COALESCE(SUM(pledged_amount), 0) FROM user_project_positions WHERE address = ? AND pledged_amount > 0`, address).Scan(&pledgeCount, &totalPledgedStable)

		// 持仓数据: 有持仓的项目数
		_ = conn.QueryRow(`SELECT COUNT(1) FROM user_project_positions WHERE address = ? AND token_balance > 0`, address).Scan(&positionCount)

		// 治理数据: 投票次数
		_ = conn.QueryRow(`SELECT COUNT(1) FROM project_governance_votes WHERE voter_address = ?`, address).Scan(&voteCount)

		// 治理数据: 提案数量
		_ = conn.QueryRow(`SELECT COUNT(1) FROM project_governance_proposals WHERE proposer_address = ?`, address).Scan(&proposalCount)

		// 里程碑: 见证毕业 (检查用户在已毕业项目中是否有持仓)
		_ = conn.QueryRow(`
			SELECT COUNT(1) FROM user_project_positions upp
			INNER JOIN projects p ON upp.project_address = p.project_address
			WHERE upp.address = ? AND p.state = 'graduated' AND upp.token_balance > 0
		`, address).Scan(&graduationWitness)
	}

	// 计算每个徽章的进度
	allBadges := models.AllBadges()
	progressList := make([]models.BadgeProgress, 0, len(allBadges))
	earnedList := make([]models.UserBadge, 0)

	for _, badge := range allBadges {
		progress := int64(0)
		switch badge.Category {
		case "trade":
			progress = tradeCount
		case "social":
			if badge.ID == "social_butterfly" {
				progress = totalPoints
			} else {
				progress = referralCount
			}
		case "hold":
			switch badge.ID {
			case "diamond_hands":
				progress = positionCount // 持有Token的项目数
			case "node_holder":
				progress = nodeCount
			case "staker":
				progress = pledgeCount
			case "pledge_1000":
				progress = totalPledgedStable
			}
		case "governance":
			switch badge.ID {
			case "voter":
				progress = voteCount
			case "proposer":
				progress = proposalCount
			case "governance_5":
				progress = voteCount
			}
		case "milestone":
			switch badge.ID {
			case "graduation_witness":
				progress = graduationWitness
			default:
				progress = 0
			}
		}

		earned := progress >= badge.Threshold
		progressList = append(progressList, models.BadgeProgress{
			BadgeID:   badge.ID,
			Name:      badge.Name,
			Icon:      badge.Icon,
			Progress:  progress,
			Threshold: badge.Threshold,
			Earned:    earned,
		})

		if earned {
			earnedList = append(earnedList, models.UserBadge{
				BadgeID:     badge.ID,
				Name:        badge.Name,
				Description: badge.Description,
				Icon:        badge.Icon,
				Progress:    progress,
				Threshold:   badge.Threshold,
			})
		}
	}

	return &models.UserBadgeResponse{
		Address:     address,
		Badges:      progressList,
		Earned:      earnedList,
		TotalEarned: len(earnedList),
		TotalBadges: len(allBadges),
	}, nil
}
