package services

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/beego/beego/v2/server/web"
)

func TestMain(m *testing.M) {
	configPath := filepath.Join("..", "conf", "app.conf")
	if err := web.LoadAppConfig("ini", configPath); err != nil {
		panic(err)
	}
	os.Exit(m.Run())
}
