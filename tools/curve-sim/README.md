# curve-sim —— AVM 曲线与地板机制测算工具

《需求修订建议_曲线与地板机制.md》与《曲线跨度对比表.pdf》中全部数值的可执行来源。

## 用法

```bash
node tools/curve-sim/verify.js      # 算法与数值验证套件（CI 可用，失败返回非零）
node tools/curve-sim/report.js      # 输出跨度 × 换手率对比表
node tools/curve-sim/report.js --spans 3 --churns 0.3 --json
```

`report.js` 参数：`--spans` `--churns` `--prices` `--json`

## 模块

| 文件 | 职责 |
| --- | --- |
| `curve.js` | 四段曲线生成、参数推导链、513 点表、定价引擎、θ 计算 |
| `simulate.js` | 地板机制模拟（R1 θ 分配 / R2 阈值 / R9 偿付保护 / 换手费税） |
| `verify.js` | 5 组验证：曲线结构、treasury invariant、离散化精度、步长收敛、核心不变式 |
| `report.js` | 对比表 CLI |

## 关键约定

**θ 为全局面积比**，由曲线几何唯一确定，非人为参数：

```
θ = (pf × x₃) ÷ ∫₀^x₃ P(x)dx
```

买入时地板池分配取 `max(θ × 净买入额, F × 新增币数)`——后项保证核心不变式
`Floor_Pool ≥ F × S_redeemable` 不被破坏。

> ⚠️ 若改用「逐点边际比」（供应 x 处取 `pf/P(x)`），等价于 `Floor_Pool += pf·dx`，
> 即现行 Req 4.7，**地板在数学上永远无法上涨**。

**生产步长为 1e5 枚**：相对 5e4 偏差 0.0959%（< 0.1%）。更粗步长偏差显著
（2e5 为 1.70%），不得用于出具数据。

## 参数推导链

自由参数 `m1, m2, b2, c0, x2, x3`，其余全部推导：

```
λ  = √(m1 / (m1 − m2))
x1 = x2 / λ
b1 = b2 − (m1 − m2)·x2
pf = m1·x1 + b1
ma = 2c0 / (x2 − x1)
k  = 2c0·m1 / ma
c1 = x1 + (x2 − x1)/2
```

Treasury invariant：`∫₀^x₃ P(x)dx = ∫₀^x₃ p₂(x)dx`，等价于 `x1 = x2/λ`（已代数证明并数值验证）。
