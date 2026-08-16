import {
  EXPECTED_CURVE_PARAMS_HASH,
  EXPECTED_CURVE_POINT_COUNT,
  EXPECTED_CURVE_POINTS_HASH,
} from '@packages/web3';

export interface CurveReadinessInput {
  enabled?: boolean;
  curveFinalized?: boolean;
  curvePointCount?: number;
  curveProductionTable?: boolean;
  curveParamsHash?: string;
  curvePointsHash?: string;
}

export function normalizeCurveHash(value?: string | null): string {
  return String(value || '')
    .trim()
    .replace(/^0x/i, '')
    .toLowerCase();
}

/** 建项/交易前必须通过：finalized、513 点、生产表、canonical params/points hash */
export function isProductionCurveReady(tier?: CurveReadinessInput | null): boolean {
  if (!tier) return false;
  if (tier.curveFinalized !== true) return false;
  if (Number(tier.curvePointCount) !== EXPECTED_CURVE_POINT_COUNT) return false;
  if (tier.curveProductionTable !== true) return false;
  if (normalizeCurveHash(tier.curveParamsHash) !== EXPECTED_CURVE_PARAMS_HASH) return false;
  if (normalizeCurveHash(tier.curvePointsHash) !== EXPECTED_CURVE_POINTS_HASH) return false;
  return true;
}
