package controllers

import (
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/beego/beego/v2/server/web"
	"github.com/gorilla/websocket"

	"seedx-launchpad/backend/services"
)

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
	for _, allowed := range strings.Split(web.AppConfig.DefaultString("cors_allowed_origins", ""), ",") {
		allowed = strings.TrimSpace(allowed)
		if allowed == "*" || strings.EqualFold(allowed, origin) {
			return true
		}
	}
	return false
}

// WebSocketController WebSocket controller
type WebSocketController struct {
	BaseController
}

// HandleWebSocket handles WebSocket connections
// GET /api/ws
func (c *WebSocketController) HandleWebSocket() {
	c.EnableRender = false
	conn, err := upgrader.Upgrade(c.Ctx.ResponseWriter, c.Ctx.Request, nil)
	if err != nil {
		log.Printf("WebSocket upgrade error: %v", err)
		return
	}

	client := &services.Client{
		Conn:                 conn,
		Send:                 make(chan []byte, 256),
		Projects:             make(map[string]bool),
		SupportConversations: make(map[uint64]bool),
	}
	token := c.Ctx.Input.Header("Authorization")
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
	go clientReadPump(client)
}

func clientReadPump(client *services.Client) {
	defer func() {
		services.GlobalWebSocketHub.UnregisterClient(client)
		client.Conn.Close()
	}()

	for {
		_, message, err := client.Conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseAbnormalClosure) {
				log.Printf("WebSocket read error: %v", err)
			}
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
	defer client.Conn.Close()

	for message := range client.Send {
		if err := client.Conn.WriteMessage(websocket.TextMessage, message); err != nil {
			break
		}
	}
}
