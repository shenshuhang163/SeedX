# SeedX Curve V2

This source tree is the **VERIFIED LIVE** caller-neutral Curve V2 release
deployed to Ethereum Sepolia. The canonical release is
`seedx_sepolia_20260830_ba689b51`, deployment start block `11596234`, source
bundle hash
`0xba689b51bb3ba62733b01c8a1c84012f810da325d42b822709e5b681b35754b7`.
[`deployments/sepolia.json`](deployments/sepolia.json) is the authoritative
deployment and acceptance record.

The authoritative contract and integration handoff is
[`docs/SeedX_Caller_Neutral_Contract_Release_20260830.md`](docs/SeedX_Caller_Neutral_Contract_Release_20260830.md).

## Verified Sepolia deployment

| Contract | Address |
| --- | --- |
| USDGTest (6 decimals) | `0xCC1BfB530bAD08Efd64EA7ccC12C44580D2090A9` |
| CurveTableRegistry | `0x0AaCE833Af34453F2cF791e765b6DD2FB5d1A3fA` |
| CurveTable | `0xe99f3BB3918b85220e340A798AF1fe2Bc0B79F95` |
| SeedXProjectRules | `0x308CAf5a29c9064C7838F18D4Ffbf40Dd44653De` |
| SeedXProject implementation | `0x4E09C1141D2fC7C217778Ea68bBc025c1Bc62907` |
| PlatformMultisig | `0xEaF4aa2f3471A09D0d2Dc0C68f408D5e8df1c236` |
| SeedXPlatform | `0x508e3706295f8460bfe2C32c90F20EaF5ebbDB6E` |
| Uniswap V4 graduation adapter | `0xe566A403dA1baeaeE1e478627c1F99334136F17e` |
| SeedX Uniswap V4 hook | `0xAa161c3a3Dba4637Be9f5B416F5B28B792B1e200` |
| Demo node-sale Project (SXSN) | `0x9555226Cd06BA3E86211D1bDD4bB51249135f704` |
| Demo graduated Project (SXSG) | `0xB26a85565d490A3ec07f07836b7160a25F30FdFc` |
| Demo revenue Project (SXSR) | `0x5b2aa00eC015590359E000766085F8fF67964433` |
| Graduated pool / protocol NFT | `0x93d8c72b7df3e76f4b4e86327359e8e7caeed8e4105b69ab70a63cab82f91186` / `38607` |

Curve commitments for this 6-decimal stable-token deployment are
`paramsHash=0x102335be17b7d858ac7ba948e81751a9060c45666768f490fc6d1b8ec298504a`
and
`pointsHash=0x74299c5917e64e1058f84b98cc21ab423159cb0b6744df58b3bfdf654e989c62`.
The repository verifier passed the source/runtime/curve/state checks. The
manifest additionally records 18 confirmed business receipts covering
`createProject`, `subscribeNode`, `buy`, `sell`, `pledgeBuy`, and `lockNode`
for an ordinary EOA, an EIP-7702 delegated account, and a deployed contract.
This is contract-layer evidence, not a claim that the SeedX application already
supports Safe or every smart-wallet signing flow.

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
- `TierDistributionPolicy`: floor, node, issuer, and platform defaults, with
  fallback `6000/2000/1000/1000` bps. An administrator-set policy must keep
  `floor+platform=7000` and `node+issuer=3000`.

Both setters increment the Tier version and affect only Projects created
afterwards. Existing Projects keep the values copied at creation. Tier
floor/platform are copied into both initial splits. The creator independently
chooses the fee and tax node/issuer pairs, each totaling 3000 bps, or uses
`0/0` to select the Tier defaults. The live Tier is version `3`: scale configuration `1`,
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

The four create fields are active creator inputs without changing the existing
tuple. For each of fee and tax, `node/issuer=0/0` selects the current Tier
defaults; otherwise the pair must total exactly `3000` bps. Floor and platform
always come from the current administrator Tier policy. A custom fee pair must
also preserve the existing graduated-LP safety rule (normalized
creator+platform at least 10%); a custom tax pair is subject only to the 3000
bps sum because it does not derive the graduated LP split.

Project governance can later adjust fee shares independently through parameter
IDs `4/5/6` (floor/issuer/platform) and profit-tax shares through IDs `7/8/9`.
Node is always the remainder to 10,000 bps. Both the directly changed share and
the derived node share must stay within the existing 20% per-proposal movement
limit. IDs `1-3` remain disabled; IDs `10-12` retain their LP/ratchet roles. At
the fallback default, the graduated LP split remains `5000/2500/2500`
(node/creator/platform).

## ABI integration warning

Relative to the immediately preceding Curve V2 release,
`SeedXPlatform.CreateProjectParams` keeps the same 16-field tuple and selector,
and the complete ABI schema/selectors are unchanged. Its four fee/tax
node/issuer fields now accept creator-selected pairs. Existing integrations do
not need a type/schema migration, but must replace all deployment addresses and
generated configuration and update creation-form validation/semantics. The
packaged ABI remains the authoritative copy and includes:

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

`npm run verify:sepolia` passed against the public manifest. The separate
caller-compatibility record verifies all 18 caller-neutral business receipts.
The verifier also checked that non-admin economic/distribution
updates and a creator split whose pair does not total 3000 bps revert. A
delivered handoff ZIP must still be checked against the SHA-256 printed by its
own build output; that checksum is not a protocol manifest field.

## Integration source

Use only this release's manifest, generated integration config, exported ABI,
and handoff. Archived packages are not current address or ABI sources.
