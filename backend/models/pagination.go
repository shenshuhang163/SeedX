package models

type PagedResponse[T any] struct {
	Items  []T    `json:"items"`
	Total  uint64 `json:"total"`
	Limit  int    `json:"limit"`
	Offset int    `json:"offset"`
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
		Items:  items,
		Total:  total,
		Limit:  limit,
		Offset: offset,
	}
}
