const PENDING_REFERRAL_KEY = 'seedx_pending_referral';

export interface PendingReferral {
  referrerAddress?: string;
  inviteCode?: string;
}

function readParams(search: string) {
  return new URLSearchParams(search.startsWith('?') ? search : search ? `?${search}` : '');
}

export function parseReferralFromLocation(
  search = window.location.search,
  hash = window.location.hash,
): PendingReferral {
  const searchParams = readParams(search);
  const hashQuery = hash.includes('?') ? hash.slice(hash.indexOf('?')) : '';
  const hashParams = readParams(hashQuery);

  const referrerAddress =
    searchParams.get('ref') || hashParams.get('ref') || undefined;
  const inviteCode =
    searchParams.get('invite') ||
    hashParams.get('invite') ||
    searchParams.get('code') ||
    hashParams.get('code') ||
    undefined;

  return { referrerAddress, inviteCode };
}

export function savePendingReferral(referral: PendingReferral) {
  if (!referral.referrerAddress && !referral.inviteCode) return;
  sessionStorage.setItem(PENDING_REFERRAL_KEY, JSON.stringify(referral));
}

export function loadPendingReferral(): PendingReferral | null {
  const raw = sessionStorage.getItem(PENDING_REFERRAL_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as PendingReferral;
    if (!parsed.referrerAddress && !parsed.inviteCode) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingReferral() {
  sessionStorage.removeItem(PENDING_REFERRAL_KEY);
}

export function captureReferralFromLocation() {
  const referral = parseReferralFromLocation();
  savePendingReferral(referral);
  return referral;
}

export function resolveReferralForConnect(
  override?: PendingReferral,
): PendingReferral | undefined {
  const referral = override || loadPendingReferral() || parseReferralFromLocation();
  if (!referral.referrerAddress && !referral.inviteCode) return undefined;
  return referral;
}

export function buildInviteShareLink(inviteCode?: string, address?: string) {
  const base = `${window.location.origin}${window.location.pathname}`;
  if (inviteCode) {
    return `${base}#/home?invite=${encodeURIComponent(inviteCode)}`;
  }
  if (address) {
    return `${base}#/home?ref=${encodeURIComponent(address)}`;
  }
  return `${base}#/home`;
}
