# SeedX Curve V2

This branch is the **PREDEPLOYMENT** Curve V2 release candidate. It is not a
verified live Sepolia release yet. Do not reuse the 2026-08-18 addresses,
commitments, source hash, start block, transaction evidence, or verifier result
for this source tree. The final deployment manifest will become the only source
of those values after deployment and independent verification.

The authoritative predeployment handoff is
[`docs/SeedX_Curve_V2_Contract_Handoff_20260821.md`](docs/SeedX_Curve_V2_Contract_Handoff_20260821.md).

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

Exact tuple order, events, getters, frontend/backend actions, and manifest
placeholders are documented in the Curve V2 handoff above.

## Local release checks

Use the repository Node version (release baseline Node.js `20.20.2`):

```bash
nvm use
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
node scripts/check-release.js
```

These commands are local evidence only. A live release additionally requires a
fresh Sepolia deployment, a completed Curve V2 manifest, real lifecycle
acceptance transactions, and the `verify:sepolia` implementation from this same
source bundle:

```bash
npm run deploy:sepolia
npm run verify:sepolia
npm run handoff:sepolia
```

Do not describe the release as `VERIFIED LIVE` until the manifest-backed checks
and clean-extraction handoff verification have passed. Deployment addresses,
hashes, blocks, receipts, and ZIP checksum remain manifest placeholders until
then.

## Historical release

The previous 2026-08-18 Sepolia handoff remains archived in the repository for
historical evidence only. It is intentionally excluded from Curve V2 delivery
packages and must not be used as an integration source.
