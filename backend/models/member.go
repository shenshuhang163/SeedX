package models

type MemberProfile struct {
	Address       string `json:"address"`
	InviteCode    string `json:"inviteCode"`
	DisplayName   string `json:"displayName"`
	AvatarURL     string `json:"avatarUrl"`
	MemberLevel   string `json:"memberLevel"`
	Status        string `json:"status"`
	RiskFlagsJSON string `json:"riskFlagsJson"`
	LastActiveAt  string `json:"lastActiveAt"`
	CreatedAt     string `json:"createdAt"`
	UpdatedAt     string `json:"updatedAt"`
}

type MemberPreferences struct {
	Address                  string `json:"address"`
	Language                 string `json:"language"`
	NotificationChannelsJSON string `json:"notificationChannelsJson"`
	DisplaySettingsJSON      string `json:"displaySettingsJson"`
	UpdatedAt                string `json:"updatedAt"`
}

type UpdateMemberProfileRequest struct {
	DisplayName              string `json:"displayName"`
	AvatarURL                string `json:"avatarUrl"`
	Language                 string `json:"language"`
	NotificationChannelsJSON string `json:"notificationChannelsJson"`
	DisplaySettingsJSON      string `json:"displaySettingsJson"`
}

type MemberActivityLog struct {
	ID           uint64 `json:"id"`
	Address      string `json:"address"`
	ActivityType string `json:"activityType"`
	TargetType   string `json:"targetType"`
	TargetID     string `json:"targetId"`
	MetadataJSON string `json:"metadataJson"`
	CreatedAt    string `json:"createdAt"`
}

type MemberSummary struct {
	Profile          MemberProfile       `json:"profile"`
	Preferences      MemberPreferences   `json:"preferences"`
	PointBalance     string              `json:"pointBalance"`
	BadgeCount       int                 `json:"badgeCount"`
	ProjectCount     int                 `json:"projectCount"`
	TransactionCount int                 `json:"transactionCount"`
	UnreadSupport    int                 `json:"unreadSupport"`
	RecentActivity   []MemberActivityLog `json:"recentActivity"`
}

type AdminMemberListItem struct {
	Profile          MemberProfile `json:"profile"`
	PointBalance     string        `json:"pointBalance"`
	SupportOpenCount int           `json:"supportOpenCount"`
	LastSupportAt    string        `json:"lastSupportAt"`
}

type AdminMemberFullView struct {
	Summary      MemberSummary         `json:"summary"`
	Support      []SupportConversation `json:"supportConversations"`
	Activity     []MemberActivityLog   `json:"activity"`
	Transactions []UserTransactionItem `json:"transactions"`
}

type NotificationItem struct {
	ID               uint64 `json:"id"`
	RecipientAddress string `json:"recipientAddress"`
	NotificationType string `json:"notificationType"`
	Title            string `json:"title"`
	Body             string `json:"body"`
	PayloadJSON      string `json:"payloadJson"`
	Status           string `json:"status"`
	DeliveredAt      string `json:"deliveredAt"`
	CreatedAt        string `json:"createdAt"`
}

type MarkNotificationsReadRequest struct {
	IDs []uint64 `json:"ids"`
}
