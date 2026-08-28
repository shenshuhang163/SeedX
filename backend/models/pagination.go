package models

type PagedResponse[T any] struct {
	Items  []T    `json:"items"`
	Total  uint64 `json:"total"`
	Limit  int    `json:"limit"`
	Offset int    `json:"offset"`
	PaginationMeta
}

// PaginationMeta supplies page-oriented controls while limit/offset remains
// available for older clients and infinite-scroll callers.
type PaginationMeta struct {
	Page            int  `json:"page"`
	PageSize        int  `json:"pageSize"`
	TotalPages      int  `json:"totalPages"`
	HasPreviousPage bool `json:"hasPreviousPage"`
	HasNextPage     bool `json:"hasNextPage"`
}

func NewPaginationMeta(total uint64, limit int, offset int) PaginationMeta {
	if limit <= 0 {
		limit = 1
	}
	if offset < 0 {
		offset = 0
	}
	totalPages := int(total / uint64(limit))
	if total%uint64(limit) != 0 {
		totalPages++
	}
	page := offset/limit + 1
	return PaginationMeta{
		Page:            page,
		PageSize:        limit,
		TotalPages:      totalPages,
		HasPreviousPage: offset > 0,
		HasNextPage:     uint64(offset)+uint64(limit) < total,
	}
}

func NewPagedResponse[T any](items []T, total uint64, limit int, offset int) *PagedResponse[T] {
	if items == nil {
		items = []T{}
	}
	if limit <= 0 {
		limit = len(items)
	}
	if offset < 0 {
		offset = 0
	}
	return &PagedResponse[T]{
		Items:          items,
		Total:          total,
		Limit:          limit,
		Offset:         offset,
		PaginationMeta: NewPaginationMeta(total, limit, offset),
	}
}
