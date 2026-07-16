package repositories

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/beego/beego/v2/server/web"
	_ "github.com/go-sql-driver/mysql"
)

type Store struct {
	db      *sql.DB
	runner  sqlRunner
	enabled bool
	dsn     string
}

type sqlRunner interface {
	Exec(query string, args ...interface{}) (sql.Result, error)
	Query(query string, args ...interface{}) (*sql.Rows, error)
	QueryRow(query string, args ...interface{}) *sql.Row
}

// SQLExecutor keeps repository calls on the active transaction when one is set.
type SQLExecutor struct {
	store *Store
}

type SQLTransaction struct {
	tx     *sql.Tx
	nested bool
}

func (e *SQLExecutor) Exec(query string, args ...interface{}) (sql.Result, error) {
	return e.store.sqlRunner().Exec(query, args...)
}

func (e *SQLExecutor) Query(query string, args ...interface{}) (*sql.Rows, error) {
	return e.store.sqlRunner().Query(query, args...)
}

func (e *SQLExecutor) QueryRow(query string, args ...interface{}) *sql.Row {
	return e.store.sqlRunner().QueryRow(query, args...)
}

func (e *SQLExecutor) Begin() (*SQLTransaction, error) {
	if tx, ok := e.store.runner.(*sql.Tx); ok {
		return &SQLTransaction{tx: tx, nested: true}, nil
	}
	tx, err := e.store.db.Begin()
	if err != nil {
		return nil, err
	}
	return &SQLTransaction{tx: tx}, nil
}

func (t *SQLTransaction) Exec(query string, args ...interface{}) (sql.Result, error) {
	return t.tx.Exec(query, args...)
}

func (t *SQLTransaction) Query(query string, args ...interface{}) (*sql.Rows, error) {
	return t.tx.Query(query, args...)
}

func (t *SQLTransaction) QueryRow(query string, args ...interface{}) *sql.Row {
	return t.tx.QueryRow(query, args...)
}

func (t *SQLTransaction) Commit() error {
	if t.nested {
		return nil
	}
	return t.tx.Commit()
}

func (t *SQLTransaction) Rollback() error {
	if t.nested {
		return nil
	}
	return t.tx.Rollback()
}

func InitStore() (*Store, error) {
	enabled, err := web.AppConfig.Bool("mysql_enabled")
	if err != nil {
		enabled = false
	}

	dsn := web.AppConfig.DefaultString("mysql_dsn", "")
	store := &Store{
		enabled: enabled,
		dsn:     dsn,
	}

	if !enabled || dsn == "" {
		return store, nil
	}

	db, err := sql.Open("mysql", dsn)
	if err != nil {
		return nil, fmt.Errorf("open mysql: %w", err)
	}

	db.SetConnMaxLifetime(5 * time.Minute)
	db.SetMaxIdleConns(5)
	db.SetMaxOpenConns(10)

	if err := db.Ping(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping mysql: %w", err)
	}

	store.db = db
	store.runner = db
	return store, nil
}

func (s *Store) Enabled() bool {
	return s != nil && s.enabled && s.db != nil
}

func (s *Store) Conn(ctx context.Context) (*sql.Conn, error) {
	if s == nil || s.db == nil {
		return nil, fmt.Errorf("mysql store unavailable")
	}
	return s.db.Conn(ctx)
}

func (s *Store) DB() *SQLExecutor {
	if s == nil {
		return nil
	}
	return &SQLExecutor{store: s}
}

func (s *Store) WithTx(tx *SQLTransaction) *Store {
	if s == nil || tx == nil {
		return s
	}
	clone := *s
	clone.runner = tx.tx
	return &clone
}

func (s *Store) sqlRunner() sqlRunner {
	if s.runner != nil {
		return s.runner
	}
	return s.db
}

func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}
	return s.db.Close()
}
