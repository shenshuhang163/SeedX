package repositories

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"strings"
	"time"
)

type AuthRepository struct {
	store *Store
}

func NewAuthRepository(store *Store) *AuthRepository {
	return &AuthRepository{store: store}
}

func (r *AuthRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *AuthRepository) SaveNonce(address string, nonce string, expiresAt time.Time) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	address = strings.ToLower(strings.TrimSpace(address))
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, address)
	_, err := r.store.DB().Exec(`
		INSERT INTO auth_nonces (address, nonce, expires_at)
		VALUES (?, ?, ?)
	`, address, nonce, expiresAt)
	return err
}

func (r *AuthRepository) ConsumeNonce(address string, nonce string) (bool, error) {
	if !r.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}
	result, err := r.store.DB().Exec(`
		UPDATE auth_nonces
		SET consumed_at = CURRENT_TIMESTAMP(3)
		WHERE address = ? AND nonce = ? AND consumed_at IS NULL AND expires_at > CURRENT_TIMESTAMP(3)
	`, strings.ToLower(strings.TrimSpace(address)), strings.TrimSpace(nonce))
	if err != nil {
		return false, err
	}
	affected, _ := result.RowsAffected()
	return affected == 1, nil
}

func (r *AuthRepository) SaveSession(address string, token string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	address = strings.ToLower(strings.TrimSpace(address))
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, address)
	_, err := r.store.DB().Exec(`
		INSERT INTO sessions (address, token_hash, expires_at)
		VALUES (?, ?, NULL)
	`, address, tokenHash(token))
	return err
}

func (r *AuthRepository) RevokeSession(token string) (bool, error) {
	if !r.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}
	result, err := r.store.DB().Exec(`
		UPDATE sessions
		SET revoked_at = CURRENT_TIMESTAMP(3)
		WHERE token_hash = ? AND revoked_at IS NULL
	`, tokenHash(token))
	if err != nil {
		return false, err
	}
	affected, _ := result.RowsAffected()
	return affected == 1, nil
}

func (r *AuthRepository) GetSession(token string) (string, time.Time, bool, error) {
	if !r.IsAvailable() {
		return "", time.Time{}, false, errors.New("mysql store unavailable")
	}
	var address string
	var expiresAt sql.NullTime
	var revokedAt sql.NullTime
	err := r.store.DB().QueryRow(`
		SELECT address, expires_at, revoked_at
		FROM sessions
		WHERE token_hash = ?
	`, tokenHash(token)).Scan(&address, &expiresAt, &revokedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return "", time.Time{}, false, nil
	}
	if err != nil {
		return "", time.Time{}, false, err
	}
	if revokedAt.Valid || (expiresAt.Valid && time.Now().After(expiresAt.Time)) {
		return "", expiresAt.Time, false, nil
	}
	return strings.ToLower(address), expiresAt.Time, true, nil
}

func tokenHash(token string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(token)))
	return hex.EncodeToString(sum[:])
}
