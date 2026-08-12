# SeedX contracts

This repository contains the reproducible contract source and test toolchain for
the SeedX Ethereum Sepolia deployment:

- deployment-specific protocol version: `seedx_sepolia_20260812_<source-hash-prefix>`
- source bundle hash: recorded in `deployments/sepolia.json` after deployment
- Solidity `0.8.24`, `viaIR=true`, optimizer runs `0`, EVM `paris`
- six-decimal stable-token support
- stable-token precision discovered from the token contract (up to 18 decimals)
- Tier-configured single-trade and node-vesting limits
- high-precision lazy node fee/tax accounting
- Uniswap v4 graduation adapter and SeedX hook
- zero-cost transfer accounting for profit-tax calculation

The canonical public deployment record is
`deployments/sepolia.json`. Application integration values are generated in
`config/sepolia-integration.json`.

## Clean verification

Use Node.js `20.20.2`:

```bash
nvm use
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run build
node scripts/check-release.js
SEPOLIA_RPC=https://your-sepolia-rpc.example npm run verify:sepolia
```

`verify:sepolia` performs read-only checks against the deployed contracts and
does not require a private key.

The exact deployed lockfile has zero production dependency vulnerabilities
under `npm audit --omit=dev`. The aggregate `npm run check:release` command also
runs a full development-toolchain audit; its existing Hardhat transitive
findings are tracked separately from deployed contract-bytecode validation.

## Credentials

The Sepolia release private keys, mnemonics, deployment progress files and
handoff archives are deliberately excluded from this release and from the
keyless handoff ZIP. Live deployment and transaction scripts read separately
managed internal test-only credentials from
`deployments/sepolia-test-accounts.json`; that file is never packaged.

Never commit that file, publish an internal handoff archive, or reuse any
testnet account on mainnet.

## Scope

The deployment recorded in `deployments/sepolia.json` is validated on Ethereum
Sepolia against official Uniswap v4. It is not a Robinhood mainnet deployment
manifest or final production-parameter approval. Sepolia uses accelerated
test-only limits (`maxSingleTradeBps=10000`, which is the sentinel that disables
only the pre-supply percentage cap on its non-production/debug Tier, plus a
`120`-second cliff and `1200`-second total node vesting). The cash-denominated
single-buy bounds, balances, curve pricing, slippage, reserve and pledge
constraints remain active. Production-table Tiers remain capped at `500` bps.

`deployments/robinhood-testnet.json` records an earlier, different source
bundle. Its verification and handoff commands are historical and are not
release evidence for the current Sepolia source bundle or Robinhood mainnet. The
`check:robinhood-mainnet` command is an external-dependency preflight only.

See `docs/SeedX_Sepolia_Testnet_Integration.md` for the deployment and
integration boundary.
