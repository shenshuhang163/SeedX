package services

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum/accounts"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/crypto"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/models"
	"seedx-launchpad/backend/repositories"
)

type AuthService struct{}

type memoryNonce struct {
	Address   string
	ExpiresAt time.Time
	Consumed  bool
}

type memorySession struct {
	Address string
	Revoked bool
}

var (
	authMemoryMu sync.Mutex
	memoryNonces = map[string]memoryNonce{}
	memoryTokens = map[string]memorySession{}
)

func NewAuthService() *AuthService {
	return &AuthService{}
}

func (s *AuthService) repo() *repositories.AuthRepository {
	return repositories.NewAuthRepository(app.Store())
}

func (s *AuthService) GenerateNonce(address string) (*models.NonceResponse, error) {
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}

	nonce, err := randomHex(16)
	if err != nil {
		return nil, err
	}
	address = strings.ToLower(address)
	issuedAt := time.Now().UTC()
	expiresAt := issuedAt.Add(10 * time.Minute)
	message := buildSIWEMessage(address, nonce, issuedAt, expiresAt)

	repo := s.repo()
	if repo.IsAvailable() {
		if err := repo.SaveNonce(address, nonce, expiresAt); err != nil {
			return nil, err
		}
	} else {
		authMemoryMu.Lock()
		memoryNonces[nonce] = memoryNonce{Address: address, ExpiresAt: expiresAt}
		authMemoryMu.Unlock()
	}

	return &models.NonceResponse{
		Address:   address,
		Nonce:     nonce,
		Message:   message,
		IssuedAt:  issuedAt.Format(time.RFC3339),
		ExpiresAt: expiresAt.Format(time.RFC3339),
	}, nil
}

func (s *AuthService) Login(req models.LoginRequest) (*models.LoginResponse, error) {
	address := strings.ToLower(strings.TrimSpace(req.Address))
	if !isLikelyAddress(address) {
		return nil, errors.New("invalid wallet address")
	}
	message := strings.TrimSpace(req.Message)
	signature := strings.TrimSpace(req.Signature)
	if message == "" {
		return nil, errors.New("message is required")
	}
	if signature == "" {
		return nil, errors.New("signature is required")
	}

	parsed, err := parseSIWEMessage(message)
	if err != nil {
		return nil, err
	}
	if strings.ToLower(parsed.Address) != address {
		return nil, errors.New("siwe address does not match request address")
	}
	if parsed.Nonce == "" {
		return nil, errors.New("siwe nonce is required")
	}
	if parsed.Version != "1" {
		return nil, errors.New("siwe version must be 1")
	}
	if parsed.ChainID != chainID() {
		return nil, fmt.Errorf("siwe chain id mismatch: got %d, expected %d", parsed.ChainID, chainID())
	}
	if parsed.IssuedAt.IsZero() || parsed.ExpirationTime.IsZero() {
		return nil, errors.New("siwe issuedAt and expirationTime are required")
	}
	if parsed.IssuedAt.After(time.Now().UTC().Add(2 * time.Minute)) {
		return nil, errors.New("siwe issuedAt is in the future")
	}
	if !parsed.ExpirationTime.After(parsed.IssuedAt) {
		return nil, errors.New("siwe expirationTime must be after issuedAt")
	}
	if time.Now().UTC().After(parsed.ExpirationTime) {
		return nil, errors.New("siwe message expired")
	}
	recovered, err := recoverPersonalSignAddress(message, signature)
	if err != nil {
		return nil, err
	}
	if strings.ToLower(recovered) != address {
		return nil, errors.New("signature address mismatch")
	}

	// 校验 SIWE Domain 和 URI，防止钓鱼站使用合法格式的消息绕过认证
	expectedDomain := web.AppConfig.DefaultString("auth_domain", "")
	expectedURI := web.AppConfig.DefaultString("auth_uri", "")
	if expectedDomain != "" && parsed.Domain != expectedDomain {
		return nil, fmt.Errorf("siwe domain mismatch: got %q, expected %q", parsed.Domain, expectedDomain)
	}
	if expectedURI != "" && parsed.URI != expectedURI {
		return nil, fmt.Errorf("siwe uri mismatch: got %q, expected %q", parsed.URI, expectedURI)
	}

	if ok, err := s.consumeNonce(address, parsed.Nonce); err != nil {
		return nil, err
	} else if !ok {
		return nil, errors.New("nonce is invalid, expired or already used")
	}

	token, err := randomHex(32)
	if err != nil {
		return nil, err
	}
	repo := s.repo()
	if repo.IsAvailable() {
		invitationRepo := repositories.NewInvitationRepository(app.Store())
		if _, err := invitationRepo.EnsureUserInviteCode(address); err != nil {
			return nil, err
		}
		if strings.TrimSpace(req.ReferrerAddress) != "" || strings.TrimSpace(req.InviteCode) != "" {
			if _, err := invitationRepo.BindReferrer(address, req.ReferrerAddress, req.InviteCode, "login"); err != nil {
				return nil, err
			}
		}
		if err := repo.SaveSession(address, token); err != nil {
			return nil, err
		}
	} else {
		authMemoryMu.Lock()
		memoryTokens[token] = memorySession{Address: address}
		authMemoryMu.Unlock()
	}

	return &models.LoginResponse{
		Address:   address,
		Token:     token,
		ExpiresAt: "",
	}, nil
}

func (s *AuthService) Logout(token string) (*models.LogoutResponse, error) {
	token = bearerToken(token)
	if token == "" {
		return nil, errors.New("token is required")
	}

	repo := s.repo()
	if repo.IsAvailable() {
		if _, err := repo.RevokeSession(token); err != nil {
			return nil, err
		}
	} else {
		authMemoryMu.Lock()
		session := memoryTokens[token]
		session.Revoked = true
		memoryTokens[token] = session
		authMemoryMu.Unlock()
	}

	return &models.LogoutResponse{
		LoggedOut: true,
		Token:     token,
	}, nil
}

func (s *AuthService) Session(token string) *models.SessionResponse {
	token = bearerToken(token)
	if token == "" {
		return &models.SessionResponse{Authenticated: false}
	}

	repo := s.repo()
	if repo.IsAvailable() {
		address, _, ok, err := repo.GetSession(token)
		if err != nil || !ok {
			return &models.SessionResponse{Authenticated: false}
		}
		return &models.SessionResponse{Authenticated: true, Address: address, Token: token}
	}

	authMemoryMu.Lock()
	session, ok := memoryTokens[token]
	authMemoryMu.Unlock()
	if !ok || session.Revoked {
		return &models.SessionResponse{Authenticated: false}
	}
	return &models.SessionResponse{Authenticated: true, Address: session.Address, Token: token}
}

func (s *AuthService) consumeNonce(address string, nonce string) (bool, error) {
	repo := s.repo()
	if repo.IsAvailable() {
		return repo.ConsumeNonce(address, nonce)
	}

	authMemoryMu.Lock()
	defer authMemoryMu.Unlock()
	item, ok := memoryNonces[nonce]
	if !ok || item.Consumed || item.Address != address || time.Now().UTC().After(item.ExpiresAt) {
		return false, nil
	}
	item.Consumed = true
	memoryNonces[nonce] = item
	return true, nil
}

type siweFields struct {
	Address        string
	Nonce          string
	Domain         string
	URI            string
	Version        string
	ChainID        int64
	IssuedAt       time.Time
	ExpirationTime time.Time
}

func buildSIWEMessage(address string, nonce string, issuedAt time.Time, expiresAt time.Time) string {
	domain := web.AppConfig.DefaultString("auth_domain", "localhost:5173")
	uri := web.AppConfig.DefaultString("auth_uri", "http://localhost:5173")
	statement := web.AppConfig.DefaultString("auth_statement", "Sign in to SeedX.")
	return fmt.Sprintf(
		"%s wants you to sign in with your Ethereum account:\n%s\n\n%s\n\nURI: %s\nVersion: 1\nChain ID: %d\nNonce: %s\nIssued At: %s\nExpiration Time: %s",
		domain,
		common.HexToAddress(address).Hex(),
		statement,
		uri,
		chainID(),
		nonce,
		issuedAt.Format(time.RFC3339),
		expiresAt.Format(time.RFC3339),
	)
}

func parseSIWEMessage(message string) (siweFields, error) {
	var fields siweFields
	lines := strings.Split(message, "\n")
	addressPattern := regexp.MustCompile(`^0x[0-9a-fA-F]{40}$`)
	for i, line := range lines {
		line = strings.TrimSpace(line)
		// SIWE 规范：第一行格式为 "<domain> wants you to sign..."
		if i == 0 && fields.Domain == "" {
			if idx := strings.Index(line, " wants you to sign"); idx > 0 {
				fields.Domain = strings.TrimSpace(line[:idx])
			}
			continue
		}
		if fields.Address == "" && addressPattern.MatchString(line) {
			fields.Address = strings.ToLower(line)
			continue
		}
		if strings.HasPrefix(line, "URI:") {
			fields.URI = strings.TrimSpace(strings.TrimPrefix(line, "URI:"))
		}
		if strings.HasPrefix(line, "Version:") {
			fields.Version = strings.TrimSpace(strings.TrimPrefix(line, "Version:"))
		}
		if strings.HasPrefix(line, "Chain ID:") {
			chainIDText := strings.TrimSpace(strings.TrimPrefix(line, "Chain ID:"))
			chainIDValue, err := strconv.ParseInt(chainIDText, 10, 64)
			if err != nil || chainIDValue <= 0 {
				return fields, errors.New("invalid siwe chainId")
			}
			fields.ChainID = chainIDValue
		}
		if strings.HasPrefix(line, "Nonce:") {
			fields.Nonce = strings.TrimSpace(strings.TrimPrefix(line, "Nonce:"))
		}
		if strings.HasPrefix(line, "Issued At:") {
			issuedAt, err := time.Parse(time.RFC3339, strings.TrimSpace(strings.TrimPrefix(line, "Issued At:")))
			if err != nil {
				return fields, errors.New("invalid siwe issuedAt")
			}
			fields.IssuedAt = issuedAt
		}
		if strings.HasPrefix(line, "Expiration Time:") {
			expiration, err := time.Parse(time.RFC3339, strings.TrimSpace(strings.TrimPrefix(line, "Expiration Time:")))
			if err != nil {
				return fields, errors.New("invalid siwe expirationTime")
			}
			fields.ExpirationTime = expiration
		}
	}
	if fields.Address == "" {
		return fields, errors.New("siwe address is required")
	}
	if fields.Nonce == "" {
		return fields, errors.New("siwe nonce is required")
	}
	return fields, nil
}

func recoverPersonalSignAddress(message string, signatureHex string) (string, error) {
	signatureHex = strings.TrimPrefix(strings.TrimSpace(signatureHex), "0x")
	signature, err := hex.DecodeString(signatureHex)
	if err != nil {
		return "", errors.New("invalid signature hex")
	}
	if len(signature) != 65 {
		return "", errors.New("invalid signature length")
	}
	if signature[64] >= 27 {
		signature[64] -= 27
	}
	pubKey, err := crypto.SigToPub(accounts.TextHash([]byte(message)), signature)
	if err != nil {
		return "", err
	}
	return crypto.PubkeyToAddress(*pubKey).Hex(), nil
}

func randomHex(size int) (string, error) {
	buf := make([]byte, size)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func bearerToken(token string) string {
	token = strings.TrimSpace(token)
	if strings.HasPrefix(strings.ToLower(token), "bearer ") {
		return strings.TrimSpace(token[7:])
	}
	return token
}

func isLikelyAddress(address string) bool {
	address = strings.TrimSpace(address)
	return common.IsHexAddress(address)
}

func (s *AuthService) AdminPasswordLogin(username string, password string) (*models.LoginResponse, error) {
	username = strings.TrimSpace(username)
	password = strings.TrimSpace(password)

	enabled, _ := web.AppConfig.Bool("admin_password_login_enabled")
	if !enabled {
		return nil, errors.New("admin password login is disabled")
	}
	expectedUser := strings.TrimSpace(web.AppConfig.DefaultString("admin_password_login_user", ""))
	expectedPass := strings.TrimSpace(web.AppConfig.DefaultString("admin_password_login_password", ""))
	if expectedUser == "" {
		expectedUser = strings.TrimSpace(web.AppConfig.DefaultString("admin_username", ""))
	}
	if expectedPass == "" {
		expectedPass = strings.TrimSpace(web.AppConfig.DefaultString("admin_password", ""))
	}
	if expectedUser == "" || expectedPass == "" || expectedPass == "admin123" {
		return nil, errors.New("admin password login is not safely configured")
	}

	if subtle.ConstantTimeCompare([]byte(username), []byte(expectedUser)) != 1 ||
		subtle.ConstantTimeCompare([]byte(password), []byte(expectedPass)) != 1 {
		return nil, errors.New("invalid username or password")
	}

	adminAddress := strings.ToLower(strings.TrimSpace(web.AppConfig.DefaultString("bootstrap_admin_address", "")))
	if !common.IsHexAddress(adminAddress) {
		return nil, errors.New("bootstrap_admin_address is required for password login")
	}

	token, err := randomHex(32)
	if err != nil {
		return nil, err
	}
	repo := s.repo()
	if repo.IsAvailable() {
		if err := repo.SaveSession(adminAddress, token); err != nil {
			return nil, err
		}
		if _, err := repositories.NewInvitationRepository(app.Store()).EnsureUserInviteCode(adminAddress); err != nil {
			return nil, err
		}
	} else {
		authMemoryMu.Lock()
		memoryTokens[token] = memorySession{Address: adminAddress}
		authMemoryMu.Unlock()
	}

	return &models.LoginResponse{
		Address:   adminAddress,
		Token:     token,
		ExpiresAt: "",
	}, nil
}
