import Web3 from 'web3';

import { SeedXProjectAbi } from './abi';
import { approveToken, getAllowance, getErc20Balance, getProjectContract } from './contract';
import { config, walletAddress, web3 } from './core';
import { movePointLeft, movePointRight } from './utils';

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
}

export interface TxParamsPayload {
  tx?: ContractTxParams & { calldata?: string };
  target?: string;
  targetContract?: string;
  data?: string;
  calldata?: string;
  value?: string;
  gas?: string;
  chainId?: number;
  method?: string;
  args?: Record<string, string | number | boolean>;
  approvals?: TxApproval[];
  requiredApprovals?: ApiTxApproval[];
  balanceChecks?: Array<{
    tokenAddress: string;
    owner: string;
    amount: string;
    reason?: string;
  }>;
}

const REVERT_MESSAGES: Record<string, string> = {
  PerAddressNodeLimit: '已超过每地址节点认购上限',
  NodeSoldOut: '节点已售罄',
  InvalidState: '当前项目状态不允许此操作',
  NodeSaleEnded: '节点认购期已结束',
  InvalidNodeAmount: '节点认购数量无效',
  SelfPayTooLow: '自付 Stable 比例不足 20%，请减少质押量或提高买入 Token 数量',
  InvalidPledgeAmount: '质押数量无效：超过持有量、超过买入量，或全网质押占比超过 70%',
  ERC20InsufficientAllowance: 'Stable 代币授权不足，请重试',
  ERC20InsufficientBalance: 'Stable 代币余额不足',
  NotFullNode: '仅完整节点持有人可发起提案',
  AdjustmentTooLarge: '调整幅度超过当前值的 20%，请减小变更幅度',
  InvalidProposal: '提案参数无效或超出硬上限',
  InvalidConfig: '手续费分配比例无效，三项分配之和须为 10000 bps',
  NoVotingPower: '没有可用投票权（需持有未释放节点配额）',
  VotingClosed: '投票已结束',
  VotingStillActive: '投票尚未结束，暂不能计票',
  InvalidProposalId: '提案不存在或已失效',
  ProposalNotPassed: '提案未通过，无法执行',
  GraduationNotReady: '毕业条件尚未满足：请确认交易持续时间、30 日换手率或公告等待期已达标',
  TimelockNotReady: '治理时间锁尚未结束，请稍后再试',
};

const CUSTOM_ERROR_SELECTORS = (() => {
  const map: Record<string, string> = {};
  for (const item of SeedXProjectAbi) {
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
    required: approval.required,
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
    return '链上交易模拟失败：请确认已连接 BSC 测试网，且提案参数在允许范围内（单次调整不超过当前值 20%），且您为完整节点持有人';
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
    const balance = await getErc20Balance(check.tokenAddress, check.owner);
    const isStable = check.tokenAddress.toLowerCase() === stableAddress;
    const tokenLabel = isStable ? 'Stable' : 'Token';

    if (Number(balance) < Number(check.amount)) {
      throw new Error(
        check.reason
          ? `${check.reason}：需要 ${check.amount} ${tokenLabel}，当前 ${balance}`
          : `${tokenLabel} 余额不足：需要 ${check.amount}，当前 ${balance}`,
      );
    }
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

function resolveTxParams(payload: TxParamsPayload): ContractTxParams {
  const txCalldata = resolveCalldata(payload.tx);
  if (payload.tx?.target && txCalldata) {
    return {
      target: payload.tx.target,
      data: txCalldata,
      value: payload.tx.value,
      gas: payload.tx.gas,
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
      gas: payload.gas,
      chainId: payload.chainId,
    };
  }

  throw new Error('Invalid transaction params from API');
}

export async function executeApprovals(approvals: TxApproval[] = []) {
  if (!web3 || !walletAddress) {
    throw new Error('Wallet is not connected');
  }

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
    console.error('Failed to send contract transaction', error);
    throw new Error(formatContractError(error));
  }
}

export async function executeTxFlow(payload: TxParamsPayload) {
  const enrichedPayload = await enrichSubscribeNodeAmounts(payload);
  const txParams = resolveTxParams(enrichedPayload);
  await validateBalanceChecks(enrichedPayload);
  await executeApprovals(normalizeApprovals(enrichedPayload));
  return sendContractTransaction(txParams);
}
