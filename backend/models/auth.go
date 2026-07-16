package models

const SessionCookieName = "__Host-seedx_session"

type NonceResponse struct {
	Address   string `json:"address"`
	Nonce     string `json:"nonce"`
	Message   string `json:"message"`
	IssuedAt  string `json:"issuedAt"`
	ExpiresAt string `json:"expiresAt"`
}

type LoginRequest struct {
	Address         string `json:"address"`
	Message         string `json:"message"`
	Signature       string `json:"signature"`
	ReferrerAddress string `json:"referrerAddress"`
	InviteCode      string `json:"inviteCode"`
}

type LoginResponse struct {
	Address   string `json:"address"`
	Token     string `json:"-"`
	ExpiresAt string `json:"expiresAt"`
}

type LogoutResponse struct {
	LoggedOut bool `json:"loggedOut"`
}

type SessionResponse struct {
	Authenticated bool   `json:"authenticated"`
	Address       string `json:"address"`
}
