# SeedX contracts

This repository contains the reproducible contract source and test toolchain for
the SeedX Ethereum Sepolia deployment:

- protocol version: `seedx_sepolia_20260726_1a7f3ee7`
- source bundle hash:
  `0x1a7f3ee7fe7c7a2a37df3856636f1a48acb6243862044ab0a51f999f45993e6d`
- Solidity `0.8.24`, `viaIR=true`, optimizer runs `0`, EVM `paris`
- six-decimal stable-token support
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
internal handoff archives are deliberately excluded from this release. Live
deployment and transaction scripts read internal test-only credentials from
`deployments/sepolia-test-accounts.json`.

Never commit that file, publish an internal handoff archive, or reuse any
testnet account on mainnet.

## Scope

The `1a7f3ee7` release has been validated on Ethereum Sepolia against official
Uniswap v4. It is the source baseline for subsequent Robinhood Chain mainnet
deployment work; it is not a Robinhood mainnet deployment manifest or final
production-parameter approval.

`deployments/robinhood-testnet.json` records an earlier, different source
bundle. Its verification and handoff commands are historical and are not
release evidence for `1a7f3ee7` or Robinhood mainnet. The
`check:robinhood-mainnet` command is an external-dependency preflight only.

See `docs/SeedX_Sepolia_Testnet_Integration.md` for the deployment and
integration boundary.
