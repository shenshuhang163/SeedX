# SeedX Curve V2

This source tree is the **VERIFIED LIVE** Curve V2 revenue-distribution release
deployed to Ethereum Sepolia. The canonical release is
`seedx_sepolia_20260822_d2e90b84`, deployment start block `11541453`, source
bundle hash
`0xd2e90b847b9edeee7322eef2e9a84958ae14ff39e11b63acf00757328e5c067f`.
[`deployments/sepolia.json`](deployments/sepolia.json) is the authoritative
deployment and acceptance record.

The authoritative contract handoff is
[`docs/SeedX_Curve_V2_Contract_Handoff_20260821.md`](docs/SeedX_Curve_V2_Contract_Handoff_20260821.md).

## Verified Sepolia deployment

| Contract | Address |
| --- | --- |
| USDGTest (6 decimals) | `0x8f2E997840c5B9D2a81441497551a15514EC7223` |
| CurveTableRegistry | `0x314D97828C0d17859412160DE226F3060D44C82f` |
| CurveTable | `0xf56e9E67730E46b4C61A464e63f47F24e8d1889F` |
| SeedXProjectRules | `0x7afF83Cc4C796944C1bFA70510069e1eC9d5083D` |
| SeedXProject implementation | `0x7151d7b6B61930D98E64593DE1FBdb14ED307448` |
| PlatformMultisig | `0x0e3Ea5C6002c4f12B76542031c3dc96B4e28877c` |
| SeedXPlatform | `0x996693F9EFD6AD6852A21E9D32fA5fc53cacB71c` |
| Uniswap V4 graduation adapter | `0x0092dD2Ee00ba9CbFd46d69c8748C87176f59b0B` |
| SeedX Uniswap V4 hook | `0x2234e364480d8a45324531f940F89064C07cE200` |
| Demo node-sale Project (SXSN) | `0x3Bc809887c1a208F7E7D507dfAc119519d3E0821` |
| Demo graduated Project (SXSG) | `0x411561Fe78C567AF8F8C6f812bc94C66dD9e86dB` |
| Demo revenue Project (SXSR) | `0x24d21599235BFD1b823ae908409294771dc4B4A8` |

Curve commitments for this 6-decimal stable-token deployment are
`paramsHash=0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a`
and
`pointsHash=0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62`.
The repository verifier passed all source/runtime/curve/state checks and
verified 54 critical transaction receipts. The manifest records Curve V2,
economic policy, distribution policy, official-Uniswap-V4 graduation, LP, and
aggregated platform-revenue acceptance as live and verified.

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
profit-tax split. The live Tier is version `3`: scale configuration `1`,
economic policy `2`, and distribution policy `3`.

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

Deployment, lifecycle, and independent verification completed from this source
bundle. Build the final handoff from the same revision after documentation is
finalized:

```bash
npm run deploy:sepolia
npm run verify:sepolia
npm run handoff:sepolia
```

`npm run verify:sepolia` passed against the public manifest and 54 critical
transaction receipts. It also checked that non-admin economic/distribution
updates and a mismatched issuer distribution acknowledgement revert. A
delivered handoff ZIP must still be checked against the SHA-256 printed by its
own build output; that checksum is not a protocol manifest field.

## Integration source

Use only this release's manifest, generated integration config, exported ABI,
and handoff. Archived packages are not current address or ABI sources.
