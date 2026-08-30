# SeedX Caller-Neutral Contract Release — 2026-08-30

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
- any independent application preflight that rejects non-empty account code must be removed before the browser path is compatible;
- EOA and EIP-7702 ECDSA signatures retain their existing application behavior;
- contract-account off-chain signatures require an ERC-1271-aware application flow where a signed-message feature is used.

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

The final Sepolia handoff records the authoritative addresses and transaction evidence in:

- `deployments/sepolia.json`
- `config/sepolia-integration.json`
- `README.md`

The deployment record contains `verification.callerCompatibility` and `transactions.callerCompatibility` evidence for ordinary EOA, EIP-7702 delegated and deployed-contract callers.

## Acceptance gates

- Full Hardhat test suite passes.
- The release runtime and initcode size gates pass.
- A reentrant Alt Token cannot create a nested subscription or oversell the final node.
- Failed subscription execution does not retain the mutex.
- Completed sequential subscription calls remain valid.
- Platform and Project exported ABI schemas remain byte-for-byte compatible with the preceding release.
- Fresh Sepolia contracts match the local source-bundle hash and runtime bytecode.
- Sepolia receipts and receipt-block code evidence identify each tested caller category.
