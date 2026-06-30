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
}

export interface ListQuery {
  limit?: number;
  offset?: number;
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
