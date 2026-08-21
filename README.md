# SeedX Curve V2

This source tree is the **VERIFIED LIVE** Curve V2 release deployed to Ethereum
Sepolia. The canonical release is
`seedx_sepolia_20260821_22d71686`, deployment start block `11535261`, source
bundle hash
`0x22d7168618d2674546aeae149eaec03055cb3fdfa13830ddafacd3a03f8c2a92`.
[`deployments/sepolia.json`](deployments/sepolia.json) is the authoritative
deployment and acceptance record.

The authoritative contract handoff is
[`docs/SeedX_Curve_V2_Contract_Handoff_20260821.md`](docs/SeedX_Curve_V2_Contract_Handoff_20260821.md).

## Verified Sepolia deployment

| Contract | Address |
| --- | --- |
| USDGTest (6 decimals) | `0xF3132573De630EB84F4f7C3939AC8Bd08Fd97a89` |
| CurveTableRegistry | `0x1Fb6159cce1fa86CE20e2e19B13c8f8239677817` |
| CurveTable | `0x09dD927bCc5D3100EcB3C5c7F8d5239F18C471fe` |
| SeedXProjectRules | `0xF7ac2f9F69c18568635186CD98a74d8Aa6B8ca8e` |
| SeedXProject implementation | `0x1E7E7124bf46b5e74f8E0A2E90254EA0769DbD82` |
| PlatformMultisig | `0x0fC7f12fC5aFCe2C0663dbBE6FE80FAFFA64D16B` |
| SeedXPlatform | `0x633a8B7668370dC2444162435C58C1534E488943` |
| Uniswap V4 graduation adapter | `0x315F2BbabF85C4eaE0DD70275f95F35738d4F025` |
| SeedX Uniswap V4 hook | `0x71409d176a73CED181B4ef2668ea727ca615A200` |

Curve commitments for this 6-decimal stable-token deployment are
`paramsHash=0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a`
and
`pointsHash=0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62`.
The repository verifier passed all source/runtime/curve/state checks and
verified 53 critical transaction receipts. Live Curve V2, economic-policy, and
official-Uniswap-V4 graduation acceptance are all recorded as verified in the
manifest.

## Curve V2 release boundary

- curve model `seedx-derived-endpoint-normalized-tanh-v2`;
- `P(x3) = 5 * F_open`, with `x2` derived from the AVM shape/treasury chain
  instead of hardcoded to `2 * x1`;
- finalized, Registry-bound production CurveTable with exactly 513 points;
- stable-token precision restricted to 6–18 decimals so the V2 shoulder and
  `floorAllocationBps=3482` remain reproducible;
- `floorAllocationBps` derived from the actual table with deterministic
  round-half-up, exactly `3482` for the canonical V2 table;
- full-supply plus pledge-receivable solvency invariants;
- removal of the former supply-proportional, unbounded invariant dust allowance;
- default floor-ratchet threshold `200 bps` (2%), governance `paramId=12`;
- no cash-denominated or pre-trade-supply-percentage buy/sell/pledge cap;
- exact `nodeCount * nodePrice == 30,000 * stableUnit` creation rule and the
  existing Tier min/default/max plus `maxNodesPerAddress` controls.

Post-sell integer-price/tick rounding has one explicit reconciliation path. If
`floorPool > reserveCash`, it must independently prove that cash plus pledge
receivables cover both the post-sell full-curve liability and, after replacing
`floorPool` with `reserveCash`, the full-supply floor commitment. Only then may
it reclassify the excess from floor accounting to market accounting, set
`floorPool = reserveCash`, and emit `FloorPoolReconciled`. A failed proof reverts.
The committed state still enforces `floorPool <= reserveCash`; no numerical dust
tolerance is part of the invariant.

`floorAllocationBps=3482` is the curve-side allocation of net curve cash. It is
separate from the fee and profit-tax split, whose floor share is fixed at
`6000 bps`.

## Economic policy

`platformAdmin` configures each Tier's buy fee, sell fee, and profit tax. The
fallback defaults are 3%, 5%, and 20%. A Tier policy update increments the Tier
version and affects only Projects created afterwards; existing Projects keep
the values copied at creation.

For both fees and profit tax:

```text
floor    = 6000 bps (fixed)
platform = 1000 bps (fixed)
node + issuer = 3000 bps
```

Creators submit only node/issuer values. `0/0` selects the `2000/1000` default;
every other pair must sum exactly to `3000`. Governance can change only the
issuer value through `paramId=5` (fee) or `paramId=8` (tax), with the node value
derived as `3000 - issuer`. IDs `1-4`, `6`, `7`, and `9` are disabled; IDs
`10-12` retain their LP/ratchet roles. The default graduated LP split is
`5000/2500/2500` (node/creator/platform).

## ABI integration warning

`SeedXPlatform.CreateProjectParams` is ABI-breaking. It no longer contains the
three trade/tax rates or the fixed floor/platform split fields. It contains only
the fee/tax node and issuer values for economic allocation. Integrators must use
the final ABI exported from the same source bundle and must also add:

- `setTierEconomicPolicy`, `tierEconomicPolicy`, and
  `TierEconomicPolicyUpdated`;
- Project getters `floorAllocationBps`, `ratchetThresholdBps`, and
  `totalPledgeDebt`;
- ratchet events `FloorRatchetSkipped` and `RatchetThresholdUpdated`;
- reconciliation event `FloorPoolReconciled`;
- the revised governance ID allowlist and full-supply accounting displays.

Exact tuple order, events, getters, frontend/backend actions, and live manifest
values are documented in the Curve V2 handoff above.

## Local release checks

Use the repository Node version (release baseline Node.js `20.20.2`):

```bash
nvm use
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
node scripts/check-release.js
```

The live release was additionally checked through the deployment, lifecycle,
independent verifier, and handoff commands from this same source bundle:

```bash
npm run deploy:sepolia
npm run verify:sepolia
npm run handoff:sepolia
```

`npm run verify:sepolia` passed against the public manifest and 53 critical
transaction receipts. A delivered handoff ZIP must still be checked against the
SHA-256 printed by its own build output; that package checksum is not a protocol
manifest field.

## Integration source

Use only this release's manifest, generated integration config, exported ABI,
and Curve V2 handoff for current Sepolia integration. Archived packages are not
current address or ABI sources.
