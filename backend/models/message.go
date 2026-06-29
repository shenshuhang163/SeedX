package models

type MessageItem struct {
	ID             uint64 `json:"id"`
	MessageType    string `json:"messageType"`
	ProjectAddress string `json:"projectAddress"`
	TokenSymbol    string `json:"tokenSymbol"`
	Title          string `json:"title"`
	Body           string `json:"body"`
	TxHash         string `json:"txHash"`
	PublishedBy    string `json:"publishedBy"`
	PublishedAt    string `json:"publishedAt"`
}

type PublishProjectAnnouncementRequest struct {
	Title string `json:"title"`
	Body  string `json:"body"`
}

type PublishProjectAnnouncementResponse struct {
	Published bool        `json:"published"`
	Message   MessageItem `json:"message"`
}
