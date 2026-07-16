package repositories

import (
	"errors"
	"testing"

	"github.com/DATA-DOG/go-sqlmock"
)

func TestUpsertAdminRoleBindingRollsBackWhenSessionRevocationFails(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	repo := NewAdminRepository(&Store{db: db, runner: db, enabled: true})
	address := "0x2222222222222222222222222222222222222222"
	operator := "0x1111111111111111111111111111111111111111"

	mock.ExpectBegin()
	mock.ExpectQuery("SELECT role_name FROM admin_roles").
		WithArgs("operator").
		WillReturnRows(sqlmock.NewRows([]string{"role_name"}).AddRow("Operator"))
	mock.ExpectExec("INSERT INTO admin_role_bindings").
		WithArgs(address, "operator", operator).
		WillReturnResult(sqlmock.NewResult(1, 1))
	mock.ExpectExec("UPDATE sessions").
		WithArgs(address).
		WillReturnError(errors.New("session update failed"))
	mock.ExpectRollback()

	if _, err := repo.UpsertAdminRoleBinding(address, "operator", operator); err == nil {
		t.Fatal("expected session revocation failure to abort role grant")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}

func TestDeleteAdminRoleBindingRevokesActiveSessionsAtomically(t *testing.T) {
	db, mock, err := sqlmock.New()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })

	repo := NewAdminRepository(&Store{db: db, runner: db, enabled: true})
	address := "0x2222222222222222222222222222222222222222"
	operator := "0x1111111111111111111111111111111111111111"

	mock.ExpectBegin()
	mock.ExpectExec("DELETE FROM admin_role_bindings").
		WithArgs(address, "operator").
		WillReturnResult(sqlmock.NewResult(0, 1))
	mock.ExpectExec("UPDATE sessions").
		WithArgs(address).
		WillReturnResult(sqlmock.NewResult(0, 2))
	mock.ExpectCommit()
	mock.ExpectExec("INSERT INTO admin_action_audit_logs").
		WillReturnResult(sqlmock.NewResult(1, 1))

	deleted, err := repo.DeleteAdminRoleBinding(address, "operator", operator)
	if err != nil {
		t.Fatalf("DeleteAdminRoleBinding: %v", err)
	}
	if !deleted {
		t.Fatal("expected role binding to be deleted")
	}
	if err := mock.ExpectationsWereMet(); err != nil {
		t.Fatal(err)
	}
}
