# SeedX contracts

This repository contains the reproducible contract source and test toolchain for
SeedX. The 2026-08-18 source is a predeployment candidate for the next Ethereum
Sepolia release:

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

The checked-in `deployments/sepolia.json` is historical evidence for the prior
2026-08-15 deployment. It is not a deployment record for the current source.
A new protocol version, source hash, addresses and integration config must be
generated only after the next deployment and chain verification.

## Clean verification

Use Node.js `20.20.2`:

```bash
nvm use
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
node scripts/check-release.js
```

`verify:sepolia` remains a read-only verifier and does not require a private
key, but the current source intentionally fails its historical source-hash
gate. Audit the old manifest only from its matching historical checkout; after
redeployment, regenerate the manifest before running the verifier here.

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

These changes are ABI-breaking and require a newly generated/deployed
ChunkedCurveTable plus new Rules, Project implementation, Platform and
PlatformMultisig deployments (and address-bound Adapter/Hook components in the
release architecture). Existing Project clones are unchanged.

`deployments/robinhood-testnet.json` records an earlier, different source
bundle. Its verification and handoff commands are historical and are not
release evidence for the current Sepolia source bundle or Robinhood mainnet. The
`check:robinhood-mainnet` command is an external-dependency preflight only.

See `docs/SeedX_Contract_Handoff_20260818.md` for the predeployment handoff and
`docs/SeedX_Sepolia_Testnet_Integration.md` for the deployment/integration gate.
