package chainabi

import (
	"embed"
	"fmt"
	"strings"
	"sync"

	"github.com/ethereum/go-ethereum/accounts/abi"
)

//go:embed abi/*.json
var files embed.FS
var parsedABIs sync.Map

func Platform() (abi.ABI, error)          { return load("abi/platform.json") }
func Project() (abi.ABI, error)           { return load("abi/project.json") }
func Curve() (abi.ABI, error)             { return load("abi/curve.json") }
func Multisig() (abi.ABI, error)          { return load("abi/multisig.json") }
func Registry() (abi.ABI, error)          { return load("abi/registry.json") }
func GraduationAdapter() (abi.ABI, error) { return load("abi/graduation_adapter.json") }
func InfinityHook() (abi.ABI, error)      { return load("abi/infinity_hook.json") }

func load(path string) (abi.ABI, error) {
	if cached, ok := parsedABIs.Load(path); ok {
		return cached.(abi.ABI), nil
	}
	raw, err := files.ReadFile(path)
	if err != nil {
		return abi.ABI{}, fmt.Errorf("read embedded ABI %s: %w", path, err)
	}
	parsed, err := abi.JSON(strings.NewReader(string(raw)))
	if err != nil {
		return abi.ABI{}, fmt.Errorf("parse embedded ABI %s: %w", path, err)
	}
	actual, _ := parsedABIs.LoadOrStore(path, parsed)
	return actual.(abi.ABI), nil
}
