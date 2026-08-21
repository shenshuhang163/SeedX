package services

import (
	"encoding/json"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/ethereum/go-ethereum/common"
	"github.com/gorilla/websocket"

	"seedx-launchpad/backend/models"
)

const (
	maxProjectSubscriptions = 64
	maxSupportSubscriptions = 32
)

// WebSocketMessage WebSocket message format
type WebSocketMessage struct {
	Type           string      `json:"type"`
	Project        string      `json:"project,omitempty"`
	ConversationID uint64      `json:"conversationId,omitempty"`
	Data           interface{} `json:"data"`
	Time           int64       `json:"time"`
	Sequence       int64       `json:"sequence,omitempty"`
}

// Client WebSocket client
type Client struct {
	Conn                 *websocket.Conn
	Send                 chan []byte
	Projects             map[string]bool
	SupportConversations map[uint64]bool
	Address              string
	CanAccessSupport     func(uint64) bool
	mu                   sync.RWMutex
}

// WebSocketHub WebSocket hub
type WebSocketHub struct {
	clients    map[*Client]bool
	broadcast  chan *WebSocketMessage
	register   chan *Client
	unregister chan *Client
	mu         sync.RWMutex
	sequence   atomic.Int64
}

// NewWebSocketHub creates a new WebSocket hub
func NewWebSocketHub() *WebSocketHub {
	return &WebSocketHub{
		clients:    make(map[*Client]bool),
		broadcast:  make(chan *WebSocketMessage, 256),
		register:   make(chan *Client),
		unregister: make(chan *Client),
	}
}

// Run runs the WebSocket hub
func (h *WebSocketHub) Run() {
	for {
		select {
		case client := <-h.register:
			h.mu.Lock()
			h.clients[client] = true
			h.mu.Unlock()

		case client := <-h.unregister:
			h.mu.Lock()
			if _, ok := h.clients[client]; ok {
				delete(h.clients, client)
				close(client.Send)
			}
			h.mu.Unlock()

		case message := <-h.broadcast:
			data, err := json.Marshal(message)
			if err != nil {
				continue
			}

			h.mu.Lock()
			for client := range h.clients {
				if message.Project != "" {
					client.mu.RLock()
					subscribed := client.Projects[message.Project]
					client.mu.RUnlock()
					if !subscribed {
						continue
					}
				}
				if message.ConversationID != 0 {
					client.mu.RLock()
					subscribed := client.SupportConversations[message.ConversationID]
					client.mu.RUnlock()
					if !subscribed || !client.CanAccessSupportConversation(message.ConversationID) {
						continue
					}
				}

				select {
				case client.Send <- data:
				default:
					close(client.Send)
					delete(h.clients, client)
				}
			}
			h.mu.Unlock()
		}
	}
}

// BroadcastPriceUpdate broadcasts price update
func (h *WebSocketHub) BroadcastPriceUpdate(projectAddress string, data interface{}) {
	h.broadcast <- &WebSocketMessage{
		Type:     "price_update",
		Project:  projectAddress,
		Data:     data,
		Time:     time.Now().UnixMilli(),
		Sequence: h.sequence.Add(1),
	}
}

// BroadcastTradeEvent broadcasts trade event
func (h *WebSocketHub) BroadcastTradeEvent(projectAddress string, data interface{}) {
	h.broadcast <- &WebSocketMessage{
		Type:     "trade_event",
		Project:  projectAddress,
		Data:     data,
		Time:     time.Now().UnixMilli(),
		Sequence: h.sequence.Add(1),
	}
}

// BroadcastGovernanceEvent broadcasts governance event
func (h *WebSocketHub) BroadcastGovernanceEvent(projectAddress string, data interface{}) {
	h.broadcast <- &WebSocketMessage{
		Type:     "governance_event",
		Project:  projectAddress,
		Data:     data,
		Time:     time.Now().UnixMilli(),
		Sequence: h.sequence.Add(1),
	}
}

// BroadcastMessage broadcasts system message
func (h *WebSocketHub) BroadcastMessage(data interface{}) {
	h.broadcast <- &WebSocketMessage{
		Type:     "message",
		Data:     data,
		Time:     time.Now().UnixMilli(),
		Sequence: h.sequence.Add(1),
	}
}

func (h *WebSocketHub) BroadcastSupportMessage(conversationID uint64, userAddress string, data interface{}) {
	h.broadcast <- &WebSocketMessage{
		Type:           "support_message",
		ConversationID: conversationID,
		Data: map[string]interface{}{
			"userAddress": userAddress,
			"message":     data,
		},
		Time:     time.Now().UnixMilli(),
		Sequence: h.sequence.Add(1),
	}
}

func (h *WebSocketHub) BroadcastSupportConversationUpdated(conversationID uint64, userAddress string, data interface{}) {
	h.broadcast <- &WebSocketMessage{
		Type:           "support_conversation_updated",
		ConversationID: conversationID,
		Data: map[string]interface{}{
			"userAddress":  userAddress,
			"conversation": data,
		},
		Time:     time.Now().UnixMilli(),
		Sequence: h.sequence.Add(1),
	}
}

func (h *WebSocketHub) BroadcastKlineUpdate(projectAddress, interval string, bar models.PriceCandle) {
	h.BroadcastKlineChartUpdate(projectAddress, interval, bar, nil, nil)
}

func (h *WebSocketHub) BroadcastKlineChartUpdate(projectAddress, interval string, bar models.PriceCandle, floorPoint *models.KlineFloorPoint, summary *models.KlineChartSummary) {
	data := map[string]interface{}{
		"interval":   interval,
		"priceBasis": "curve_spot",
		"bar":        bar,
	}
	if floorPoint != nil {
		data["floorPoint"] = floorPoint
	}
	if summary != nil {
		data["summary"] = summary
	}
	message := &WebSocketMessage{
		Type:     "kline.updated",
		Project:  strings.ToLower(strings.TrimSpace(projectAddress)),
		Data:     data,
		Time:     time.Now().UnixMilli(),
		Sequence: h.sequence.Add(1),
	}
	select {
	case h.broadcast <- message:
	default:
		// Kline pushes are hints; HTTP remains authoritative when clients lag.
	}
}

// RegisterClient registers a client
func (h *WebSocketHub) RegisterClient(client *Client) {
	h.register <- client
}

// UnregisterClient unregisters a client
func (h *WebSocketHub) UnregisterClient(client *Client) {
	h.unregister <- client
}

// SubscribeProject subscribes to a project
func (c *Client) SubscribeProject(projectAddress string) bool {
	projectAddress = strings.ToLower(strings.TrimSpace(projectAddress))
	if !common.IsHexAddress(projectAddress) || common.HexToAddress(projectAddress) == (common.Address{}) {
		return false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.Projects[projectAddress] && len(c.Projects) >= maxProjectSubscriptions {
		return false
	}
	c.Projects[projectAddress] = true
	return true
}

// UnsubscribeProject unsubscribes from a project
func (c *Client) UnsubscribeProject(projectAddress string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.Projects, projectAddress)
}

func (c *Client) SubscribeSupportConversation(conversationID uint64) bool {
	if conversationID == 0 {
		return false
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if !c.SupportConversations[conversationID] && len(c.SupportConversations) >= maxSupportSubscriptions {
		return false
	}
	c.SupportConversations[conversationID] = true
	return true
}

func (c *Client) UnsubscribeSupportConversation(conversationID uint64) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.SupportConversations, conversationID)
}

func (c *Client) CanAccessSupportConversation(conversationID uint64) bool {
	return conversationID != 0 && c.CanAccessSupport != nil && c.CanAccessSupport(conversationID)
}

// Global WebSocket hub instance
var GlobalWebSocketHub *WebSocketHub

func init() {
	GlobalWebSocketHub = NewWebSocketHub()
	go GlobalWebSocketHub.Run()
}
