package repositories

import (
	"database/sql"
	"errors"
	"strings"

	"seedx-launchpad/backend/models"
)

type BridgeRepository struct {
	store *Store
}

func NewBridgeRepository(store *Store) *BridgeRepository {
	return &BridgeRepository{store: store}
}

func (r *BridgeRepository) IsAvailable() bool {
	return r != nil && r.store != nil && r.store.Enabled()
}

func (r *BridgeRepository) Create(item models.BridgeOrder, statusEndpoint string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	_, err := r.store.DB().Exec(`
		INSERT INTO bridge_orders (
			order_id, relay_request_id, user_address, origin_chain_id, origin_currency, amount,
			destination_chain_id, destination_currency, recipient_address, status, status_endpoint, quote_json
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
	`, item.OrderID, nullableString(item.RelayRequestID), strings.ToLower(item.UserAddress), item.OriginChainID,
		strings.ToLower(item.OriginCurrency), item.Amount, item.DestinationChainID,
		strings.ToLower(item.DestinationCurrency), strings.ToLower(item.Recipient), item.Status,
		nullableString(statusEndpoint), defaultString(item.Quote, "{}"))
	return err
}

func (r *BridgeRepository) GetForUser(identifier, userAddress string) (*models.BridgeOrder, string, error) {
	if !r.IsAvailable() {
		return nil, "", errors.New("mysql store unavailable")
	}
	row := r.store.DB().QueryRow(`
		SELECT order_id, COALESCE(relay_request_id, ''), user_address, origin_chain_id, origin_currency,
		       amount, destination_chain_id, destination_currency, recipient_address, status,
		       COALESCE(source_tx_hash, ''), COALESCE(destination_tx_hash, ''),
		       CAST(quote_json AS CHAR), COALESCE(CAST(last_status_json AS CHAR), ''),
		       created_at, updated_at, last_status_at, COALESCE(status_endpoint, '')
		FROM bridge_orders
		WHERE (order_id = ? OR relay_request_id = ?) AND user_address = ?
		ORDER BY created_at DESC LIMIT 1
	`, strings.TrimSpace(identifier), strings.TrimSpace(identifier), strings.ToLower(strings.TrimSpace(userAddress)))
	item, statusEndpoint, err := scanBridgeOrder(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, "", nil
	}
	return item, statusEndpoint, err
}

func (r *BridgeRepository) UpdateStatus(orderID, status, relayStatusJSON string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	_, err := r.store.DB().Exec(`
		UPDATE bridge_orders
		SET status = ?, last_status_json = CAST(? AS JSON), last_status_at = CURRENT_TIMESTAMP(3)
		WHERE order_id = ?
	`, strings.TrimSpace(status), defaultString(relayStatusJSON, "{}"), strings.TrimSpace(orderID))
	return err
}

func (r *BridgeRepository) RecordTransactions(orderID, sourceTxHash, destinationTxHash string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	_, err := r.store.DB().Exec(`
		UPDATE bridge_orders
		SET source_tx_hash = COALESCE(NULLIF(source_tx_hash, ''), NULLIF(?, '')),
		    destination_tx_hash = COALESCE(NULLIF(destination_tx_hash, ''), NULLIF(?, ''))
		WHERE order_id = ?
	`, strings.ToLower(strings.TrimSpace(sourceTxHash)), strings.ToLower(strings.TrimSpace(destinationTxHash)), strings.TrimSpace(orderID))
	return err
}

// RecordRelayTransactions stores hashes returned by Relay's same-origin status
// endpoint. Relay status is authoritative and may correct a client-reported hash.
func (r *BridgeRepository) RecordRelayTransactions(orderID, sourceTxHash, destinationTxHash string) error {
	if !r.IsAvailable() {
		return errors.New("mysql store unavailable")
	}
	_, err := r.store.DB().Exec(`
		UPDATE bridge_orders
		SET source_tx_hash = COALESCE(NULLIF(?, ''), source_tx_hash),
		    destination_tx_hash = COALESCE(NULLIF(?, ''), destination_tx_hash)
		WHERE order_id = ?
	`, strings.ToLower(strings.TrimSpace(sourceTxHash)), strings.ToLower(strings.TrimSpace(destinationTxHash)), strings.TrimSpace(orderID))
	return err
}

func (r *BridgeRepository) List(query models.BridgeOrderQuery) (*models.PagedResponse[models.BridgeOrder], error) {
	if !r.IsAvailable() {
		return nil, errors.New("mysql store unavailable")
	}
	limit, offset := normalizedLimitOffset(query.Limit, query.Offset, 30, 200)
	where := []string{"1=1"}
	args := []any{}
	if address := strings.ToLower(strings.TrimSpace(query.UserAddress)); address != "" {
		where = append(where, "user_address = ?")
		args = append(args, address)
	}
	if status := strings.TrimSpace(query.Status); status != "" {
		where = append(where, "status = ?")
		args = append(args, status)
	}
	filter := strings.Join(where, " AND ")
	var total uint64
	if err := r.store.DB().QueryRow("SELECT COUNT(1) FROM bridge_orders WHERE "+filter, args...).Scan(&total); err != nil {
		return nil, err
	}
	pageArgs := append(append([]any{}, args...), limit, offset)
	rows, err := r.store.DB().Query(`
		SELECT order_id, COALESCE(relay_request_id, ''), user_address, origin_chain_id, origin_currency,
		       amount, destination_chain_id, destination_currency, recipient_address, status,
		       COALESCE(source_tx_hash, ''), COALESCE(destination_tx_hash, ''),
		       CAST(quote_json AS CHAR), COALESCE(CAST(last_status_json AS CHAR), ''),
		       created_at, updated_at, last_status_at, ''
		FROM bridge_orders WHERE `+filter+`
		ORDER BY created_at DESC LIMIT ? OFFSET ?
	`, pageArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []models.BridgeOrder{}
	for rows.Next() {
		item, err := scanBridgeOrderValues(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, *item)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return models.NewPagedResponse(items, total, limit, offset), nil
}

type bridgeOrderScanner interface {
	Scan(...any) error
}

func scanBridgeOrder(row bridgeOrderScanner) (*models.BridgeOrder, string, error) {
	item, statusEndpoint, err := scanBridgeOrderValuesWithEndpoint(row)
	return item, statusEndpoint, err
}

func scanBridgeOrderValues(row bridgeOrderScanner) (*models.BridgeOrder, error) {
	item, _, err := scanBridgeOrderValuesWithEndpoint(row)
	return item, err
}

func scanBridgeOrderValuesWithEndpoint(row bridgeOrderScanner) (*models.BridgeOrder, string, error) {
	item := &models.BridgeOrder{}
	var createdAt, updatedAt, lastStatusAt sql.NullTime
	var statusEndpoint string
	err := row.Scan(
		&item.OrderID, &item.RelayRequestID, &item.UserAddress, &item.OriginChainID, &item.OriginCurrency,
		&item.Amount, &item.DestinationChainID, &item.DestinationCurrency, &item.Recipient, &item.Status,
		&item.SourceTxHash, &item.DestinationTxHash, &item.Quote, &item.LastStatus,
		&createdAt, &updatedAt, &lastStatusAt, &statusEndpoint,
	)
	if err != nil {
		return nil, "", err
	}
	if createdAt.Valid {
		item.CreatedAt = createdAt.Time.Format(timeLayout)
	}
	if updatedAt.Valid {
		item.UpdatedAt = updatedAt.Time.Format(timeLayout)
	}
	if lastStatusAt.Valid {
		item.LastStatusAt = lastStatusAt.Time.Format(timeLayout)
	}
	return item, statusEndpoint, nil
}
