package repositories

import (
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/go-sql-driver/mysql"

	"seedx-launchpad/backend/models"
)

const (
	InviteCodeLength      = 9
	inviteCodeAlphabet    = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	inviteCodeMaxAttempts = 8
	referralMaxDepth      = 64
)

type InvitationRepository struct {
	store *Store
}

type ReferralBinding struct {
	Address            string
	InviteCode         string
	ReferrerAddress    string
	ReferrerInviteCode string
	TeamLeaderAddress  string
	Bound              bool
	Status             string
}

func NewInvitationRepository(store *Store) *InvitationRepository {
	return &InvitationRepository{store: store}
}

func (r *InvitationRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func GenerateInviteCode() (string, error) {
	buf := make([]byte, InviteCodeLength)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	var builder strings.Builder
	builder.Grow(InviteCodeLength)
	for _, b := range buf {
		builder.WriteByte(inviteCodeAlphabet[int(b)%len(inviteCodeAlphabet)])
	}
	return builder.String(), nil
}

func NormalizeInviteCode(code string) string {
	return strings.ToUpper(strings.TrimSpace(code))
}

func ValidInviteCode(code string) bool {
	code = NormalizeInviteCode(code)
	if len(code) != InviteCodeLength {
		return false
	}
	for _, ch := range code {
		if !strings.ContainsRune(inviteCodeAlphabet, ch) {
			return false
		}
	}
	return true
}

func (r *InvitationRepository) EnsureUserInviteCode(address string) (string, error) {
	if !r.IsAvailable() {
		return "", errors.New("mysql store unavailable")
	}
	address = normalizeAddress(address)
	if address == "" {
		return "", errors.New("address is required")
	}
	_, _ = r.store.DB().Exec(`INSERT IGNORE INTO users (address) VALUES (?)`, address)
	code, err := r.currentInviteCode(address)
	if err != nil {
		return "", err
	}
	if code != "" {
		return code, nil
	}

	for i := 0; i < inviteCodeMaxAttempts; i++ {
		nextCode, err := GenerateInviteCode()
		if err != nil {
			return "", err
		}
		result, err := r.store.DB().Exec(`
			UPDATE users
			SET invite_code = ?, invite_code_generated_at = CURRENT_TIMESTAMP(3)
			WHERE address = ? AND (invite_code IS NULL OR invite_code = '')
		`, nextCode, address)
		if err != nil {
			if isDuplicateKey(err) {
				continue
			}
			return "", err
		}
		affected, _ := result.RowsAffected()
		if affected == 1 {
			return nextCode, nil
		}
		code, err := r.currentInviteCode(address)
		if err != nil {
			return "", err
		}
		if code != "" {
			return code, nil
		}
	}
	return "", errors.New("generate invite code failed after retries")
}

func (r *InvitationRepository) ResolveInviteCode(code string) (string, string, error) {
	if !r.IsAvailable() {
		return "", "", errors.New("mysql store unavailable")
	}
	code = NormalizeInviteCode(code)
	if !ValidInviteCode(code) {
		return "", code, errors.New("invalid invite code")
	}
	var address string
	err := r.store.DB().QueryRow(`
		SELECT address
		FROM users
		WHERE invite_code = ?
	`, code).Scan(&address)
	if errors.Is(err, sql.ErrNoRows) {
		return "", code, errors.New("invite code not found")
	}
	if err != nil {
		return "", code, err
	}
	return normalizeAddress(address), code, nil
}

func (r *InvitationRepository) IsReferralDecided(address string) (bool, error) {
	if !r.IsAvailable() {
		return false, errors.New("mysql store unavailable")
	}
	var decidedAt sql.NullTime
	err := r.store.DB().QueryRow(`SELECT referral_decided_at FROM users WHERE address = ?`, normalizeAddress(address)).Scan(&decidedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return decidedAt.Valid, err
}

func (r *InvitationRepository) FinalizeReferralDecision(address, referrerAddress, inviteCode string) error {
	address = normalizeAddress(address)
	if _, err := r.EnsureUserInviteCode(address); err != nil {
		return err
	}
	decided, err := r.IsReferralDecided(address)
	if err != nil || decided {
		return err
	}
	if normalizeAddress(referrerAddress) != "" || NormalizeInviteCode(inviteCode) != "" {
		if _, err := r.BindReferrer(address, referrerAddress, inviteCode, "first_login"); err != nil {
			return err
		}
	}
	_, err = r.store.DB().Exec(`
		UPDATE users SET referral_decided_at = CURRENT_TIMESTAMP(3)
		WHERE address = ? AND referral_decided_at IS NULL
	`, address)
	return err
}

func (r *InvitationRepository) BindReferrer(address, referrerAddress, inviteCode, source string) (ReferralBinding, error) {
	result := ReferralBinding{Address: normalizeAddress(address), Status: "failed"}
	if !r.IsAvailable() {
		return result, errors.New("mysql store unavailable")
	}
	address = normalizeAddress(address)
	referrerAddress = normalizeAddress(referrerAddress)
	inviteCode = NormalizeInviteCode(inviteCode)
	source = strings.TrimSpace(source)
	if source == "" {
		source = "api"
	}
	if address == "" {
		return result, errors.New("address is required")
	}
	if referrerAddress == "" && inviteCode == "" {
		_ = r.insertReferralAudit(address, "", "", inviteCode, source, "failed", "referrerAddress or inviteCode is required")
		return result, errors.New("referrerAddress or inviteCode is required")
	}

	ownCode, err := r.EnsureUserInviteCode(address)
	if err != nil {
		return result, err
	}
	result.InviteCode = ownCode

	if inviteCode != "" {
		resolvedAddress, normalizedCode, err := r.ResolveInviteCode(inviteCode)
		if err != nil {
			_ = r.insertReferralAudit(address, "", referrerAddress, inviteCode, source, "failed", err.Error())
			return result, err
		}
		inviteCode = normalizedCode
		if referrerAddress != "" && referrerAddress != resolvedAddress {
			err := errors.New("referrerAddress does not match inviteCode owner")
			_ = r.insertReferralAudit(address, "", referrerAddress, inviteCode, source, "failed", err.Error())
			return result, err
		}
		referrerAddress = resolvedAddress
	}
	if referrerAddress == "" {
		return result, errors.New("referrer address is required")
	}
	referrerCode, err := r.EnsureUserInviteCode(referrerAddress)
	if err != nil {
		return result, err
	}
	result.ReferrerAddress = referrerAddress
	result.ReferrerInviteCode = referrerCode
	if address == referrerAddress {
		err := errors.New("cannot bind self as referrer")
		_ = r.insertReferralAudit(address, "", referrerAddress, referrerCode, source, "failed", err.Error())
		return result, err
	}

	tx, err := r.store.DB().Begin()
	if err != nil {
		return result, err
	}
	committed := false
	defer func() {
		if !committed {
			_ = tx.Rollback()
		}
	}()
	if err := lockPointProjectionTx(tx); err != nil {
		return result, err
	}

	var currentReferrer sql.NullString
	var currentInvite sql.NullString
	if err := tx.QueryRow(`
		SELECT referrer_address, invite_code
		FROM users
		WHERE address = ?
		FOR UPDATE
	`, address).Scan(&currentReferrer, &currentInvite); err != nil {
		return result, err
	}
	result.InviteCode = nullString(currentInvite)
	if result.InviteCode == "" {
		result.InviteCode = ownCode
	}

	oldReferrer := normalizeAddress(currentReferrer.String)
	if oldReferrer != "" {
		if oldReferrer == referrerAddress {
			result.Bound = true
			result.Status = "already_bound"
			result.TeamLeaderAddress, _ = referralRootAt(tx, address, time.Now().UTC())
			if err := insertReferralAuditTx(tx, address, oldReferrer, referrerAddress, referrerCode, source, result.Status, ""); err != nil {
				return result, err
			}
			if err := tx.Commit(); err != nil {
				return result, err
			}
			committed = true
			return result, nil
		}
		err := errors.New("referrer already bound")
		_ = tx.Rollback()
		committed = true
		_ = r.insertReferralAudit(address, oldReferrer, referrerAddress, referrerCode, source, "failed", err.Error())
		return result, err
	}

	if err := r.assertNoReferralCycleTx(tx, address, referrerAddress); err != nil {
		_ = tx.Rollback()
		committed = true
		_ = r.insertReferralAudit(address, oldReferrer, referrerAddress, referrerCode, source, "failed", err.Error())
		return result, err
	}

	update, err := tx.Exec(`
		UPDATE users
		SET referrer_address = ?,
		    referrer_bound_at = CURRENT_TIMESTAMP(3),
		    referrer_bind_source = ?
		WHERE address = ? AND (referrer_address IS NULL OR referrer_address = '')
	`, referrerAddress, source, address)
	if err != nil {
		return result, err
	}
	affected, _ := update.RowsAffected()
	if affected != 1 {
		return result, errors.New("bind referrer failed")
	}
	result.Bound = true
	result.Status = "bound"
	var boundAt time.Time
	if err := tx.QueryRow(`SELECT referrer_bound_at FROM users WHERE address = ?`, address).Scan(&boundAt); err != nil {
		return result, err
	}
	boundAt = boundAt.UTC()
	if err := rebuildReferralProjectionTx(tx, boundAt); err != nil {
		return result, err
	}
	if err := refreshCurrentTeamProfilesTx(tx, boundAt); err != nil {
		return result, err
	}
	result.TeamLeaderAddress, err = referralRootAt(tx, address, boundAt)
	if err != nil {
		return result, err
	}
	if err := insertReferralAuditTx(tx, address, oldReferrer, referrerAddress, referrerCode, source, result.Status, ""); err != nil {
		return result, err
	}
	if err := tx.Commit(); err != nil {
		return result, err
	}
	committed = true
	return result, nil
}

func (r *InvitationRepository) currentInviteCode(address string) (string, error) {
	var code sql.NullString
	err := r.store.DB().QueryRow(`SELECT invite_code FROM users WHERE address = ?`, address).Scan(&code)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return nullString(code), nil
}

func (r *InvitationRepository) assertNoReferralCycleTx(tx sqlRunner, address, referrerAddress string) error {
	ancestor := referrerAddress
	for depth := 0; depth < referralMaxDepth; depth++ {
		if ancestor == "" {
			return nil
		}
		if ancestor == address {
			return errors.New("referral cycle detected")
		}
		var parent sql.NullString
		err := tx.QueryRow(`SELECT referrer_address FROM users WHERE address = ?`, ancestor).Scan(&parent)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		ancestor = normalizeAddress(parent.String)
	}
	if ancestor != "" {
		return fmt.Errorf("referral chain exceeds %d levels", referralMaxDepth)
	}
	return nil
}

func (r *InvitationRepository) insertReferralAudit(address, oldReferrer, newReferrer, inviteCode, source, status, errorMessage string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO referral_bind_audit_logs
			(address, old_referrer_address, new_referrer_address, invite_code, source, status, error_message)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, address, nullableAuditString(oldReferrer), nullableAuditString(newReferrer), nullableAuditString(inviteCode), source, status, nullableAuditString(errorMessage))
	return err
}

func insertReferralAuditTx(tx sqlRunner, address, oldReferrer, newReferrer, inviteCode, source, status, errorMessage string) error {
	_, err := tx.Exec(`
		INSERT INTO referral_bind_audit_logs
			(address, old_referrer_address, new_referrer_address, invite_code, source, status, error_message)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, address, nullableAuditString(oldReferrer), nullableAuditString(newReferrer), nullableAuditString(inviteCode), source, status, nullableAuditString(errorMessage))
	return err
}

func nullableAuditString(value string) interface{} {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil
	}
	return value
}

func isDuplicateKey(err error) bool {
	var mysqlErr *mysql.MySQLError
	return errors.As(err, &mysqlErr) && mysqlErr.Number == 1062
}

func ReferralBindingResponse(binding ReferralBinding) *models.BindReferrerResponse {
	return &models.BindReferrerResponse{
		Address:            binding.Address,
		InviteCode:         binding.InviteCode,
		ReferrerAddress:    binding.ReferrerAddress,
		ReferrerInviteCode: binding.ReferrerInviteCode,
		TeamLeaderAddress:  binding.TeamLeaderAddress,
		Bound:              binding.Bound,
		Status:             binding.Status,
	}
}
