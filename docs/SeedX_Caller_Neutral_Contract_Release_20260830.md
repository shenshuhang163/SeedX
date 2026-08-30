# SeedX Caller-Neutral Contract Release — 2026-08-30

> **VERIFIED LIVE / ETHEREUM SEPOLIA**
>
> Protocol `seedx_sepolia_20260830_ba689b51` · deployment start block `11596234` · source bundle `0xba689b51bb3ba62733b01c8a1c84012f810da325d42b822709e5b681b35754b7`.
>
> [`deployments/sepolia.json`](../deployments/sepolia.json) is the authoritative address, receipt, code-at-receipt-block, and final-state record.

## Scope

This release changes contracts only. It removes caller-type filtering from the SeedX Platform and Project entry points without changing trading formulas, lifecycle rules, permissions, fee distribution or account balances.

The affected entry points are:

- `SeedXPlatform.createProject`
- `SeedXProject.subscribeNode`
- `SeedXProject.buy`
- `SeedXProject.sell`
- `SeedXProject.pledgeBuy`
- `SeedXProject.lockNode`

None of these functions rejects a caller because of `tx.origin`, `address.code.length`, EIP-7702 delegation code or contract-account status. The exact `msg.sender` remains the issuer, position owner, node owner and accounting identity used by the protocol.

## Compatibility boundary

The on-chain path accepts ordinary EOAs, EIP-7702 delegated accounts and contract accounts. This does not by itself guarantee that an application supports every smart-wallet interaction:

- the frontend and backend are not modified by this contract release;
- the current application still has an EOA-only preflight; its `eth_getCode` / `contract_wallet_not_allowed` logic and corresponding error copy must be changed before the browser path inherits the new contract behavior;
- EOA and EIP-7702 ECDSA signatures retain their existing application behavior;
- contract-account off-chain signatures require an ERC-1271-aware application flow where a signed-message feature is used.

This release does **not** claim Safe application support. Safe connection, proposal/approval UX, batched execution, and ERC-1271 login or announcement signatures remain separate frontend/backend work. A Safe or other account contract can call the contracts on chain, but the protocol records the exact `msg.sender`, not its owner EOA or transaction submitter. Balances, allowances, issuer rights, nodes, positions, rewards, governance, points, referrals, and team attribution must all use that same account address.

The legacy `ContractCaller()` custom error remains in the Platform ABI only to preserve the preceding ABI schema. No caller-type path throws it.

## Node-subscription callback boundary

`subscribeNode` uses a function-local reentrancy mutex. It exists because the Project calls the issuer-supplied Alt Token during subscription; without the mutex, that token can callback into `subscribeNode` before the first subscription updates its accounting and create duplicate subscription effects at the sale boundary.

The mutex:

- does not inspect or distinguish caller types;
- affects only nested, unfinished `subscribeNode` execution;
- rolls back atomically when a subscription fails;
- permits completed sequential subscriptions, including two calls issued by one contract in a single outer transaction;
- does not change `buy`, `sell`, `pledgeBuy`, `lockNode` or other lifecycle functions.

The immutable stable token configured by the Platform remains a trusted protocol dependency, consistent with the existing architecture.

## Deployment and integration

The Project implementation address is immutable inside each Platform deployment. This source change therefore requires a fresh SeedXProject implementation and fresh SeedXPlatform deployment. Projects created by an older Platform remain bound to the older implementation and keep the old caller behavior.

Platform and Project function selectors are unchanged. `createProject` remains `0xb64640a7`; packaged ABI files must still be used with the new deployment addresses and source-bundle hash.

### Authoritative addresses

| Item | Sepolia value |
| --- | --- |
| USDGTest | `0xCC1BfB530bAD08Efd64EA7ccC12C44580D2090A9` |
| SeedXProject implementation | `0x4E09C1141D2fC7C217778Ea68bBc025c1Bc62907` |
| PlatformMultisig | `0xEaF4aa2f3471A09D0d2Dc0C68f408D5e8df1c236` |
| SeedXPlatform | `0x508e3706295f8460bfe2C32c90F20EaF5ebbDB6E` |
| SXSN | `0x9555226Cd06BA3E86211D1bDD4bB51249135f704` |
| SXSG | `0xB26a85565d490A3ec07f07836b7160a25F30FdFc` |
| SXSR | `0x5b2aa00eC015590359E000766085F8fF67964433` |
| SXSG poolId | `0x93d8c72b7df3e76f4b4e86327359e8e7caeed8e4105b69ab70a63cab82f91186` |
| Protocol LP NFT tokenId | `38607` |

The final Sepolia handoff records the complete deployment and transaction evidence in:

- `deployments/sepolia.json`
- `config/sepolia-integration.json`
- `README.md`

## Live caller-compatibility evidence

The three verified actors are:

| Actor category | Protocol account | Execution evidence |
| --- | --- | --- |
| Ordinary EOA | `0x2916b0d1be1f9256120B06CBF47f0E81eA310C51` | zero code at every receipt block; temporary test key was neither printed nor persisted |
| EIP-7702 delegated account (UserC) | `0x2CF4E1a34c560E29158c654bEFb1F8D28E71529F` | 23-byte `0xef0100` delegation designator at every receipt block |
| Deployed `ContractCaller` | `0x1faE09B847E18B7B032Bb5ED63EDD980b12F9492` | called through `ContractCaller.callTarget`; controller/outer sender `0xbaa163BbE528F967BBc111902eEb0B4FA1F42c92` |

Each actor completed all six affected business methods. The following 18 confirmed receipts are independently re-read by `verification.callerCompatibility`; event actor fields and post-state identities equal the protocol account shown above.

| Method | EIP-7702 receipt | EOA receipt | Contract-account receipt |
| --- | --- | --- | --- |
| `createProject` | `0x72e4650ab9fa93fe69ae2adcb14d507da9bf9d319ffe4a79bbb9dbbdb588331c` | `0x3d082b4daf8fa2c439bdd627fb8f099e9f8c7c203198464ed6c9df73c948e52b` | `0x8519d3ad32ccce60ce8a29f39bec0451e09dd53a37a5b0ac0339aad71d9dc821` |
| `subscribeNode` | `0x98889115d08b8faf9594f1b0a5cbcdcd86911f6f81d1f195b75956617850d204` | `0x519b349b4d7a908d8e5fd3f6b662a369ce554b9bf6690c6cfc71177f419d75f3` | `0x3c8ee5b42407da03dbaa4ff65914a2d628b97102c21c0ad4be207c53682343b3` |
| `buy` | `0xff4074ca42906b04510d9899333343e7aed49cf80777483c818046772a4d8da0` | `0x844e7ceb31966bcbd53c3bb7330d1e7ea5b2327aefc0604fa214775b43747d83` | `0xa2fd81aae94c0b567aa479b66a4352518682eb508e0cbc2a49ad6114e1a8674f` |
| `sell` | `0xb0f68f0deb2a88a43956efd0b40dda52cdc2063399eae03db0208c489014ddb2` | `0x60eedc2e8fdfe01d0de41c71e2dcc2cf905d626fe1c9e444830c754bfa88c20f` | `0x8244b461d51114d5cd8b179724375db262156c630083ea6c2cb2739418221d64` |
| `pledgeBuy` | `0xb55b7a834e6e1f3894b28520a74bafad6df94a8aa64573cdae769ec94f505e4b` | `0x2778a2110073d41a2afb4da4fcdcdf6d9e673380f2d462aa2faa3cfd3f9801ee` | `0x56b6a77fb83df3c978592fb50783dce91cc30feb73e1c2da157b485d66fa145d` |
| `lockNode` | `0xf0b6d02435d8f12426a5e8b1abd168c8a9300e6e80db4b344a0957b76e44b126` | `0xc82aab01c798b4ed5acaf65556543a5321e4b830e9634dcbcfb1dbb0ca717e03` | `0xe066255de2194e006e4dc98a8daf334afac25f85a31bd84ec108f22e0fd4f57a` |

`businessTransactionCount=18`, `verifiedReceiptCount=18`, and the latest verified business receipt is at block `11596369`. Setup approvals, funding, and deployment transactions are recorded separately and are not included in the 18-business-transaction claim.

## Acceptance gates

- The full Hardhat suite and release runtime/initcode gates passed.
- Reentrant-Alt, failed-subscription rollback, and completed sequential-subscription tests passed.
- Platform and Project exported ABI schemas remain byte-for-byte compatible with the preceding release; the addresses and source hash changed.
- Fresh Sepolia contracts match the source-bundle hash and runtime bytecode recorded by the manifest.
- All 18 business receipts, their events, post-state, and receipt-block actor code were verified.
- The deployment is verified for contract-layer caller neutrality only; Safe application support is explicitly out of scope.
