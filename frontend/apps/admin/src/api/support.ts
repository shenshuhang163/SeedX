import type {
  CannedReplyItem,
  SupportConversation,
  SupportMessage,
  SupportMetricsData,
  UpsertCannedReplyPayload,
} from '../types/admin';
import type { ListQuery, PaginatedData } from '../types/api';
import { request } from '../utils';

export async function fetchSupportConversations(params?: Record<string, unknown>) {
  const res = await request<PaginatedData<SupportConversation>>({
    url: '/api/admin/support/conversations',
    method: 'get',
    params,
  });
  return res.data;
}

export async function fetchSupportConversationDetail(id: number | string) {
  const res = await request<{ conversation: SupportConversation; messages: SupportMessage[] }>({
    url: `/api/admin/support/conversations/${id}`,
    method: 'get',
  });
  return res.data;
}

export async function assignSupportConversation(id: number | string, assignedAdmin: string) {
  const res = await request<{ status: string }>({
    url: `/api/admin/support/conversations/${id}/assign`,
    method: 'post',
    data: { assignedAdmin },
  });
  return res.data;
}

export async function replySupportConversation(
  id: number | string,
  payload: { body: string; attachmentsJson?: string },
) {
  const res = await request<SupportMessage>({
    url: `/api/admin/support/conversations/${id}/messages`,
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function updateSupportConversationStatus(
  id: number | string,
  payload: { status: string; reason?: string },
) {
  const res = await request<{ status: string }>({
    url: `/api/admin/support/conversations/${id}/status`,
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function fetchSupportMetrics() {
  const res = await request<SupportMetricsData>({
    url: '/api/admin/support/metrics',
    method: 'get',
  });
  return res.data;
}

export async function fetchCannedReplies(params?: {
  category?: string;
  includeInactive?: boolean | string;
} & ListQuery) {
  const res = await request<PaginatedData<CannedReplyItem>>({
    url: '/api/admin/support/canned-replies',
    method: 'get',
    params,
  });
  return res.data;
}

export async function upsertCannedReply(payload: UpsertCannedReplyPayload) {
  const res = await request<CannedReplyItem>({
    url: '/api/admin/support/canned-replies',
    method: 'post',
    data: payload,
  });
  return res.data;
}

export async function deleteCannedReply(id: number | string) {
  const res = await request<{ status: string }>({
    url: `/api/admin/support/canned-replies/${id}`,
    method: 'delete',
  });
  return res.data;
}
