# SeedX Curve V2

This source tree is the **PREDEPLOYMENT** Curve V2 revenue-distribution update.
It adds administrator-controlled Tier distribution policy and restores Project
governance over the four fee/profit-tax shares. No Sepolia address, deployment
start block, source bundle hash, or live-acceptance result is assigned to this
source revision yet. The previous verified release
`seedx_sepolia_20260821_22d71686` is only the deployment baseline and must not be
presented as the deployment record for this revision.

The authoritative contract handoff is
[`docs/SeedX_Curve_V2_Contract_Handoff_20260821.md`](docs/SeedX_Curve_V2_Contract_Handoff_20260821.md).

## Previous verified Sepolia baseline

The following addresses belong to the previous `20260821` release. They remain
listed only for baseline comparison and are superseded as integration targets
as soon as this predeployment revision is released.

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
separate from the fee and profit-tax split, whose default Tier floor share is
`6000 bps` and is administrator-configurable for future Projects.

## Economic policy

`platformAdmin` configures two independent policies for each Tier:

- `TierEconomicPolicy`: buy fee, sell fee, and profit tax, with fallback
  defaults 3%, 5%, and 20%;
- `TierDistributionPolicy`: floor, node, issuer, and platform shares, with
  fallback default `6000/2000/1000/1000` bps.

Both setters increment the Tier version and affect only Projects created
afterwards. Existing Projects keep the values copied at creation. The same Tier
distribution is copied into the new Project's initial fee split and initial
profit-tax split.

The legacy public constants named `FIXED_FLOOR_BPS` and `FIXED_PLATFORM_BPS`
remain for ABI compatibility. They now describe only the fallback defaults;
read `tierDistributionPolicy(scaleTier)` for the effective Tier values.

For both fees and profit tax, the fallback is:

```text
floor    = 6000 bps
node     = 2000 bps
issuer   = 1000 bps
platform = 1000 bps
total    = 10000 bps
```

The four legacy create fields remain in the tuple only as a compatibility and
slippage acknowledgement. For each of fee and tax, `node/issuer=0/0` accepts
the current Tier distribution; any non-zero pair must exactly equal its current
Tier node/issuer values. The creator cannot set the actual distribution.

Project governance can later adjust fee shares independently through parameter
IDs `4/5/6` (floor/issuer/platform) and profit-tax shares through IDs `7/8/9`.
Node is always the remainder to 10,000 bps. Both the directly changed share and
the derived node share must stay within the existing 20% per-proposal movement
limit. IDs `1-3` remain disabled; IDs `10-12` retain their LP/ratchet roles. At
the fallback default, the graduated LP split remains `5000/2500/2500`
(node/creator/platform).

## ABI integration warning

Relative to the previous Curve V2 release,
`SeedXPlatform.CreateProjectParams` keeps the same 16-field tuple and selector.
Its four fee/tax node/issuer fields are now acknowledgements, not creator-owned
configuration. The Platform ABI changes additively, so replacing contract
addresses alone is not sufficient for administration, event indexing, or the
expanded governance UI. Integrators must use the final ABI exported from the
same source bundle and add:

- `setTierEconomicPolicy`, `tierEconomicPolicy`, and
  `TierEconomicPolicyUpdated`;
- `setTierDistributionPolicy`, `tierDistributionPolicy`, and
  `TierDistributionPolicyUpdated`;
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

Before this revision can be marked live, run the deployment, lifecycle,
independent verifier, and handoff commands from this same source bundle:

```bash
npm run deploy:sepolia
npm run verify:sepolia
npm run handoff:sepolia
```

Do not carry the previous verifier result into this revision. The new verifier
must pass against the new public manifest and all critical receipts recorded in
it. A delivered handoff ZIP must still be checked against the SHA-256 printed by
its own build output; that package checksum is not a protocol manifest field.

## Integration source

This revision is predeployment. Do not use the previous address table as the
integration target for the new distribution behavior. After deployment, use
only the new manifest, generated integration config, exported ABI, and handoff
from the same source bundle; archived packages are not current address or ABI
sources.
