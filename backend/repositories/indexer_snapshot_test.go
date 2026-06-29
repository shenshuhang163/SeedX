package repositories

import (
	"testing"

	"seedx-launchpad/backend/models"
)

func TestStateSnapshotChangedIgnoresBlockAndSyncMetadata(t *testing.T) {
	previous := models.OnChainProjectState{
		ProjectAddress: "0x1111111111111111111111111111111111111111",
		BlockNumber:    100,
		ProjectState:   "trading",
		CurrentPrice:   "1.0",
		FloorPrice:     "0.5",
		SupplyTotal:    "100",
		LastSyncedAt:   "2026-01-01T00:00:00Z",
	}
	current := previous
	current.BlockNumber = 101
	current.LastSyncedAt = "2026-01-01T00:00:30Z"
	if stateSnapshotChanged(previous, current) {
		t.Fatal("block and sync metadata alone must not create a history snapshot")
	}
	current.CurrentPrice = "1.1"
	if !stateSnapshotChanged(previous, current) {
		t.Fatal("price change must create a history snapshot")
	}
}

func TestPoolSnapshotChangedOnlyTracksPoolFields(t *testing.T) {
	previous := models.OnChainProjectState{GraduatedPoolID: "0x1111", LPFeeNodeBps: "4500"}
	current := previous
	current.CurrentPrice = "2.0"
	if poolSnapshotChanged(previous, current) {
		t.Fatal("price change must not create a pool history snapshot")
	}
	current.LPFeeNodeBps = "4000"
	if !poolSnapshotChanged(previous, current) {
		t.Fatal("pool fee change must create a pool history snapshot")
	}
}
