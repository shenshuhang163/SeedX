const { standardProductionCurve, standardProductionParamsHash } = require("./curve");

const EXPECTED_CHAIN_ID = 4663n;
const TIER_NAME = "robinhood-uniswap-v4-production";
const CURVE_MODEL = "seedx-derived-endpoint-normalized-tanh-v2";
const CURVE_POINT_COUNT = 513;
const TOKEN_UNIT = 10n ** 18n;
const STABLE_UNIT = 10n ** 6n;
const HOOK_FLAGS = 0x2200n;
const ALL_HOOK_MASK = (1n << 14n) - 1n;
const EIP1967_IMPLEMENTATION_SLOT =
  "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";

const EXTERNAL_CODE_HASHES = Object.freeze({
  usdG: "0x864cc9ad53b338b82da1f7cab85ab0b3d5c8861acb422b6fec63cf36234f36a6",
  usdGImplementation:
    "0x3a551ac5c744af57e68a1d1431ac403c0f516ffd7d224a75746aee11fc4f3baf",
  poolManager: "0xbd3881180b547f5fe817545743cfb4343e96b1bc6640dcd70c106b0066e95626",
  positionManager:
    "0xc873e135dc9aaec88489cfbad146b4cb49d6a32e0d80326377784b7ba17670b2",
  permit2: "0x5208783f52488f7d3493e5e38311ab707c1d75457fe472a19b0b4d57d66a7fca",
  stateView: "0x7d9c591e0956fd89d98feb4ffcfe8bf1f7a62bd485edd979fa21d104b49878a6",
  quoter: "0xd707b1da8cb165e5ea35a3b4450d971eb562ec171e23492aa117036b78a868f6",
  universalRouter:
    "0x2ce6aaaf9f4151f5e1cbf774668772f17f532ae11b15e9284fd0a072a8b0fbde",
  weth: "0x5706be52f64875fee65a2cec0d80e47a23d8793cbe85d214b48445e2d05f5353"
});

function fail(message) {
  throw new Error(message);
}

function equalHash(left, right) {
  return String(left || "").toLowerCase() === String(right || "").toLowerCase();
}

function sameAddress(ethers, left, right) {
  try {
    return ethers.getAddress(left) === ethers.getAddress(right);
  } catch {
    return false;
  }
}

function requireAddress(ethers, value, label) {
  try {
    return ethers.getAddress(value);
  } catch {
    fail(`${label} is not a valid address`);
  }
}

function requireHash(value, label) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(value || ""))) {
    fail(`${label} is not bytes32`);
  }
  return value.toLowerCase();
}

function assertAddress(ethers, actual, expected, label) {
  if (!sameAddress(ethers, actual, expected)) {
    fail(`${label} address mismatch`);
  }
}

function assertBigInt(actual, expected, label) {
  let actualInteger;
  let expectedInteger;
  try {
    actualInteger = BigInt(actual);
    expectedInteger = BigInt(expected);
  } catch {
    fail(`${label} is not an integer`);
  }
  if (actualInteger !== expectedInteger) {
    fail(`${label} mismatch: expected ${expected}, got ${actual}`);
  }
}

function assertHash(actual, expected, label) {
  if (!equalHash(actual, expected)) fail(`${label} hash mismatch`);
}

function verifyBuildCommitments(manifest, expected) {
  for (const field of ["sourceBundleHash", "releaseToolingHash", "configCommitment"]) {
    requireHash(manifest.build?.[field], `build.${field}`);
    requireHash(expected?.[field], `expected.${field}`);
    assertHash(manifest.build[field], expected[field], `build.${field}`);
  }
  return {
    sourceBundleHash: manifest.build.sourceBundleHash.toLowerCase(),
    releaseToolingHash: manifest.build.releaseToolingHash.toLowerCase(),
    configCommitment: manifest.build.configCommitment.toLowerCase(),
    gitCommit: manifest.build.gitCommit
  };
}

function canonicalMainnetCurve(ethers) {
  const curve = standardProductionCurve(TOKEN_UNIT, STABLE_UNIT);
  if (
    curve.supplies.length !== CURVE_POINT_COUNT ||
    curve.prices.length !== CURVE_POINT_COUNT ||
    curve.supplies[0] !== 0n ||
    curve.supplies[1] !== curve.params.x1 ||
    curve.supplies[CURVE_POINT_COUNT - 2] !== curve.params.x2 ||
    curve.supplies[CURVE_POINT_COUNT - 1] !== curve.params.sRef ||
    curve.prices[0] !== curve.params.fOpen ||
    curve.prices[1] !== curve.params.fOpen ||
    curve.prices[CURVE_POINT_COUNT - 1] !== curve.params.pRef
  ) {
    fail("Canonical Robinhood mainnet curve is invalid");
  }
  const paramsHash = standardProductionParamsHash(ethers, curve.params);
  const pointsHash = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256[]", "uint256[]"],
      [curve.supplies, curve.prices]
    )
  );
  return { ...curve, paramsHash, pointsHash };
}

function linkedRuntime(artifact, libraries = {}) {
  const bytes = artifact.deployedBytecode.slice(2).split("");
  for (const [source, names] of Object.entries(artifact.deployedLinkReferences || {})) {
    for (const [name, references] of Object.entries(names)) {
      const address = libraries[`${source}:${name}`] || libraries[name];
      if (!address) fail(`Missing linked library ${source}:${name}`);
      const value = String(address).toLowerCase().replace(/^0x/, "");
      if (!/^[0-9a-f]{40}$/.test(value)) fail(`Invalid linked library ${source}:${name}`);
      for (const reference of references) {
        bytes.splice(reference.start * 2, reference.length * 2, ...value);
      }
    }
  }
  const runtime = `0x${bytes.join("")}`;
  if (!/^0x[0-9a-fA-F]*$/.test(runtime)) {
    fail(`Unresolved link reference in ${artifact.contractName}`);
  }
  return runtime;
}

function maskRuntime(runtime, ranges) {
  const bytes = runtime.slice(2).match(/.{2}/g) || [];
  for (const { start, length } of ranges) {
    if (start < 0 || length < 1 || start + length > bytes.length) {
      fail("Immutable range is outside runtime bytecode");
    }
    for (let index = start; index < start + length; index += 1) bytes[index] = "00";
  }
  return `0x${bytes.join("")}`;
}

async function immutableReferences(hre, artifact) {
  const buildInfo = await hre.artifacts.getBuildInfo(
    `${artifact.sourceName}:${artifact.contractName}`
  );
  if (!buildInfo) fail(`Missing build info for ${artifact.contractName}`);
  return (
    buildInfo.output.contracts[artifact.sourceName][artifact.contractName].evm.deployedBytecode
      .immutableReferences || {}
  );
}

function runtimeWord(runtime, start, length) {
  return `0x${runtime.slice(2 + start * 2, 2 + (start + length) * 2)}`;
}

async function verifyRuntimeArtifact({
  hre,
  provider,
  ethers,
  label,
  address,
  artifactName,
  libraries = {},
  requireLibrarySelfAddress = false,
  blockTag
}) {
  const normalizedAddress = requireAddress(ethers, address, label);
  const artifact = await hre.artifacts.readArtifact(artifactName);
  const expected = linkedRuntime(artifact, libraries);
  const actual = await provider.getCode(normalizedAddress, blockTag);
  if (actual === "0x") fail(`${label} has no runtime code`);
  if (actual.length !== expected.length) fail(`${label} runtime length mismatch`);

  const references = await immutableReferences(hre, artifact);
  if (requireLibrarySelfAddress) {
    const selfRanges = references.library_deploy_address || [];
    if (selfRanges.length === 0) fail(`${label} library self-address immutable is missing`);
    const expectedWord = ethers.zeroPadValue(normalizedAddress, 32).toLowerCase();
    for (const range of selfRanges) {
      if (range.length !== 32 || runtimeWord(actual, range.start, range.length).toLowerCase() !== expectedWord) {
        fail(`${label} library self-address immutable mismatch`);
      }
    }
  }

  const ranges = Object.values(references).flat();
  const expectedComparable = maskRuntime(expected, ranges);
  const actualComparable = maskRuntime(actual, ranges);
  if (actualComparable.toLowerCase() !== expectedComparable.toLowerCase()) {
    fail(`${label} runtime bytecode mismatch`);
  }

  return {
    address: normalizedAddress,
    runtimeBytes: (actual.length - 2) / 2,
    immutableSlotsMasked: ranges.length,
    codeHash: ethers.keccak256(actual),
    comparableHash: ethers.keccak256(actualComparable)
  };
}

function implementationAddressFromStorage(ethers, storageValue) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(storageValue || ""))) {
    fail("USDG EIP-1967 implementation storage is invalid");
  }
  const address = `0x${storageValue.slice(-40)}`;
  if (BigInt(address) === 0n) fail("USDG EIP-1967 implementation is zero");
  return ethers.getAddress(address);
}

function transactionRecords(value, path = "transactions", output = []) {
  if (!value || typeof value !== "object") return output;
  if (Array.isArray(value)) {
    value.forEach((item, index) => transactionRecords(item, `${path}[${index}]`, output));
    return output;
  }
  if (typeof value.txHash === "string") {
    output.push({ path, record: value });
    return output;
  }
  for (const [key, child] of Object.entries(value)) {
    transactionRecords(child, `${path}.${key}`, output);
  }
  return output;
}

function verifyRecordedGasCommitment(ethers, record, transaction, receipt, path, executionMode) {
  const gas = record.gas || {};
  const values = {};
  for (const field of [
    "rpcEstimate",
    "nitroGasEstimate",
    "gasEstimate",
    "gasEstimateForL1",
    "baseFee",
    "l1BaseFeeEstimate",
    "limit"
  ]) {
    if (!/^[0-9]+$/.test(gas[field] || "")) fail(`${path}.gas.${field} is invalid`);
    values[field] = BigInt(gas[field]);
  }
  const bufferedLimit = (values.gasEstimate * 125n + 99n) / 100n;
  const expectedEstimate = values.rpcEstimate > values.nitroGasEstimate
    ? values.rpcEstimate
    : values.nitroGasEstimate;
  if (
    gas.nodeInterface !== "0x00000000000000000000000000000000000000C8" ||
    gas.limitBasis !== "max-rpc-nitro" ||
    values.gasEstimate !== expectedEstimate ||
    values.limit !== bufferedLimit ||
    gas.contractCreation !== (transaction.to === null) ||
    gas.contractCreation !== Boolean(record.createdAddress) ||
    BigInt(transaction.gasLimit) !== values.limit ||
    BigInt(receipt.gasUsed) > values.limit
  ) {
    fail(`${path}.gas commitment does not match the mined transaction`);
  }
  if (gas.nodeInterfaceAvailable === true) {
    if (
      gas.estimationSource !== "nitro-node-interface" ||
      gas.fallbackReason !== null ||
      values.nitroGasEstimate === 0n
    ) {
      fail(`${path}.gas Nitro estimation source is invalid`);
    }
  } else if (
    executionMode !== "hardhat-fork" ||
    gas.nodeInterfaceAvailable !== false ||
    gas.estimationSource !== "hardhat-rpc-fallback" ||
    gas.fallbackReason !== "no-code-or-empty-return" ||
    values.gasEstimate !== values.rpcEstimate ||
    values.nitroGasEstimate !== 0n ||
    values.gasEstimateForL1 !== 0n ||
    values.baseFee !== 0n ||
    values.l1BaseFeeEstimate !== 0n
  ) {
    fail(`${path}.gas uses a forbidden estimation fallback`);
  }
  if (executionMode === "mainnet" && gas.nodeInterfaceAvailable !== true) {
    fail(`${path}.gas mainnet estimate did not use Nitro NodeInterface`);
  }
  return { ...values, estimationSource: gas.estimationSource };
}

function verifyRecordedFeeCommitment(record, transaction, receipt, path) {
  const gas = record.gas || {};
  const fee = record.fee || {};
  const transactionType = Number(transaction.type);
  if (transactionType !== Number(fee.transactionType)) {
    fail(`${path}.fee.transactionType mismatch`);
  }
  if (fee.mode !== gas.feeMode) fail(`${path}.fee.mode mismatch`);

  if (fee.mode === "eip1559") {
    if (
      transactionType !== 2 ||
      transaction.maxFeePerGas == null ||
      transaction.maxPriorityFeePerGas == null ||
      BigInt(transaction.maxFeePerGas) !== BigInt(fee.maxFeePerGas) ||
      BigInt(transaction.maxPriorityFeePerGas) !== BigInt(fee.maxPriorityFeePerGas)
    ) {
      fail(`${path}.fee EIP-1559 fields do not match the mined transaction`);
    }
  } else if (
    fee.mode !== "legacy" ||
    ![0, 1].includes(transactionType) ||
    transaction.gasPrice == null ||
    BigInt(transaction.gasPrice) !== BigInt(fee.gasPrice)
  ) {
    fail(`${path}.fee legacy fields do not match the mined transaction`);
  }

  const receiptGasPrice = receipt.gasPrice ?? receipt.effectiveGasPrice;
  if (
    receiptGasPrice == null ||
    BigInt(record.receipt?.effectiveGasPrice) !== BigInt(receiptGasPrice)
  ) {
    fail(`${path}.receipt.effectiveGasPrice mismatch`);
  }
  if (
    record.receipt?.cumulativeGasUsed !== undefined &&
    BigInt(record.receipt.cumulativeGasUsed) !== BigInt(receipt.cumulativeGasUsed)
  ) {
    fail(`${path}.receipt.cumulativeGasUsed mismatch`);
  }
  const transactionIndex = receipt.index ?? receipt.transactionIndex;
  if (
    record.receipt?.transactionIndex !== undefined &&
    Number(record.receipt.transactionIndex) !== Number(transactionIndex)
  ) {
    fail(`${path}.receipt.transactionIndex mismatch`);
  }
  return {
    mode: fee.mode,
    transactionType,
    effectiveGasPrice: BigInt(receiptGasPrice)
  };
}

async function verifyTransactionRecords(
  provider,
  ethers,
  transactions,
  deploymentStartBlock = null,
  executionMode = "mainnet"
) {
  const records = transactionRecords(transactions);
  if (records.length === 0) fail("Manifest has no transaction records");
  const seen = new Set();
  let firstBlock = null;
  let lastBlock = null;
  const gasEvidence = {
    nodeInterface: "0x00000000000000000000000000000000000000C8",
    nitroNodeInterfaceCount: 0,
    hardhatRpcFallbackCount: 0,
    totalGasEstimate: 0n,
    totalRpcEstimate: 0n,
    totalNitroGasEstimate: 0n,
    totalGasEstimateForL1: 0n,
    totalBufferedGasLimit: 0n,
    baseFees: [],
    l1BaseFeeEstimates: []
  };
  for (const { path, record } of records) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(record.txHash || "")) fail(`${path}.txHash is invalid`);
    const hash = record.txHash.toLowerCase();
    if (seen.has(hash)) fail(`${path}.txHash is duplicated`);
    seen.add(hash);
    const [transaction, receipt] = await Promise.all([
      provider.getTransaction(record.txHash),
      provider.getTransactionReceipt(record.txHash)
    ]);
    if (!transaction || !receipt || Number(receipt.status) !== 1) {
      fail(`${path} is not a successful transaction`);
    }
    if (record.status && !["confirmed", "complete", "completed", "success"].includes(record.status)) {
      fail(`${path}.status is not complete`);
    }
    if (record.from) assertAddress(ethers, transaction.from, record.from, `${path}.from`);
    if (record.to && transaction.to) assertAddress(ethers, transaction.to, record.to, `${path}.to`);
    if (record.nonce !== undefined && Number(record.nonce) !== transaction.nonce) {
      fail(`${path}.nonce mismatch`);
    }
    if (record.value !== undefined && BigInt(record.value) !== transaction.value) {
      fail(`${path}.value mismatch`);
    }
    if (record.calldata && !equalHash(ethers.keccak256(record.calldata), ethers.keccak256(transaction.data))) {
      fail(`${path}.calldata mismatch`);
    }
    if (record.calldataHash && !equalHash(record.calldataHash, ethers.keccak256(transaction.data))) {
      fail(`${path}.calldataHash mismatch`);
    }
    if (record.receipt?.blockNumber !== undefined && Number(record.receipt.blockNumber) !== receipt.blockNumber) {
      fail(`${path}.receipt.blockNumber mismatch`);
    }
    if (record.receipt?.blockHash && !equalHash(record.receipt.blockHash, receipt.blockHash)) {
      fail(`${path}.receipt.blockHash mismatch`);
    }
    if (record.receipt?.gasUsed !== undefined && BigInt(record.receipt.gasUsed) !== receipt.gasUsed) {
      fail(`${path}.receipt.gasUsed mismatch`);
    }
    const gas = verifyRecordedGasCommitment(
      ethers,
      record,
      transaction,
      receipt,
      path,
      executionMode
    );
    verifyRecordedFeeCommitment(record, transaction, receipt, path);
    if (gas.estimationSource === "nitro-node-interface") {
      gasEvidence.nitroNodeInterfaceCount += 1;
    } else {
      gasEvidence.hardhatRpcFallbackCount += 1;
    }
    gasEvidence.totalGasEstimate += gas.gasEstimate;
    gasEvidence.totalRpcEstimate += gas.rpcEstimate;
    gasEvidence.totalNitroGasEstimate += gas.nitroGasEstimate;
    gasEvidence.totalGasEstimateForL1 += gas.gasEstimateForL1;
    gasEvidence.totalBufferedGasLimit += gas.limit;
    gasEvidence.baseFees.push(gas.baseFee);
    gasEvidence.l1BaseFeeEstimates.push(gas.l1BaseFeeEstimate);
    if (record.createdAddress) {
      if (transaction.to === null && !sameAddress(ethers, receipt.contractAddress, record.createdAddress)) {
        fail(`${path}.createdAddress mismatch`);
      }
      const createdCode = await provider.getCode(record.createdAddress);
      if (createdCode === "0x") fail(`${path}.createdAddress has no runtime code`);
      if (record.runtimeCodeHash && !equalHash(record.runtimeCodeHash, ethers.keccak256(createdCode))) {
        fail(`${path}.runtimeCodeHash mismatch`);
      }
      if (
        Number.isInteger(record.runtimeCodeBytes) &&
        record.runtimeCodeBytes !== (createdCode.length - 2) / 2
      ) {
        fail(`${path}.runtimeCodeBytes mismatch`);
      }
    }
    if (record.targetCodeHash) {
      if (!transaction.to) fail(`${path}.targetCodeHash has no transaction target`);
      const targetCode = await provider.getCode(transaction.to);
      if (targetCode === "0x" || !equalHash(record.targetCodeHash, ethers.keccak256(targetCode))) {
        fail(`${path}.targetCodeHash mismatch`);
      }
    }
    if (deploymentStartBlock !== null && receipt.blockNumber < Number(deploymentStartBlock)) {
      fail(`${path} predates deploymentStartBlock`);
    }
    firstBlock = firstBlock === null ? receipt.blockNumber : Math.min(firstBlock, receipt.blockNumber);
    lastBlock = lastBlock === null ? receipt.blockNumber : Math.max(lastBlock, receipt.blockNumber);
  }
  const valueRange = (values) => ({
    min: values.reduce((left, right) => (left < right ? left : right)).toString(),
    max: values.reduce((left, right) => (left > right ? left : right)).toString()
  });
  return {
    count: records.length,
    firstBlock,
    lastBlock,
    gas: {
      nodeInterface: gasEvidence.nodeInterface,
      nitroNodeInterfaceCount: gasEvidence.nitroNodeInterfaceCount,
      hardhatRpcFallbackCount: gasEvidence.hardhatRpcFallbackCount,
      totalGasEstimate: gasEvidence.totalGasEstimate.toString(),
      totalRpcEstimate: gasEvidence.totalRpcEstimate.toString(),
      totalNitroGasEstimate: gasEvidence.totalNitroGasEstimate.toString(),
      totalGasEstimateForL1: gasEvidence.totalGasEstimateForL1.toString(),
      totalBufferedGasLimit: gasEvidence.totalBufferedGasLimit.toString(),
      baseFeeRange: valueRange(gasEvidence.baseFees),
      l1BaseFeeEstimateRange: valueRange(gasEvidence.l1BaseFeeEstimates)
    }
  };
}

function sanitizeVerifierError(error, secrets = []) {
  let message = String(error?.message || error || "Unknown verifier error");
  for (const secret of secrets) {
    if (secret) message = message.split(secret).join("[redacted-rpc]");
  }
  message = message
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted-url]")
    .replace(/\b(wss?):\/\/[^\s"'<>]+/gi, "[redacted-url]");
  return message;
}

function jsonStringify(value) {
  return JSON.stringify(
    value,
    (_, item) => (typeof item === "bigint" ? item.toString() : item),
    2
  );
}

module.exports = {
  ALL_HOOK_MASK,
  CURVE_MODEL,
  CURVE_POINT_COUNT,
  EIP1967_IMPLEMENTATION_SLOT,
  EXPECTED_CHAIN_ID,
  EXTERNAL_CODE_HASHES,
  HOOK_FLAGS,
  STABLE_UNIT,
  TIER_NAME,
  TOKEN_UNIT,
  assertAddress,
  assertBigInt,
  assertHash,
  canonicalMainnetCurve,
  equalHash,
  implementationAddressFromStorage,
  jsonStringify,
  requireAddress,
  requireHash,
  sameAddress,
  sanitizeVerifierError,
  transactionRecords,
  verifyBuildCommitments,
  verifyRecordedFeeCommitment,
  verifyRecordedGasCommitment,
  verifyRuntimeArtifact,
  verifyTransactionRecords
};
