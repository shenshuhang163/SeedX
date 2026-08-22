# SeedX Curve V2

This source tree is the **VERIFIED LIVE** Curve V2 revenue-distribution release
deployed to Ethereum Sepolia. The canonical release is
`seedx_sepolia_20260822_b833ddc6`, deployment start block `11542947`, source
bundle hash
`0xb833ddc6cfc296fd432d2e4998a13720fdc31f579a6cf07e115fd5633b07fb44`.
[`deployments/sepolia.json`](deployments/sepolia.json) is the authoritative
deployment and acceptance record.

The authoritative contract handoff is
[`docs/SeedX_Curve_V2_Contract_Handoff_20260821.md`](docs/SeedX_Curve_V2_Contract_Handoff_20260821.md).

## Verified Sepolia deployment

| Contract | Address |
| --- | --- |
| USDGTest (6 decimals) | `0x657C6BDb1490A8dC539b2fE84654D3909349C5fb` |
| CurveTableRegistry | `0xFC77777992194FCDD6451b5FA86768F996F7F32E` |
| CurveTable | `0x620770Db8337a4c1C28207a34B2D7b1B5B9ABfF7` |
| SeedXProjectRules | `0xBbB006Fd612123462C5FcA23332Fa4aA86E859DE` |
| SeedXProject implementation | `0xEd433736C100885B17190ee8f05D688881e676cD` |
| PlatformMultisig | `0x2D3CB06C1F2eaEE4DA392c5556B24a14aC369EfD` |
| SeedXPlatform | `0x97582fA475D443D5aB3235CEE362506c131c46dd` |
| Uniswap V4 graduation adapter | `0xc2576A8f90EF9beD3F5D799Af352dCB6682d493E` |
| SeedX Uniswap V4 hook | `0x0329be267e9Cda55E98Bf693A2A6689ab6eb6200` |
| Demo node-sale Project (SXSN) | `0x42E367BD0Ec6ace060d7C3ACC89CD7eb8794b03E` |
| Demo graduated Project (SXSG) | `0x124F5154c8428428777498A97404cC2DCC3B814c` |
| Demo revenue Project (SXSR) | `0x61d7FecBED6E34fbFB95BF0fB6E03D7Fe65657Bd` |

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

`npm run verify:sepolia` passed against the public manifest and 54 critical
transaction receipts. It also checked that non-admin economic/distribution
updates and a creator split whose pair does not total 3000 bps revert. A
delivered handoff ZIP must still be checked against the SHA-256 printed by its
own build output; that checksum is not a protocol manifest field.

## Integration source

Use only this release's manifest, generated integration config, exported ABI,
and handoff. Archived packages are not current address or ABI sources.
