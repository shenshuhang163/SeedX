package main

import (
	"errors"
	"flag"
	"log"
	"os"
	"strings"

	"github.com/beego/beego/v2/server/web"
	"github.com/ethereum/go-ethereum/common"

	app "seedx-launchpad/backend/internal/app"
	"seedx-launchpad/backend/repositories"
)

const bootstrapRole = "super_admin"

func main() {
	logger := log.New(os.Stdout, "[bootstrap-admin] ", log.LstdFlags)
	addressFlag := flag.String("address", "", "admin address; defaults to BOOTSTRAP_ADMIN_ADDRESS or bootstrap_admin_address")
	grantedByFlag := flag.String("granted-by", "", "grant actor address; defaults to the bootstrap admin address")
	flag.Parse()

	address, err := resolveBootstrapAdminAddress(*addressFlag)
	if err != nil {
		logger.Fatalf("resolve bootstrap address failed: %v", err)
	}
	grantedBy := strings.ToLower(strings.TrimSpace(*grantedByFlag))
	if grantedBy == "" {
		grantedBy = address
	}
	if !common.IsHexAddress(grantedBy) {
		logger.Fatalf("granted-by must be a valid EVM address")
	}

	store, err := repositories.InitStore()
	if err != nil {
		logger.Fatalf("mysql init failed: %v", err)
	}
	if store == nil || !store.Enabled() {
		logger.Fatalf("mysql store unavailable; set mysql_enabled=true and mysql_dsn before bootstrapping admin")
	}
	defer store.Close()
	app.SetStore(store)

	binding, err := repositories.NewAdminRepository(store).UpsertAdminRoleBinding(address, bootstrapRole, grantedBy)
	if err != nil {
		logger.Fatalf("bootstrap admin failed: %v", err)
	}
	logger.Printf("bootstrap admin ready: address=%s role=%s grantedBy=%s", binding.AdminAddress, binding.RoleKey, binding.GrantedBy)
}

func resolveBootstrapAdminAddress(explicit string) (string, error) {
	address := strings.ToLower(strings.TrimSpace(explicit))
	if address == "" {
		address = strings.ToLower(strings.TrimSpace(os.Getenv("BOOTSTRAP_ADMIN_ADDRESS")))
	}
	if address == "" {
		address = strings.ToLower(strings.TrimSpace(web.AppConfig.DefaultString("bootstrap_admin_address", "")))
	}
	if address == "" {
		return "", errors.New("BOOTSTRAP_ADMIN_ADDRESS or bootstrap_admin_address is required")
	}
	if !common.IsHexAddress(address) {
		return "", errors.New("bootstrap admin address must be a valid EVM address")
	}
	return address, nil
}
