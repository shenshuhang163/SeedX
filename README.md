# SeedX contracts

This repository contains the reproducible contract source and test toolchain for
SeedX. The 2026-08-18 source is deployed and verified on Ethereum Sepolia as:

- protocol version `seedx_sepolia_20260818_8182b971`
- source bundle hash `0x8182b97160361636824803846fc3cd133b42c11819d556e2c1c561da2b2ca276`
- deployment start block `11514481`
- SeedXPlatform `0xaFC9Ac19E6591016e0dC774D0d3e0094de7337fE`
- PlatformMultisig `0x379BCE69A135cd63f9C6E58ff74f8c1FE52b20e2`
- SXSN `0x688702dEEf3f98Bd4D0C37AA2b1EAc8cBafA85e7`
- SXSG `0x477b2A400213677A19C692D6d34ebE74dDC3fAbA`
- SXSR `0x7A467958DBE810E6Cf4d7310Ba0fA864153e4d52`

The release includes:

- production-v1 absolute 513-point curve with deterministic commitments
- no cash-denominated or supply-percentage buy/sell/pledge transaction cap
- exact `nodeCount * nodePrice == 30,000 stable` project creation rule
- per-project `maxNodesPerAddress` node-subscription limit
- PlatformMultisig aggregate platform-revenue claims for up to 32 projects
- optimized, wei-equivalent curve inversion for large transactions
- Solidity `0.8.24`, `viaIR=true`, optimizer runs `0`, EVM `paris`
- stable-token precision discovered from the token contract (up to 18 decimals)
- Tier-configured node-sale and node-vesting periods
- high-precision lazy node fee/tax accounting
- Uniswap v4 graduation adapter and SeedX hook
- zero-cost transfer accounting for profit-tax calculation

The checked-in `deployments/sepolia.json` and
`config/sepolia-integration.json` are the public source of truth for this
release. The read-only verifier revalidated 46 critical transaction receipts
and events spanning blocks `11514481` through `11514586`.

Live acceptance included ordinary 1,000 USDGTest buys on both SXSG and SXSR,
one multisig self-call batch that collected both projects' platform fees, a
150%-of-prior-Supply pledge buy using a successful 12,000,000 Gas static call
and transaction (`7,514,707` estimate, `7,245,464` receipt Gas), an
issuer-triggered graduation at block `11514564`, and permissionless execution
by a different account at block `11514566` after notice expiry.

## Clean verification

Use Node.js `20.20.2`:

```bash
nvm use
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
node scripts/check-release.js
```

`verify:sepolia` is a read-only verifier and does not require a private key. It
checks current source/deployment identity, bytecode and dependency integrity,
curve commitments, project configuration, historical receipts/events and the
graduation invariants recorded in the manifest.

The exact deployed lockfile has zero production dependency vulnerabilities
under `npm audit --omit=dev`. The aggregate `npm run check:release` command also
runs a full development-toolchain audit; its existing Hardhat transitive
findings are tracked separately from deployed contract-bytecode validation.

## Credentials

Sepolia private keys, mnemonics and deployment progress files are deliberately
excluded from the repository and keyless handoff ZIP. Live deployment and
transaction scripts read separately managed internal test-only credentials;
those files are never packaged.

Never commit credential files, publish an internal handoff archive, or reuse
any testnet account on mainnet.

## Scope

The current source removes the maximum buy amount and supply-percentage trade
cap from both test and production behavior. Balance, allowance, lifecycle,
`minSingleBuy`, curve pricing, slippage, reserve and pledge-safety constraints
remain active. Curve inversion now traverses curve segments once and only
binary-searches inside the final segment/tail, preserving wei-exact outputs
while keeping covered large transactions below the target-chain transaction gas
cap.

Project creation requires the selected Tier bounds and the exact stable-token
integer equality `nodeCount * nodePrice == 30,000 * stableUnit`.
`maxNodesPerAddress` is supplied at creation, must be in `[1, nodeCount]`, and is
frozen in the Project. Platform revenue remains accounted per Project, while
the PlatformMultisig can claim fees/taxes from up to 32 projects in one approved
self-call batch with per-action failure isolation.

These ABI-breaking changes were deployed with a newly generated
ChunkedCurveTable plus new Rules, Project implementation, Platform and
PlatformMultisig deployments and address-bound Adapter/Hook components.
Existing Project clones remain unchanged.

`deployments/robinhood-testnet.json` records an earlier, different source
bundle. Its verification and handoff commands are historical and are not
release evidence for the current Sepolia source bundle or Robinhood mainnet. The
`check:robinhood-mainnet` command is an external-dependency preflight only.

See `docs/SeedX_Contract_Handoff_20260818.md` for the verified live handoff and
`docs/SeedX_Sepolia_Testnet_Integration.md` for the current integration
addresses and acceptance evidence.
