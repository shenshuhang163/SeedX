'use strict';
/** 算法与数值验证套件——文档《需求修订建议》附录 C 的可执行版本 */
const { buildTable, deriveParams, priceFn, engine, theta } = require('./curve');
const { simulate } = require('./simulate');

const SPANS = [3, 5, 10];
let failed = 0;
const ok = (c, msg) => { console.log((c ? '  ✅ ' : '  ❌ ') + msg); if (!c) failed++; };

function exactArea(p, a, b, N = 2000000) {
  const P = priceFn(p); let acc = 0;
  for (let i = 0; i < N; i++) {
    const xa = a + (b - a) * i / N, xb = a + (b - a) * (i + 1) / N;
    acc += (P(xa) + P(xb)) / 2 * (xb - xa);
  }
  return acc;
}

console.log('\n【1】曲线结构');
for (const span of SPANS) {
  const p = deriveParams(span), P = priceFn(p);
  const c1 = Math.abs(P(p.x1) - p.pf) / p.pf;
  const c2 = Math.abs(P(p.x2 - 1e-6) - (p.m2 * p.x2 + p.b2)) / (p.m2 * p.x2 + p.b2);
  let mono = true, prev = -1;
  for (let i = 0; i <= 5000; i++) { const v = P(p.x3 * i / 5000); if (v < prev - 1e-15) mono = false; prev = v; }
  const endErr = Math.abs((p.m2 * p.x3 + p.b2) - p.pf * span) / (p.pf * span);
  ok(c1 < 1e-12, `跨度${span}: x1 处连续性 ${(c1 * 100).toExponential(2)}%`);
  ok(c2 < 1e-9, `跨度${span}: x2 处连续性 ${(c2 * 100).toExponential(2)}%`);
  ok(mono, `跨度${span}: 单调非减`);
  ok(endErr < 1e-12, `跨度${span}: 终点价 = pf×${span}，偏差 ${(endErr * 100).toExponential(2)}%`);
}

console.log('\n【2】Treasury invariant  ∫₀^x₃P = ∫₀^x₃p₂');
for (const span of SPANS) {
  const p = deriveParams(span);
  const lhs = exactArea(p, 0, p.x3);
  const rhs = p.m2 * p.x3 * p.x3 / 2 + p.b2 * p.x3;
  ok(Math.abs(lhs / rhs - 1) < 2e-4, `跨度${span}: 曲线积分 ${lhs.toFixed(0)} vs 主段延伸 ${rhs.toFixed(0)}，偏差 ${((lhs / rhs - 1) * 100).toFixed(4)}%`);
  ok(Math.abs(p.x1 - p.x2 / p.lambda) < 1e-6, `跨度${span}: x1 = x2/λ 成立`);
}

console.log('\n【3】513 点表 vs 解析积分');
for (const span of SPANS) {
  const t = buildTable(span), e = engine(t);
  const ta = e.area(0, t.params.x3, t.params.pf), ea = exactArea(t.params, 0, t.params.x3);
  ok(Math.abs(ta / ea - 1) < 1e-4, `跨度${span}: 误差 ${((ta / ea - 1) * 100).toFixed(4)}%，θ = ${(theta(t, e) * 100).toFixed(2)}%`);
}

console.log('\n【4】步长收敛（跨度3 / 换手30%）');
const T = [0.002, 0.003, 0.005, 0.010];
const base = simulate(3, 0.3, T, { step: 5e4 });
// 判定口径：仅生产步长（≤1e5）需满足 <0.5% 收敛；更粗步长仅作对照展示，不参与判定
const CONVERGED_STEP = 1e5;
for (const step of [1e5, 2e5, 1e6]) {
  const r = simulate(3, 0.3, T, { step });
  const dev = Math.max(...r.samples.map((s, i) => s && base.samples[i] ? Math.abs(s.floor / base.samples[i].floor - 1) * 100 : 0));
  const label = `步长 ${step.toExponential(0)} 相对 5e4 最大偏差 ${dev.toFixed(4)}%`;
  if (step <= CONVERGED_STEP) ok(dev < 0.5, label + '（生产步长，须收敛）');
  else console.log(`  ·  ${label}（粗步长对照，不参与判定；故生产配置采用 ${CONVERGED_STEP.toExponential(0)}）`);
}

console.log('\n【5】核心不变式与偿付保护');
for (const span of SPANS) for (const churn of [0, 0.3, 1.0]) {
  const r = simulate(span, churn, T);
  ok(r.violations.length === 0,
     `跨度${span} 换手${(churn * 100).toFixed(0)}%: 不变式${r.violations.length ? ' ❌ ' + r.violations.join(',') : '全部成立'}，棘轮 ${r.ratchets} 次 / 保护拦截 ${r.skipped} 次`);
}

// ── 与生产曲线生成器逐点比对（防止模拟器与将要部署的曲线分叉）──
{
  const { standardProductionCurve } = require('../../scripts/lib/curve');
  const WAD = 10n ** 18n;
  const prod = standardProductionCurve(WAD, WAD);
  const toNum = (v) => Number(v) / 1e18;
  const prodTable = { supplies: prod.supplies.map(toNum), prices: prod.prices.map(toNum) };
  const simTable = buildTable(5);
  const eProd = engine(prodTable);
  const eSim = engine(simTable);
  let worst = 0;
  for (let i = 0; i <= 500; i++) {
    const x = simTable.params.x1 + (simTable.params.x3 - simTable.params.x1) * i / 500;
    const a = eProd.rawPrice(x);
    const b = eSim.rawPrice(x);
    if (a > 0) worst = Math.max(worst, Math.abs(b / a - 1));
  }
  const thetaProd = prodTable.prices[0] * prodTable.supplies[prodTable.supplies.length - 1]
    / prodTable.supplies.reduce((acc, _, i) => i === 0 ? 0
      : acc + (prodTable.prices[i] + prodTable.prices[i - 1]) / 2 * (prodTable.supplies[i] - prodTable.supplies[i - 1]), 0);
  console.log('\n【6】模拟器与生产曲线生成器一致性');
  ok(worst < 1e-9, `逐点最大相对价差 ${(worst * 100).toExponential(2)}% < 1e-7%`);
  ok(Math.abs(theta(simTable, eSim) - thetaProd) < 1e-6,
     `θ 一致：模拟 ${(theta(simTable, eSim) * 100).toFixed(4)}% vs 生产 ${(thetaProd * 100).toFixed(4)}%`);
}

console.log(failed === 0 ? '\n全部通过\n' : `\n${failed} 项未通过\n`);
process.exit(failed === 0 ? 0 : 1);