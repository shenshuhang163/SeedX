import type {
  PledgeBuyRangeResult,
  QuoteBuyByTokenResult,
  QuoteBuyResult,
  QuotePledgeResult,
  QuoteSellByCashResult,
  QuoteSellResult,
  QuoteUnpledgeResult,
} from '@/types/api';

import { request } from '../utils';


export async function previewBuy(projectAddress: string, cashIn: string) {
  const res = await request<QuoteBuyResult>({
    url: '/api/quotes/preview-buy',
    method: 'post',
    data: { projectAddress, cashIn },
  });
  return res.data;
}

export async function previewBuyByToken(projectAddress: string, tokenOut: string) {
  const res = await request<QuoteBuyByTokenResult>({
    url: '/api/quotes/preview-buy-by-token',
    method: 'post',
    data: { projectAddress, tokenOut },
  });
  return res.data;
}

export async function previewSell(
  projectAddress: string,
  userAddress: string,
  tokenIn: string,
  options?: { showError?: boolean },
) {
  const res = await request<QuoteSellResult>({
    url: '/api/quotes/preview-sell',
    method: 'post',
    data: { projectAddress, userAddress, tokenIn },
    showError: options?.showError,
  });
  return res.data;
}

export async function previewSellByCash(
  projectAddress: string,
  userAddress: string,
  cashOut: string,
  options?: { showError?: boolean },
) {
  const res = await request<QuoteSellByCashResult>({
    url: '/api/quotes/preview-sell-by-cash',
    method: 'post',
    data: { projectAddress, userAddress, cashOut },
    showError: options?.showError,
  });
  return res.data;
}

export async function fetchPledgeBuyRange(
  projectAddress: string,
  userAddress: string,
  pledgeToken: string,
  options?: { showError?: boolean },
) {
  const res = await request<PledgeBuyRangeResult>({
    url: '/api/quotes/pledge-buy-range',
    method: 'post',
    data: { projectAddress, userAddress, pledgeToken },
    showError: options?.showError,
  });
  return res.data;
}

export async function previewPledge(
  projectAddress: string,
  pledgeToken: string,
  buyToken: string,
  options?: { showError?: boolean },
) {
  const res = await request<QuotePledgeResult>({
    url: '/api/quotes/preview-pledge',
    method: 'post',
    data: { projectAddress, pledgeToken, buyToken },
    showError: options?.showError,
  });
  return res.data;
}

export async function previewUnpledge(
  projectAddress: string,
  userAddress: string,
  tokenAmount: string,
) {
  const res = await request<QuoteUnpledgeResult>({
    url: '/api/quotes/preview-unpledge',
    method: 'post',
    data: { projectAddress, userAddress, tokenAmount },
  });
  return res.data;
}
