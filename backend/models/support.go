package models

type SupportConversation struct {
	ID             uint64 `json:"id"`
	ConversationNo string `json:"conversationNo"`
	UserAddress    string `json:"userAddress"`
	Category       string `json:"category"`
	Priority       string `json:"priority"`
	Status         string `json:"status"`
	Subject        string `json:"subject"`
	AssignedAdmin  string `json:"assignedAdmin"`
	LastMessageAt  string `json:"lastMessageAt"`
	ClosedAt       string `json:"closedAt"`
	CreatedAt      string `json:"createdAt"`
	UpdatedAt      string `json:"updatedAt"`
	UnreadCount    int    `json:"unreadCount"`
}

type SupportMessage struct {
	ID              uint64 `json:"id"`
	ConversationID  uint64 `json:"conversationId"`
	SenderType      string `json:"senderType"`
	SenderAddress   string `json:"senderAddress"`
	Body            string `json:"body"`
	AttachmentsJSON string `json:"attachmentsJson"`
	CreatedAt       string `json:"createdAt"`
}

type SupportConversationDetail struct {
	Conversation SupportConversation `json:"conversation"`
	Messages     []SupportMessage    `json:"messages"`
}

type CreateSupportConversationRequest struct {
	Category        string `json:"category"`
	Priority        string `json:"priority"`
	Subject         string `json:"subject"`
	Body            string `json:"body"`
	AttachmentsJSON string `json:"attachmentsJson"`
}

type SendSupportMessageRequest struct {
	Body            string `json:"body"`
	AttachmentsJSON string `json:"attachmentsJson"`
}

type AssignSupportConversationRequest struct {
	AssignedAdmin string `json:"assignedAdmin"`
}

type UpdateSupportStatusRequest struct {
	Status string `json:"status"`
	Reason string `json:"reason"`
}

type SupportConversationQuery struct {
	UserAddress   string
	Status        string
	Category      string
	Priority      string
	AssignedAdmin string
	Keyword       string
	Limit         int
	Offset        int
}

type SupportCannedReply struct {
	ID        uint64 `json:"id"`
	Title     string `json:"title"`
	Body      string `json:"body"`
	Category  string `json:"category"`
	IsActive  bool   `json:"isActive"`
	CreatedBy string `json:"createdBy"`
	UpdatedBy string `json:"updatedBy"`
	CreatedAt string `json:"createdAt"`
	UpdatedAt string `json:"updatedAt"`
}

type UpsertSupportCannedReplyRequest struct {
	ID       uint64 `json:"id"`
	Title    string `json:"title"`
	Body     string `json:"body"`
	Category string `json:"category"`
	IsActive *bool  `json:"isActive"`
}

type SupportMetrics struct {
	OpenCount            int     `json:"openCount"`
	PendingCount         int     `json:"pendingCount"`
	ResolvedCount        int     `json:"resolvedCount"`
	ClosedCount          int     `json:"closedCount"`
	UnassignedCount      int     `json:"unassignedCount"`
	AvgFirstReplyMinutes float64 `json:"avgFirstReplyMinutes"`
}

type SupportAuditLog struct {
	ID             uint64 `json:"id"`
	ConversationID uint64 `json:"conversationId"`
	ActorAddress   string `json:"actorAddress"`
	ActionType     string `json:"actionType"`
	BeforeJSON     string `json:"beforeJson"`
	AfterJSON      string `json:"afterJson"`
	CreatedAt      string `json:"createdAt"`
}
