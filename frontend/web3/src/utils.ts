import Decimal from 'decimal.js';

Decimal.set({ toExpNeg: -100, toExpPos: 100 });

export const movePointRight = (value, point) => {
  return new Decimal(value).times(new Decimal(10).pow(point)).toString();
};

export const movePointLeft = (value, point) => {
  return new Decimal(value).div(new Decimal(10).pow(point)).toString();
};

/** 人类可读金额 → 最小单位整数（字符串） */
export const parseTokenUnits = (value: string, decimals: number) => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed || Number.isNaN(Number(trimmed))) {
    throw new Error('无效的金额');
  }
  const raw = new Decimal(trimmed).times(new Decimal(10).pow(decimals));
  if (!raw.isInteger()) {
    throw new Error('金额小数位超过代币精度');
  }
  if (raw.isNegative()) {
    throw new Error('金额不能为负数');
  }
  return raw.toFixed();
};

/** 最小单位整数 → 人类可读金额 */
export const formatTokenUnits = (value: string | number | bigint, decimals: number) => {
  return new Decimal(value.toString()).div(new Decimal(10).pow(decimals)).toFixed();
};

/** ERC-20 无限授权额度（type(uint256).max） */
export const MAX_UINT256 = (1n << 256n) - 1n;

export function isUnlimitedApprovalAmount(amount: string | number | bigint): boolean {
  try {
    return BigInt(amount) === MAX_UINT256;
  } catch {
    return false;
  }
}

export const applySlippage = (value: string, bps = 100) => {
  return new Decimal(value).times(10000 - bps).div(10000).toString();
};

export const applySlippageCeiling = (value: string, bps = 100, decimals?: number) => {
  const adjusted = new Decimal(value).times(10000 + bps).div(10000);
  if (decimals == null) return adjusted.toString();
  return adjusted.toDecimalPlaces(decimals, Decimal.ROUND_CEIL).toFixed();
};

export const formatAddress = (
  address,
  prefixLength: 6,
  suffixLength: 4
) => {
  if (isValidAddress(address)) {
    return address;
  }

  return `${address.slice(0, prefixLength)}...${address.slice(-suffixLength)}`;
};

export const isValidAddress = (address) => {
  return /^0x[a-fA-F0-9]{40}$/.test(address);
};
