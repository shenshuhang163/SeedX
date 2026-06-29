package services

import (
	"testing"

	"seedx-launchpad/backend/models"
)

func TestAllBadges(t *testing.T) {
	badges := models.AllBadges()

	// 验证徽章数量
	if len(badges) < 15 {
		t.Errorf("期望至少15个徽章，实际 %d", len(badges))
	}

	// 验证每个徽章都有必要字段
	for _, badge := range badges {
		if badge.ID == "" {
			t.Error("徽章ID不能为空")
		}
		if badge.Name == "" {
			t.Errorf("徽章 %s 名称不能为空", badge.ID)
		}
		if badge.Description == "" {
			t.Errorf("徽章 %s 描述不能为空", badge.ID)
		}
		if badge.Icon == "" {
			t.Errorf("徽章 %s 图标不能为空", badge.ID)
		}
		if badge.Threshold <= 0 {
			t.Errorf("徽章 %s 阈值必须大于0", badge.ID)
		}
	}

	// 验证类别覆盖
	categories := map[string]bool{}
	for _, badge := range badges {
		categories[badge.Category] = true
	}
	requiredCategories := []string{"trade", "social", "hold", "governance", "milestone"}
	for _, cat := range requiredCategories {
		if !categories[cat] {
			t.Errorf("缺少类别: %s", cat)
		}
	}
}

func TestBadgeCategories(t *testing.T) {
	badges := models.AllBadges()

	tradeBadges := 0
	socialBadges := 0
	holdBadges := 0
	govBadges := 0
	milestoneBadges := 0

	for _, badge := range badges {
		switch badge.Category {
		case "trade":
			tradeBadges++
		case "social":
			socialBadges++
		case "hold":
			holdBadges++
		case "governance":
			govBadges++
		case "milestone":
			milestoneBadges++
		}
	}

	if tradeBadges < 3 {
		t.Errorf("交易类徽章至少3个，实际 %d", tradeBadges)
	}
	if socialBadges < 3 {
		t.Errorf("社交类徽章至少3个，实际 %d", socialBadges)
	}
	if holdBadges < 2 {
		t.Errorf("持仓类徽章至少2个，实际 %d", holdBadges)
	}
	if govBadges < 2 {
		t.Errorf("治理类徽章至少2个，实际 %d", govBadges)
	}
	if milestoneBadges < 1 {
		t.Errorf("里程碑类徽章至少1个，实际 %d", milestoneBadges)
	}
}
