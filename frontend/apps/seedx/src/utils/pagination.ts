import type { PaginatedResponse } from '@/types/api';

export const DEFAULT_LIST_PAGE_SIZE = 100;

export interface NormalizedPageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
}

/** 兼容仅返回 items/total/limit/offset 的旧分页响应 */
export function normalizePageMeta(
  res: PaginatedResponse<unknown>,
  requestedPage: number,
  requestedPageSize: number,
): NormalizedPageMeta {
  const items = res.items || [];
  const pageSize = Number(res.pageSize || res.limit) || requestedPageSize;
  const page = Number(res.page) || requestedPage || 1;
  const total = Number(res.total) || 0;

  const totalPagesFromTotal =
    pageSize > 0 && total > 0 ? Math.ceil(total / pageSize) : 0;
  const totalPages = Number(res.totalPages) || totalPagesFromTotal;

  const hasPreviousPage =
    typeof res.hasPreviousPage === 'boolean' ? res.hasPreviousPage : page > 1;

  let hasNextPage: boolean;
  if (typeof res.hasNextPage === 'boolean') {
    hasNextPage = res.hasNextPage;
  } else if (totalPages > 0) {
    hasNextPage = page < totalPages;
  } else if (total > pageSize) {
    hasNextPage = page * pageSize < total;
  } else {
    // total 缺失或等于当前页条数时，满页则允许继续翻页
    hasNextPage = items.length >= pageSize;
  }

  return {
    page,
    pageSize,
    total: total || items.length,
    totalPages: totalPages || (hasNextPage ? page + 1 : Math.max(page, 1)),
    hasPreviousPage,
    hasNextPage,
  };
}

export function hasMorePages(page: PaginatedResponse<unknown>): boolean {
  if (typeof page.hasNextPage === 'boolean') return page.hasNextPage;

  const size = page.pageSize || page.limit || page.items?.length || 0;
  if (!size) return false;

  if (typeof page.total === 'number') {
    const current = page.page || Math.floor((page.offset || 0) / size) + 1;
    const totalPages = page.totalPages || Math.ceil(page.total / size);
    return current < totalPages;
  }

  return (page.items?.length || 0) >= size;
}

export async function collectAllPages<T>(
  fetchPage: (page: number, pageSize: number) => Promise<PaginatedResponse<T>>,
  pageSize = DEFAULT_LIST_PAGE_SIZE,
): Promise<T[]> {
  const items: T[] = [];
  let page = 1;

  while (page <= 1000) {
    const res = await fetchPage(page, pageSize);
    const chunk = res.items || [];
    items.push(...chunk);
    if (!chunk.length || !hasMorePages(res)) break;
    page += 1;
  }

  return items;
}
