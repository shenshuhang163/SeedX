'use strict';
/**
 * 地板机制模拟器
 *
 * 实现修订方案：
 *   R1  地板池分配 = max(θ × 净买入额, F × 新增币数)   —— θ 为全局面积比
 *   R2  棘轮阈值可配（默认 2%）
 *   R9  抬升前校验偿付能力，不足则跳过而非 revert
 *
 * 换手（churn）建模为供应中性的往返成交：只产生手续费与盈利税，不改变供应与价格。
 */
const { buildTable, engine, theta } = require('./curve');

/**
 * 合约 checkCoreInvariant 实际执行的地板类不变式：
 *   2  Floor_Pool >= F × S_redeemable
 *   4  Floor_Pool <= R_cash（尘埃容差：每整枚代币 1 wei，模拟中量级可忽略）
 *   3  R_cash     >= A(0, S, F) − F × S_pledged
 * 旧版不变式 2 曾带一个 `盈余 < F×S/5 + S_redeemable` 的上界，已删除：形状错误（R9 冻结地板
 * 期间盈余无界，实测可达 665%），量纲亦不一致（`+S_redeemable` 是代币 wei，比 F×S 大约 770 倍，
 * 真正起约束作用的从来不是那个 /5 系数）。此处只记录盈余峰值供观察，不再作为违规判据。
 */

const PRESET = {
  nodeRaise: 30000,     // 合约固定 30,000 稳定币
  buyFee: 0.03,
  sellFee: 0.03,
  profitTax: 0.20,
  floorShare: 0.50,     // 手续费与盈利税进入地板池的比例
  ratchetThreshold: 0.02,
  step: 1e5,            // 每步净增供应（经收敛验证：相对 5e4 偏差 < 0.1%）
};

/**
 * @param {number} span    曲线跨度
 * @param {number} churn   换手倍数（每 1U 净买入伴随 churn U 往返成交）
 * @param {number[]} priceTargets  需要采样的市场价
 * @param {object} opt     覆盖 PRESET 的参数
 */
function simulate(span, churn, priceTargets, opt = {}) {
  const cfg = { ...PRESET, ...opt };
  const table = buildTable(span, opt);
  const eng = engine(table);
  const th = theta(table, eng);
  const { pf, x1 } = table.params;

  const st = {
    supply: x1,                 // 开盘供应 = 节点供应 = x1
    floor: pf,
    floorPool: cfg.nodeRaise,
    reserve: cfg.nodeRaise,
    grossBuy: 0,
    avgCost: pf,
    peakSurplus: 0,
  };

  const samples = [];
  const violations = new Set();
  let ti = 0, ratchets = 0, skipped = 0;

  const checkInvariants = () => {
    if (st.floorPool < st.floor * st.supply * (1 - 1e-9)) violations.add('Floor_Pool < F×S_redeemable');
    // 地板池盈余（相对 F×S_redeemable）——仅作观察指标
    const surplus = (st.floorPool - st.floor * st.supply) / (st.floor * st.supply);
    if (surplus > st.peakSurplus) st.peakSurplus = surplus;   // 仅观察，非违规判据
    if (st.reserve < st.floorPool * (1 - 1e-9)) violations.add('Floor_Pool > R_cash（不变式4）');
    if (st.reserve < eng.area(0, st.supply, st.floor) * (1 - 1e-9)) violations.add('R_cash < L_cash');
  };

  while (ti < priceTargets.length && st.supply < 5e9) {
    const price = eng.rawPrice(st.supply);

    if (price >= priceTargets[ti]) {
      samples.push({
        price, supply: st.supply, grossBuy: st.grossBuy,
        floor: st.floor, protection: st.floor / price * 100,
        fdv: st.supply * price, ratchets, skipped,
        floorPool: st.floorPool, reserve: st.reserve,
      });
      ti++;
      continue;
    }

    // ── 净买入 ──
    const net = eng.area(st.supply, st.supply + cfg.step, st.floor);
    const fee = net / (1 - cfg.buyFee) * cfg.buyFee;
    const cashIn = net + fee;

    // ── 换手产生的费税（供应中性） ──
    const churnVol = cashIn * churn;
    const churnFee = churnVol * cfg.buyFee * 2;                        // 买卖双边
    const churnProfit = Math.max(0, churnVol * (1 - st.avgCost / price));
    const churnTax = churnProfit * cfg.profitTax;
    const churnToFloor = (churnFee + churnTax) * cfg.floorShare;

    // ── R1：地板池分配 ──
    const alloc = Math.max(net * th, cfg.step * st.floor);

    const nextFloorPool = st.floorPool + alloc + fee * cfg.floorShare + churnToFloor;
    // 离开合约的是非地板那部分费用（节点/发行方/平台），floorShare 部分留在 reserve 内充当 floorPool
    const nextReserve = st.reserve + cashIn - fee * (1 - cfg.floorShare) + churnToFloor;
    const nextSupply = st.supply + cfg.step;

    // ── R2 + R9：阈值判定 + 偿付能力保护 ──
    let nextFloor = st.floor;
    const candidate = nextFloorPool / nextSupply;
    if (candidate >= st.floor * (1 + cfg.ratchetThreshold)) {
      if (nextReserve >= eng.area(0, nextSupply, candidate)) { nextFloor = candidate; ratchets++; }
      else skipped++;
    }
    if (nextReserve < eng.area(0, nextSupply, nextFloor)) {
      violations.add('买入后 R_cash < L_cash（模拟中止）');
      break;
    }

    st.avgCost = (st.avgCost * st.supply + cashIn) / nextSupply;
    st.floorPool = nextFloorPool;
    st.reserve = nextReserve;
    st.supply = nextSupply;
    st.floor = nextFloor;
    st.grossBuy += cashIn;
    checkInvariants();
  }

  while (samples.length < priceTargets.length) samples.push(null);
  return { span, churn, theta: th, params: table.params, samples, ratchets, skipped,
           violations: [...violations], final: { ...st } };
}

module.exports = { PRESET, simulate };
