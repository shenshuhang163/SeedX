export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export interface PaginatedData<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  page?: number;
  pageSize?: number;
  totalPages?: number;
  hasPreviousPage?: boolean;
  hasNextPage?: boolean;
}

export interface AnalyticsPaginatedData<T> extends PaginatedData<T> {
  sort?: Record<string, unknown>;
}

export interface ListQuery {
  page?: number;
  pageSize?: number;
}

/** 列表时间筛选；from/to 为 RFC3339（含时区），sortOrder 默认 desc */
export interface TimeRangeQuery {
  from?: string;
  to?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface AnalyticsQuery extends ListQuery {
  keyword?: string;
  status?: string;
  projectAddress?: string;
  userAddress?: string;
  actionType?: string;
  source?: string;
  dateFrom?: string;
  dateTo?: string;
  sortBy?: string;
  sort?: string;
  sortOrder?: string;
  direction?: string;
}
