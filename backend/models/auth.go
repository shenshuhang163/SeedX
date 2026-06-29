package models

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

type AdminPasswordLoginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type LoginResponse struct {
	Address   string `json:"address"`
	Token     string `json:"token"`
	ExpiresAt string `json:"expiresAt"`
}

type LogoutResponse struct {
	LoggedOut bool   `json:"loggedOut"`
	Token     string `json:"token"`
}

type SessionResponse struct {
	Authenticated bool   `json:"authenticated"`
	Address       string `json:"address"`
	Token         string `json:"token,omitempty"`
}
