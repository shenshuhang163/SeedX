#!/usr/bin/env node
'use strict';
/** CLI：输出跨度 × 换手率对比表 —— 与《曲线跨度对比表.pdf》同源 */
const { simulate } = require('./simulate');
const { theta, buildTable, engine } = require('./curve');

const args = process.argv.slice(2);
const get = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const SPANS = get('spans', '3,5,10').split(',').map(Number);
const CHURNS = get('churns', '0,0.1,0.3,0.5,1').split(',').map(Number);
const PRICES = get('prices', '0.001,0.0015,0.002,0.003,0.005,0.008,0.010').split(',').map(Number);
const JSON_OUT = args.includes('--json');

const wan = v => v >= 1e8 ? (v / 1e8).toFixed(2) + '亿' : v >= 1e4 ? (v / 1e4).toFixed(1) + '万' : v.toFixed(0);
const tkn = v => v >= 1e8 ? (v / 1e8).toFixed(2) + '亿' : (v / 1e4).toFixed(0) + '万';

const all = {};
for (const sp of SPANS) { all[sp] = {}; for (const ch of CHURNS) all[sp][ch] = simulate(sp, ch, PRICES); }

if (JSON_OUT) { console.log(JSON.stringify(all, null, 1)); process.exit(0); }

console.log('\n节点募集 30,000 稳定币（合约固定）｜开盘供应 3000 万枚｜开盘价 = 地板价 = 0.001');
console.log('3% 买卖费｜20% 盈利税｜50% 入地板｜θ 全局面积比分配｜棘轮阈值 2%｜含偿付能力保护');
console.log('※「Token 总量 / 市场价 / 净买入 / FDV」与换手率无关；换手率只影响地板价\n');

for (const sp of SPANS) {
  const t = buildTable(sp), e = engine(t);
  console.log(`══ 跨度 ${sp} 倍　θ = ${(theta(t, e) * 100).toFixed(2)}% ══`);
  console.log('市场价   | Token总量 | 净买入   | FDV      | ' + CHURNS.map(c => `换手${(c * 100).toFixed(0)}%`.padEnd(15)).join('| '));
  const n = all[sp][CHURNS[0]].samples.length;
  for (let i = 0; i < n; i++) {
    const b = all[sp][CHURNS[0]].samples[i];
    if (!b) continue;
    const cells = CHURNS.map(ch => {
      const s = all[sp][ch].samples[i];
      return (s ? `${s.floor.toFixed(6)}/${s.protection.toFixed(1)}%` : '—').padEnd(15);
    });
    console.log(`${b.price.toFixed(6)} | ${tkn(b.supply).padStart(8)}枚 | ${wan(b.grossBuy).padStart(7)}U | ${wan(b.fdv).padStart(7)}U | ${cells.join('| ')}`);
  }
  const anyViol = CHURNS.flatMap(ch => all[sp][ch].violations);
  console.log(anyViol.length ? `⚠️  不变式违反：${[...new Set(anyViol)].join('，')}\n` : '不变式：全部成立\n');
}
