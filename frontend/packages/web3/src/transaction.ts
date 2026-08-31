import Decimal from 'decimal.js';
import Web3 from 'web3';

import { SeedXPlatformAbi, SeedXProjectAbi } from './abi';
import {
  approveToken,
  getAllowance,
  getErc20BalanceRaw,
  getProjectContract,
} from './contract';
import {
  config,
  ensureCorrectChain,
  ensureWalletProvider,
  getChainId,
  walletAddress,
  web3,
} from './core';
import { isUnlimitedApprovalAmount, movePointLeft, movePointRight } from './utils';

function encodeErrorSignature(signature: string): string {
  return Web3.utils.sha3(signature).slice(0, 10);
}

export interface TxApproval {
  token: string;
  spender: string;
  amount: string;
  tokenSymbol?: string;
  required?: boolean;
}

export interface ContractTxParams {
  target: string;
  data: string;
  value?: string;
  gas?: string;
  chainId?: number;
}

interface ApiTxApproval {
  token?: string;
  tokenAddress?: string;
  spender: string;
  amount?: string;
  amountWei?: string;
  tokenSymbol?: string;
  required?: boolean;
  approvalRequired?: boolean;
}

export interface TxParamsPayload {
  tx?: Omit<ContractTxParams, 'gas'> & { calldata?: string };
  target?: string;
  targetContract?: string;
  data?: string;
  calldata?: string;
  value?: string;
  chainId?: number;
  method?: string;
  args?: Record<string, string | number | boolean>;
  approvals?: TxApproval[];
  requiredApprovals?: ApiTxApproval[];
  balanceChecks?: Array<{
    tokenAddress: string;
    tokenSymbol?: string;
    tokenDecimals?: number;
    owner: string;
    amount: string;
    amountWei?: string;
    currentBalanceWei?: string;
    sufficient?: boolean;
    shortfallWei?: string;
    reason?: string;
  }>;
  preflight?: {
    readyToSubmit?: boolean;
    approvalsComplete?: boolean;
    simulationStatus?: string;
    reasonCode?: string;
    reason?: string;
    nextAction?: string;
    estimatedGas?: string;
  };
}

const GAS_BUFFER_NUMERATOR = 120n;
const GAS_BUFFER_DENOMINATOR = 100n;
const MAX_TRANSACTION_GAS = 10_000_000n;

const REVERT_MESSAGES: Record<string, string> = {
  PerAddressNodeLimit: '已超过该地址节点认购上限（maxNodesPerAddress）',
  NodeSoldOut: '节点已售罄或剩余不足',
  InvalidState: '当前项目状态不允许此操作，请刷新页面',
  NodeSaleEnded: '节点预售已结束',
  InvalidNodeAmount: '节点认购数量须为正整数，且不超过单地址剩余额度',
  SelfPayTooLow: '自付比例低于 20%，请提高买入量对应的自付金额或减少质押信用',
  InvalidPledgeAmount: '质押数量、余额或全局质押比例不合法',
  InvalidTradeAmount: '交易金额、余额或最小买入不合法',
  SlippageExceeded: '报价已变化并超过滑点，请重新报价',
  InsufficientReserve: '项目储备不足，当前交易无法执行',
  SymbolAlreadyUsed: '该 Token 符号已被占用',
  InvalidSymbol: 'Token 符号格式错误，仅允许大写字母和数字',
  ScaleTierNotEnabled: '该规模档位已停用，请重新选择',
  LaunchNotFeasible: '节点数量/价格与曲线不匹配，无法安全开盘',
  AltTokenReceivedTooLittle: '附带 Token 实际到账不足，不支持该 Token 或余额/授权异常',
  NodeAmountTooSmall: '锁定数量不足一个完整节点',
  ExistingNode: '当前地址已有未释放节点，不能重复主动锁定',
  NothingToClaim: '当前没有可领取资产',
  InvariantViolation: '合约安全校验未通过，请停止重试并联系平台排查',
  CreationFeeSlippage: '建项费已上调，请刷新参数后重新确认',
  ScaleTierChanged: '规模档位配置已变更，请刷新参数后重新确认',
  TransactionExpired: '交易已过期，请刷新参数后重新确认',
  StableTransferMismatch: '稳定币实际到账与预期不符，请确认代币无转账税',
  ERC20InsufficientAllowance: 'Stable 代币授权不足，请重试',
  ERC20InsufficientBalance: 'Stable 代币余额不足',
  NotFullNode: '仅完整节点持有人可发起提案',
  AdjustmentTooLarge: '调整幅度超过当前值的 20%，请减小变更幅度',
  InvalidProposal: '提案参数无效或超出硬上限',
  InvalidConfig: '手续费分配比例无效，三项分配之和须为 10000 bps',
  NoVotingPower: '没有可用投票权（需持有未释放节点配额）',
  VotingClosed: '投票期已结束',
  VotingStillActive: '投票仍在进行，暂不能计票',
  InvalidProposalId: '提案不存在或已失效',
  ProposalNotPassed: '提案未通过，无法执行',
  GraduationNotReady: '尚未满足毕业时间、换手率或公告期条件',
  TimelockNotReady: 'Timelock 尚未结束',
  Unauthorized: '当前钱包无权执行该操作（发起毕业仅限项目发行方）',
};

const CREATE_PROJECT_REFRESH_ERRORS = new Set([
  'CreationFeeSlippage',
  'ScaleTierChanged',
  'TransactionExpired',
]);

export function isCreateProjectRefreshError(message: string): boolean {
  return (
    CREATE_PROJECT_REFRESH_ERRORS.has(message) ||
    /建项费已上调|规模档位配置已变更|交易已过期|CreationFeeSlippage|ScaleTierChanged|TransactionExpired/.test(
      message,
    )
  );
}

const CUSTOM_ERROR_SELECTORS = (() => {
  const map: Record<string, string> = {};
  for (const item of [...SeedXProjectAbi, ...SeedXPlatformAbi]) {
    if (item.type !== 'error' || !item.name) continue;
    const types = (item.inputs || []).map((input) => input.type).join(',');
    const signature = `${item.name}(${types})`;
    const selector = encodeErrorSignature(signature);
    map[selector] = item.name;
  }
  return map;
})();

function resolveApprovalAmountWei(approval: ApiTxApproval): string {
  if (approval.amountWei && approval.amountWei !== '0') {
    return approval.amountWei;
  }

  if (approval.amount && approval.amount !== '0') {
    return movePointRight(approval.amount, config.UsdtDecimals);
  }

  return '0';
}

function normalizeApprovals(payload: TxParamsPayload): TxApproval[] {
  if (payload.approvals?.length) {
    return payload.approvals;
  }

  return (payload.requiredApprovals || []).map((approval) => ({
    token: approval.token || approval.tokenAddress || '',
    spender: approval.spender,
    amount: resolveApprovalAmountWei(approval),
    tokenSymbol: approval.tokenSymbol,
    required: approval.required ?? approval.approvalRequired,
  }));
}

function extractErrorText(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;

  for (let depth = 0; depth < 6 && current; depth += 1) {
    if (typeof current === 'string') {
      parts.push(current);
      break;
    }

    if (current instanceof Error) {
      parts.push(current.message);
      current =
        (current as Error & { cause?: unknown; innerError?: unknown; data?: unknown }).cause ??
        (current as Error & { innerError?: unknown }).innerError ??
        (current as Error & { data?: unknown }).data;
      continue;
    }

    if (typeof current === 'object' && current) {
      const obj = current as Record<string, unknown>;
      if (obj.message) parts.push(String(obj.message));
      if (obj.data) parts.push(String(obj.data));
      current = obj.cause ?? obj.error;
      continue;
    }

    parts.push(String(current));
    break;
  }

  return parts.join(' ');
}

function extractRevertData(error: unknown): string | undefined {
  let current: unknown = error;

  for (let depth = 0; depth < 10 && current; depth += 1) {
    if (typeof current === 'string') {
      const match = current.match(/0x[a-fA-F0-9]{8,}/);
      if (match) return match[0];
      break;
    }

    if (current instanceof Error) {
      const err = current as Error & { cause?: unknown; innerError?: unknown; data?: unknown };
      if (typeof err.data === 'string' && err.data.startsWith('0x')) return err.data;
      current = err.cause ?? err.innerError ?? err.data;
      continue;
    }

    if (typeof current === 'object' && current) {
      const obj = current as Record<string, unknown>;
      if (typeof obj.data === 'string' && obj.data.startsWith('0x')) return obj.data;

      const nestedData = obj.data;
      if (typeof nestedData === 'object' && nestedData) {
        const revertData = (nestedData as Record<string, unknown>).data;
        if (typeof revertData === 'string' && revertData.startsWith('0x')) {
          return revertData;
        }
      }

      current = obj.cause ?? obj.error ?? obj.innerError ?? obj.originalError;
      continue;
    }

    break;
  }

  return undefined;
}

function decodeCustomError(revertData?: string): string | undefined {
  if (!revertData || !revertData.startsWith('0x') || revertData.length < 10) {
    return undefined;
  }

  const selector = revertData.slice(0, 10).toLowerCase();
  const errorName = CUSTOM_ERROR_SELECTORS[selector];
  if (!errorName) return undefined;

  return REVERT_MESSAGES[errorName] || errorName;
}

function formatContractError(error: unknown): string {
  const decoded = decodeCustomError(extractRevertData(error));
  if (decoded) return decoded;

  const raw = extractErrorText(error);

  for (const [key, message] of Object.entries(REVERT_MESSAGES)) {
    if (raw.includes(key)) {
      return message;
    }
  }

  if (/internal json-rpc error/i.test(raw)) {
    return `链上交易模拟失败：请确认已连接 ${config.chainName}，且提案参数在允许范围内（单次调整不超过当前值 20%），且您为完整节点持有人`;
  }

  return raw;
}

function isSubscribeNodePayload(payload: TxParamsPayload) {
  return payload.method === 'subscribeNode' || payload.args?.action === 'subscribe_node';
}

async function enrichSubscribeNodeAmounts(payload: TxParamsPayload): Promise<TxParamsPayload> {
  if (!isSubscribeNodePayload(payload)) {
    return payload;
  }

  const nodeAmountRaw = payload.args?.nodeAmount;
  if (nodeAmountRaw === undefined || nodeAmountRaw === null) {
    return payload;
  }

  const nodeAmount = BigInt(nodeAmountRaw);
  if (nodeAmount === 0n) {
    return payload;
  }

  const approvals = normalizeApprovals(payload);
  const needsEnrichment =
    approvals.length > 0 &&
    approvals.every((approval) => BigInt(approval.amount) === 0n) &&
    (payload.balanceChecks?.every((check) => Number(check.amount) === 0) ?? true);

  if (!needsEnrichment) {
    return payload;
  }

  const target = payload.target || payload.targetContract || payload.tx?.target;
  if (!target) {
    return payload;
  }

  const projectContract = getProjectContract(target);
  const nodePriceWei = (await projectContract.methods.nodePrice().call()) as string;
  const requiredWei = (BigInt(nodePriceWei) * nodeAmount).toString();
  if (requiredWei === '0') {
    return payload;
  }

  const requiredAmount = movePointLeft(requiredWei, config.UsdtDecimals);

  return {
    ...payload,
    requiredApprovals: (payload.requiredApprovals || []).map((approval) => ({
      ...approval,
      amount: requiredAmount,
      amountWei: requiredWei,
    })),
    balanceChecks: (payload.balanceChecks || []).map((check) => ({
      ...check,
      amount: requiredAmount,
    })),
  };
}

async function validateBalanceChecks(payload: TxParamsPayload) {
  const checks = payload.balanceChecks;
  if (!checks?.length) return;

  const stableAddress = config.UsdtAddress.toLowerCase();

  for (const check of checks) {
    const isStable = check.tokenAddress.toLowerCase() === stableAddress;
    const decimals = check.tokenDecimals ?? (isStable ? config.UsdtDecimals : 18);
    const tokenLabel = check.tokenSymbol || (isStable ? 'Stable' : 'Token');
    const rawBalance = await getErc20BalanceRaw(check.tokenAddress, check.owner);
    const balance = movePointLeft(rawBalance, decimals);
    const hasRawAmount = /^\d+$/.test(check.amountWei || '');
    const insufficient = hasRawAmount
      ? BigInt(rawBalance) < BigInt(check.amountWei!)
      : new Decimal(balance || 0).lt(new Decimal(check.amount || 0));

    // 资金路径禁止 Number 比较，避免超过 2^53 或高精度小数舍入
    if (insufficient) {
      throw new Error(
        check.reason
          ? `${check.reason}：需要 ${check.amount} ${tokenLabel}，当前 ${balance}`
          : `${tokenLabel} 余额不足：需要 ${check.amount}，当前 ${balance}`,
      );
    }
  }
}

async function assertWalletMatchesSession(expectedAddress?: string) {
  await ensureWalletProvider(expectedAddress);
  await ensureCorrectChain();
  const chainId = await getChainId();
  if (chainId.toLowerCase() !== config.chainIdHex.toLowerCase()) {
    throw new Error(`当前钱包网络与协议配置不一致，请切换到 ${config.chainName}`);
  }
}

async function simulateContractCall(txParams: ContractTxParams) {
  const readOnlyWeb3 = new Web3(config.rpcUrl);

  try {
    await readOnlyWeb3.eth.call({
      from: walletAddress,
      to: txParams.target,
      data: txParams.data,
      value: txParams.value || '0',
    });
  } catch (error) {
    throw new Error(formatContractError(error));
  }
}

function resolveCalldata(source?: { data?: string; calldata?: string }) {
  return source?.calldata || source?.data;
}

function resolvePreflightGas(preflight?: TxParamsPayload['preflight']): string | undefined {
  const rawEstimatedGas = preflight?.estimatedGas?.trim();
  if (!rawEstimatedGas || rawEstimatedGas === '0') {
    return undefined;
  }
  if (!/^\d+$/.test(rawEstimatedGas)) {
    throw new Error('预检返回的 estimatedGas 无效，请刷新后重试');
  }

  const estimatedGas = BigInt(rawEstimatedGas);
  const bufferedGas =
    (estimatedGas * GAS_BUFFER_NUMERATOR + GAS_BUFFER_DENOMINATOR - 1n) /
    GAS_BUFFER_DENOMINATOR;
  if (bufferedGas > MAX_TRANSACTION_GAS) {
    throw new Error(
      `预估 Gas ${bufferedGas.toString()} 超过安全上限 ${MAX_TRANSACTION_GAS.toString()}，已阻止发送`,
    );
  }

  return bufferedGas.toString();
}

function resolveTxParams(payload: TxParamsPayload): ContractTxParams {
  const txCalldata = resolveCalldata(payload.tx);
  const gas = resolvePreflightGas(payload.preflight);
  if (payload.tx?.target && txCalldata) {
    return {
      target: payload.tx.target,
      data: txCalldata,
      value: payload.tx.value,
      gas,
      chainId: payload.tx.chainId,
    };
  }

  const target = payload.target || payload.targetContract;
  const data = resolveCalldata(payload);
  if (target && data) {
    return {
      target,
      data,
      value: payload.value,
      gas,
      chainId: payload.chainId,
    };
  }

  throw new Error('Invalid transaction params from API');
}

function normalizeAddress(address: string) {
  return address.trim().toLowerCase();
}

/** Reject unlimited ERC-20 approve (SX-008). Exact-amount path is unchanged. */
export function assertNoUnlimitedApprovals(approvals: TxApproval[]) {
  for (const approval of approvals) {
    if (approval.required === false) continue;
    if (isUnlimitedApprovalAmount(approval.amount)) {
      throw new Error('已拒绝无限授权，请刷新后使用精确额度授权');
    }
  }
}

/** Reject approve if any required spender differs from the tx target (FE1). */
export function assertApprovalsMatchTarget(approvals: TxApproval[], target: string) {
  const normalizedTarget = normalizeAddress(target);
  if (!normalizedTarget) {
    throw new Error('Invalid transaction target from API');
  }

  for (const approval of approvals) {
    if (approval.required === false) continue;

    const spender = normalizeAddress(approval.spender || '');
    if (!spender) {
      throw new Error('Invalid approval spender from API');
    }
    if (spender !== normalizedTarget) {
      throw new Error(
        `Approval spender mismatch: spender ${approval.spender} does not equal target ${target}`,
      );
    }
  }
}

export function isApprovalRequiredPreflight(payload: TxParamsPayload): boolean {
  const preflight = payload.preflight;
  if (!preflight || preflight.readyToSubmit !== false) {
    return false;
  }

  const reasonCode = preflight.reasonCode;
  const nextAction = preflight.nextAction;
  return reasonCode === 'approval_required' || nextAction === 'submit_required_approval';
}

export function assertPreflightReadyOrThrow(payload: TxParamsPayload) {
  const preflight = payload.preflight;
  const simulationStatus = preflight?.simulationStatus?.toLowerCase();
  if (simulationStatus === 'simulation_failed' || simulationStatus === 'gas_estimation_failed') {
    throw new Error(preflight?.reason || '交易模拟或 Gas 估算失败，已阻止发送');
  }

  if (preflight?.readyToSubmit === true) {
    return;
  }

  const { reasonCode, nextAction, reason } = preflight || {};

  if (reasonCode === 'insufficient_native_balance' || nextAction === 'top_up_native_balance') {
    throw new Error(`${config.nativeCurrency.symbol} 不足，请先补充 Gas 后重试`);
  }

  throw new Error(
    reason ||
    (preflight
      ? '预检尚未确认交易可发送，请刷新后重试'
      : '交易缺少预检结果，已阻止发送'),
  );
}

export async function submitRequiredApprovals(
  payload: TxParamsPayload,
  options?: { expectedAddress?: string },
) {
  await assertWalletMatchesSession(options?.expectedAddress);
  const enrichedPayload = await enrichSubscribeNodeAmounts(payload);
  const txParams = resolveTxParams(enrichedPayload);
  const approvals = normalizeApprovals(enrichedPayload);
  assertApprovalsMatchTarget(approvals, txParams.target);
  assertNoUnlimitedApprovals(approvals);
  await validateBalanceChecks(enrichedPayload);
  await executeApprovals(approvals);
}

export async function executeApprovals(approvals: TxApproval[] = []) {
  if (!web3 || !walletAddress) {
    throw new Error('Wallet is not connected');
  }

  assertNoUnlimitedApprovals(approvals);

  for (const approval of approvals) {
    if (approval.required === false) continue;

    const currentAllowance = await getAllowance(approval.token, approval.spender);
    if (BigInt(currentAllowance) >= BigInt(approval.amount)) {
      continue;
    }

    await approveToken(approval.token, approval.spender, approval.amount);
  }
}

export async function sendContractTransaction(txParams: ContractTxParams) {
  if (!web3 || !walletAddress) {
    throw new Error('Wallet is not connected');
  }

  await simulateContractCall(txParams);

  try {
    const receipt = await web3.eth.sendTransaction({
      from: walletAddress,
      to: txParams.target,
      data: txParams.data,
      value: txParams.value || '0',
      ...(txParams.gas ? { gas: txParams.gas } : {}),
    });

    return receipt;
  } catch (error) {
    console.error('Failed to send contract transaction', error, JSON.stringify(error, null, 2));
    throw new Error(formatContractError(error));
  }
}

export async function executeTxFlow(
  payload: TxParamsPayload,
  options?: { expectedAddress?: string },
) {
  await assertWalletMatchesSession(options?.expectedAddress);
  assertPreflightReadyOrThrow(payload);
  const enrichedPayload = await enrichSubscribeNodeAmounts(payload);
  const txParams = resolveTxParams(enrichedPayload);
  if (txParams.chainId != null && Number(txParams.chainId) !== config.chainId) {
    throw new Error(`交易 chainId 与配置不一致：${txParams.chainId} ≠ ${config.chainId}`);
  }
  const approvals = normalizeApprovals(enrichedPayload);
  assertApprovalsMatchTarget(approvals, txParams.target);
  assertNoUnlimitedApprovals(approvals);
  await validateBalanceChecks(enrichedPayload);
  await executeApprovals(approvals);
  return sendContractTransaction(txParams);
}
