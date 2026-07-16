package controllers

import (
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"

	"seedx-launchpad/backend/middleware"
	"seedx-launchpad/backend/services"
)

const (
	websocketMaxMessageBytes = 16 * 1024
	websocketPongWait        = 60 * time.Second
	websocketWriteWait       = 10 * time.Second
	websocketPingPeriod      = 50 * time.Second
	websocketMessagesPerMin  = 120
	websocketMaxConnections  = 200
	websocketMaxPerIP        = 20
)

var websocketConnections = struct {
	sync.Mutex
	total int
	byIP  map[string]int
}{byIP: map[string]int{}}

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return websocketOriginAllowed(r)
	},
}

func websocketOriginAllowed(request *http.Request) bool {
	origin := strings.TrimSpace(request.Header.Get("Origin"))
	if origin == "" {
		return true
	}
	return requestOriginAllowed(request)
}

// WebSocketController WebSocket controller
type WebSocketController struct {
	BaseController
}

// HandleWebSocket handles WebSocket connections
// GET /api/ws
func (c *WebSocketController) HandleWebSocket() {
	c.EnableRender = false
	clientIP := middleware.RequestClientIP(c.Ctx.Request)
	if !acquireWebSocketConnection(clientIP) {
		c.JSONErrorStatus(http.StatusTooManyRequests, 429, "too many WebSocket connections")
		return
	}
	conn, err := upgrader.Upgrade(c.Ctx.ResponseWriter, c.Ctx.Request, nil)
	if err != nil {
		releaseWebSocketConnection(clientIP)
		log.Printf("WebSocket upgrade error: %v", err)
		return
	}

	client := &services.Client{
		Conn:                 conn,
		Send:                 make(chan []byte, 256),
		Projects:             make(map[string]bool),
		SupportConversations: make(map[uint64]bool),
	}
	token, _ := c.sessionCredential()
	if session := services.NewAuthService().Session(token); session.Authenticated {
		client.Address = strings.ToLower(session.Address)
		client.CanAccessSupport = func(conversationID uint64) bool {
			current := services.NewAuthService().Session(token)
			if !current.Authenticated || !strings.EqualFold(current.Address, client.Address) {
				return false
			}
			return services.NewAdminService().HasPermission(client.Address, "support.read") ||
				services.NewSupportService().CanAccessConversation(client.Address, conversationID, false)
		}
	}

	services.GlobalWebSocketHub.RegisterClient(client)

	go clientWritePump(client)
	go clientReadPump(client, clientIP)
}

func clientReadPump(client *services.Client, clientIP string) {
	defer func() {
		services.GlobalWebSocketHub.UnregisterClient(client)
		_ = client.Conn.Close()
		releaseWebSocketConnection(clientIP)
	}()
	client.Conn.SetReadLimit(websocketMaxMessageBytes)
	_ = client.Conn.SetReadDeadline(time.Now().Add(websocketPongWait))
	client.Conn.SetPongHandler(func(string) error {
		return client.Conn.SetReadDeadline(time.Now().Add(websocketPongWait))
	})
	windowStart := time.Now()
	messageCount := 0

	for {
		_, message, err := client.Conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
				log.Printf("WebSocket read error: %v", err)
			}
			break
		}
		if time.Since(windowStart) >= time.Minute {
			windowStart = time.Now()
			messageCount = 0
		}
		messageCount++
		if messageCount > websocketMessagesPerMin {
			break
		}

		var msg struct {
			Action         string `json:"action"`
			Project        string `json:"project"`
			ConversationID uint64 `json:"conversationId"`
		}
		if err := json.Unmarshal(message, &msg); err == nil {
			switch msg.Action {
			case "subscribe":
				if msg.Project != "" {
					client.SubscribeProject(msg.Project)
				}
			case "unsubscribe":
				if msg.Project != "" {
					client.UnsubscribeProject(msg.Project)
				}
			case "subscribe_support":
				if msg.ConversationID == 0 {
					continue
				}
				if client.CanAccessSupportConversation(msg.ConversationID) {
					client.SubscribeSupportConversation(msg.ConversationID)
				}
			case "unsubscribe_support":
				if msg.ConversationID != 0 {
					client.UnsubscribeSupportConversation(msg.ConversationID)
				}
			case "subscribe_support_string":
				if parsed, err := strconv.ParseUint(msg.Project, 10, 64); err == nil {
					if client.CanAccessSupportConversation(parsed) {
						client.SubscribeSupportConversation(parsed)
					}
				}
			}
		}
	}
}

func clientWritePump(client *services.Client) {
	ticker := time.NewTicker(websocketPingPeriod)
	defer func() {
		ticker.Stop()
		_ = client.Conn.Close()
	}()

	for {
		select {
		case message, ok := <-client.Send:
			_ = client.Conn.SetWriteDeadline(time.Now().Add(websocketWriteWait))
			if !ok {
				_ = client.Conn.WriteMessage(websocket.CloseMessage, nil)
				return
			}
			if err := client.Conn.WriteMessage(websocket.TextMessage, message); err != nil {
				return
			}
		case <-ticker.C:
			_ = client.Conn.SetWriteDeadline(time.Now().Add(websocketWriteWait))
			if err := client.Conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

func acquireWebSocketConnection(ip string) bool {
	websocketConnections.Lock()
	defer websocketConnections.Unlock()
	if websocketConnections.total >= websocketMaxConnections || websocketConnections.byIP[ip] >= websocketMaxPerIP {
		return false
	}
	websocketConnections.total++
	websocketConnections.byIP[ip]++
	return true
}

func releaseWebSocketConnection(ip string) {
	websocketConnections.Lock()
	defer websocketConnections.Unlock()
	if websocketConnections.total > 0 {
		websocketConnections.total--
	}
	if websocketConnections.byIP[ip] <= 1 {
		delete(websocketConnections.byIP, ip)
	} else {
		websocketConnections.byIP[ip]--
	}
}
