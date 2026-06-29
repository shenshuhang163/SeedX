package repositories

import (
	"database/sql"
	"fmt"
	"time"

	"github.com/beego/beego/v2/server/web"
	_ "github.com/go-sql-driver/mysql"
)

type Store struct {
	db      *sql.DB
	enabled bool
	dsn     string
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
	return store, nil
}

func (s *Store) Enabled() bool {
	return s != nil && s.enabled && s.db != nil
}

func (s *Store) DB() *sql.DB {
	if s == nil {
		return nil
	}
	return s.db
}

func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}
	return s.db.Close()
}
