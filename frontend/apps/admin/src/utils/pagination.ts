import type { PaginatedData } from '@/types/api';

export const DEFAULT_LIST_PAGE_SIZE = 100;

export function hasMorePages(page: PaginatedData<unknown>): boolean {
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
  fetchPage: (page: number, pageSize: number) => Promise<PaginatedData<T>>,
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
