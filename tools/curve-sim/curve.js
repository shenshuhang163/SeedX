'use strict';
/**
 * 四段 AVM 曲线生成器（原始设计结构）
 *
 *   p0(x) = pf                             0  ≤ x ≤ x1     平段
 *   pa(x) = m1·x + b1                      x1 ≤ x < x2     辅助弦（定义肩部端点，不直接报价）
 *   p1(x) = 端点归一化 tanh                x1 ≤ x < x2     肩部实际报价
 *   p2(x) = m2·x + b2                      x2 ≤ x          主段
 *
 * Treasury invariant:  ∫₀^x₃ P(x)dx = ∫₀^x₃ p₂(x)dx
 *   ⟺ m1·x1² = (m1−m2)·x2²  ⟺ x1 = x2/λ,  λ = √(m1/(m1−m2))
 */

const DEFAULTS = {
  pf: 0.001,        // 开盘价 = 初始地板价
  x1: 30e6,         // 平段终点 = 节点供应（合约固定 30,000 稳定币 / pf）
  x3: 300e6,        // 参考供应点
  rho: 0.096 / 0.17, // m2/m1，沿用原始设计形状比
  // tanh 陡度：必须与生产生成器一致。scripts/lib/curve.js 的 STANDARD_ALPHA_WAD 解
  // α / [2·tanh(α/2)] = 2（使肩部中点斜率为主段的 2 倍），而本文件用 ma = 2c0/(x2−x1)
  // 参数化，等价关系为 α = 2·c0，故 c0 = α/2。取 2.22 会让肩部形状偏离生产曲线约 1%。
  c0: 3.830016096309075 / 2,
  shoulderPoints: 510,
};

/** 由目标跨度反推全部曲线参数 */
function deriveParams(span, opt = {}) {
  const { pf, x1, x3, rho, c0 } = { ...DEFAULTS, ...opt };
  const lambda = Math.sqrt(1 / (1 - rho));
  const x2 = x1 * lambda;
  const m1 = (span - 1) * pf / (rho * x3 - x1 * (1 - Math.sqrt(1 - rho)));
  const m2 = rho * m1;
  const b1 = pf - m1 * x1;
  const b2 = b1 + m1 * (1 - rho) * x2;
  const ma = 2 * c0 / (x2 - x1);
  const k = 2 * c0 * m1 / ma;
  const c1 = x1 + (x2 - x1) / 2;
  return { span, pf, x1, x2, x3, rho, c0, lambda, m1, m2, b1, b2, ma, k, c1 };
}

/** 解析价格函数（端点归一化，保证 p1(x1)=pf 且 p1(x2)=p2(x2) 精确成立） */
function priceFn(p) {
  const p2 = (x) => p.m2 * x + p.b2;
  const tL = Math.tanh(p.ma * (p.x1 - p.c1));
  const tR = Math.tanh(p.ma * (p.x2 - p.c1));
  const p1 = (x) => {
    const t = Math.tanh(p.ma * (x - p.c1));
    return p.pf + (p2(p.x2) - p.pf) * (t - tL) / (tR - tL);
  };
  return (x) => (x <= p.x1 ? p.pf : (x < p.x2 ? p1(x) : p2(x)));
}

/** 生成 513 点查找表（1 平段端点 + 510 肩部 + 主段端点） */
function buildTable(span, opt = {}) {
  const p = deriveParams(span, opt);
  const P = priceFn(p);
  const N = (opt.shoulderPoints ?? DEFAULTS.shoulderPoints);
  const supplies = [0, p.x1];
  const prices = [p.pf, p.pf];
  for (let i = 1; i <= N; i++) {
    const x = i === N ? p.x2 : p.x1 + (p.x2 - p.x1) * i / N;
    supplies.push(x);
    prices.push(P(x));
  }
  supplies.push(p.x3);
  prices.push(p.m2 * p.x3 + p.b2);
  return { params: p, supplies, prices, priceAt: P };
}

/** 表上的定价引擎：与合约 CurveTable 的分段梯形积分语义一致 */
function engine(table) {
  const { supplies: sup, prices: pri } = table;

  const seg = (s) => {
    const n = sup.length;
    if (s >= sup[n - 1]) return [n - 2, n - 1];
    let lo = 0, hi = n - 1;
    while (lo + 1 < hi) { const m = (lo + hi) >> 1; if (sup[m] <= s) lo = m; else hi = m; }
    return [lo, hi];
  };

  const rawPrice = (s) => {
    const [l, r] = seg(s);
    if (pri[r] === pri[l]) return pri[l];
    return pri[l] + (pri[r] - pri[l]) * (s - sup[l]) / (sup[r] - sup[l]);
  };

  const areaInSeg = (a, b, l, r, F) => {
    const sa = rawPrice(a), sb = rawPrice(b);
    if (F <= sa) return (sa + sb) / 2 * (b - a);
    if (F >= sb) return F * (b - a);
    const cross = sup[l] + (F - pri[l]) * (sup[r] - sup[l]) / (pri[r] - pri[l]);
    const x = Math.max(a, Math.min(b, cross));
    return F * (x - a) + (F + sb) / 2 * (b - x);
  };

  /** ∫[a,b] max(P_raw(x), F) dx —— 对应合约 effectiveAreaBetween */
  const area = (a, b, F) => {
    let acc = 0, cur = a;
    while (cur < b) {
      const [l, r] = seg(cur);
      let end = sup[r];
      if (end <= cur || end > b) end = b;
      acc += areaInSeg(cur, end, l, r, F);
      cur = end;
    }
    return acc;
  };

  /** 给定现金反解可买 token 数 —— 对应合约 tokensForCash */
  const tokensForCash = (S, cash, F) => {
    let lo = 0, hi = 1;
    while (area(S, S + hi, F) <= cash) { hi *= 2; if (hi > 1e13) break; }
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      if (area(S, S + mid, F) <= cash) lo = mid; else hi = mid;
    }
    return lo;
  };

  /** 当前储备下可负担的最高地板价 */
  const maxAffordableFloor = (S, reserve, pf) => {
    let lo = pf, hi = reserve / S * 2;
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      if (mid === lo) break;
      if (area(0, S, mid) <= reserve) lo = mid; else hi = mid;
    }
    return lo;
  };

  return { rawPrice, area, tokensForCash, maxAffordableFloor };
}

/** θ = 地板矩形面积 ÷ 曲线总面积（全局面积比，含 tanh 肩部） */
function theta(table, eng) {
  const { pf, x3 } = table.params;
  return pf * x3 / eng.area(0, x3, pf);
}

module.exports = { DEFAULTS, deriveParams, priceFn, buildTable, engine, theta };
