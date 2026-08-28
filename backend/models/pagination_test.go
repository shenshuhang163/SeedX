package models

import "testing"

func TestNewPaginationMeta(t *testing.T) {
	meta := NewPaginationMeta(101, 20, 40)
	if meta.Page != 3 || meta.PageSize != 20 || meta.TotalPages != 6 {
		t.Fatalf("unexpected page metadata: %+v", meta)
	}
	if !meta.HasPreviousPage || !meta.HasNextPage {
		t.Fatalf("expected both adjacent pages: %+v", meta)
	}

	empty := NewPaginationMeta(0, 30, 0)
	if empty.Page != 1 || empty.TotalPages != 0 || empty.HasPreviousPage || empty.HasNextPage {
		t.Fatalf("unexpected empty page metadata: %+v", empty)
	}
}
