export const ROBINHOOD_BRIDGE_CHAIN_ID = 4663;
export const ROBINHOOD_USDG_ADDRESS = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168';
export const ROBINHOOD_MAINNET_RPC = 'https://rpc.mainnet.chain.robinhood.com';
export const EVM_NATIVE_CURRENCY_ADDRESS = '0x0000000000000000000000000000000000000000';

export interface RelayCurrency {
  chainId?: number;
  address?: string;
  symbol?: string;
  decimals?: number;
}

export interface RelayCurrencyAmount {
  currency?: RelayCurrency;
  amount?: string;
  amountFormatted?: string;
  minimumAmount?: string;
}

export interface RelayTransactionData {
  from: string;
  to: string;
  data: string;
  value?: string;
  chainId?: number;
}

export interface RelayStepItem {
  status?: string;
  data?: RelayTransactionData;
  requestId?: string;
  check?: { endpoint?: string };
  [key: string]: unknown;
}

export interface RelayStep {
  id: string;
  kind?: string;
  action?: string;
  description?: string;
  items: RelayStepItem[];
}

export interface RelayQuote {
  steps: RelayStep[];
  details?: {
    sender?: string;
    recipient?: string;
    currencyIn?: RelayCurrencyAmount;
    currencyOut?: RelayCurrencyAmount;
    timeEstimate?: number;
    totalImpact?: { percent?: string };
  };
  fees?: Record<string, unknown>;
}

export interface RelayQuoteExpectation {
  user: string;
  originChainId: number;
  originCurrency: string;
  originAmount: string;
  destinationChainId: number;
  destinationCurrency: string;
}

export interface RelayExecutionProgress {
  stepId: string;
  itemIndex: number;
  chainId: number;
  phase: 'ready' | 'submitted' | 'confirmed';
  txHash?: string;
}

function isAddress(value?: string) {
  return !!value && /^0x[a-fA-F0-9]{40}$/.test(value);
}

function sameAddress(left?: string, right?: string) {
  return isAddress(left) && isAddress(right) && left!.toLowerCase() === right!.toLowerCase();
}

function parseUnsignedInteger(value: string, label: string) {
  if (!/^\d+$/.test(value)) throw new Error(`${label} 不是有效的整数`);
  return BigInt(value);
}

/** 将用户输入的显示数量精确转换为代币最小单位，不经过浮点数。 */
export function parseTokenUnits(value: string, decimals: number) {
  const normalized = value.trim();
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new Error('代币精度无效');
  }
  const match = normalized.match(/^(\d+)(?:\.(\d*))?$/);
  if (!match) throw new Error('请输入有效的数量');
  const fraction = match[2] || '';
  if (fraction.length > decimals) throw new Error(`数量最多支持 ${decimals} 位小数`);
  const units = BigInt(`${match[1]}${fraction.padEnd(decimals, '0')}` || '0');
  if (units <= 0n) throw new Error('数量必须大于 0');
  return units.toString();
}

/** 将代币最小单位格式化为显示数量，不经过浮点数。 */
export function formatTokenUnits(value: string, decimals: number) {
  const units = parseUnsignedInteger(value, '代币数量');
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new Error('代币精度无效');
  }
  if (decimals === 0) return units.toString();
  const padded = units.toString().padStart(decimals + 1, '0');
  const whole = padded.slice(0, -decimals);
  const fraction = padded.slice(-decimals).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

/** JSON-RPC Quantity 必须是无前导零的 0x 十六进制，而 Relay value 是十进制字符串。 */
export function toRpcQuantity(value?: string) {
  const normalized = String(value ?? '0').trim();
  let units: bigint;
  if (/^0x[0-9a-fA-F]+$/.test(normalized)) {
    units = BigInt(normalized);
  } else if (/^\d+$/.test(normalized)) {
    units = BigInt(normalized);
  } else {
    throw new Error('Relay 交易 value 格式无效');
  }
  return `0x${units.toString(16)}`;
}

function assertCurrency(
  entry: RelayCurrencyAmount | undefined,
  expectedChainId: number,
  expectedCurrency: string,
  label: string,
) {
  const currency = entry?.currency;
  if (
    Number(currency?.chainId) !== expectedChainId ||
    !sameAddress(currency?.address, expectedCurrency)
  ) {
    throw new Error(`Relay 报价${label}链或币种与所选路线不一致，已阻止执行`);
  }
}

/** Relay 返回的是待签名交易；执行前固定校验路线、金额、钱包和步骤类型。 */
export function assertRelayQuoteSafe(quote: RelayQuote, expected: RelayQuoteExpectation) {
  if (!isAddress(expected.user)) throw new Error('当前钱包地址无效');
  if (!quote || !Array.isArray(quote.steps) || quote.steps.length === 0) {
    throw new Error('Relay 报价缺少可执行步骤');
  }

  const details = quote.details;
  if (!sameAddress(details?.sender, expected.user)) {
    throw new Error('Relay 报价发送方与当前钱包不一致，已阻止执行');
  }
  if (!sameAddress(details?.recipient, expected.user)) {
    throw new Error('Relay 报价收款地址与当前钱包不一致，已阻止执行');
  }
  assertCurrency(details?.currencyIn, expected.originChainId, expected.originCurrency, '输入');
  assertCurrency(
    details?.currencyOut,
    expected.destinationChainId,
    expected.destinationCurrency,
    '输出',
  );

  const inputAmount = details?.currencyIn?.amount || '';
  if (
    parseUnsignedInteger(inputAmount, 'Relay 输入数量') <= 0n ||
    inputAmount !== expected.originAmount
  ) {
    throw new Error('Relay 报价输入数量与请求不一致，已阻止执行');
  }
  const outputAmount = parseUnsignedInteger(details?.currencyOut?.amount || '', 'Relay 输出数量');
  if (outputAmount <= 0n) throw new Error('Relay 报价输出数量必须大于 0');
  const minimumAmountRaw = details?.currencyOut?.minimumAmount;
  if (minimumAmountRaw) {
    const minimumAmount = parseUnsignedInteger(minimumAmountRaw, 'Relay 最少到账数量');
    if (minimumAmount <= 0n || minimumAmount > outputAmount) {
      throw new Error('Relay 报价最少到账数量无效，已阻止执行');
    }
  }

  let transactionCount = 0;
  let pendingTransactionCount = 0;
  let pendingTransactionValue = 0n;
  for (const step of quote.steps) {
    if (!step || step.kind !== 'transaction') {
      const label = step?.kind === 'signature' ? '签名' : '未知';
      throw new Error(`Relay 返回了不支持的${label}步骤，已阻止执行`);
    }
    if (!step.id || !Array.isArray(step.items) || step.items.length === 0) {
      throw new Error('Relay 返回了不完整的交易步骤');
    }
    for (const item of step.items) {
      if ('signature' in item || 'signatureData' in item) {
        throw new Error('Relay 返回了签名请求，已阻止执行');
      }
      if (!item.data) throw new Error('Relay 返回了缺少交易数据的步骤');
      if (!sameAddress(item.data.from, expected.user)) {
        throw new Error('Relay 交易发送方与当前钱包不一致，已阻止执行');
      }
      if (Number(item.data.chainId) !== expected.originChainId) {
        throw new Error('Relay 交易来源链与所选路线不一致，已阻止执行');
      }
      if (!isAddress(item.data.to) || !/^0x(?:[a-fA-F0-9]{2})*$/.test(item.data.data)) {
        throw new Error('Relay 返回了不完整的交易数据');
      }
      const transactionValue = BigInt(toRpcQuantity(item.data.value));
      if (item.status?.toLowerCase() !== 'complete') {
        pendingTransactionCount += 1;
        pendingTransactionValue += transactionValue;
      }
      transactionCount += 1;
    }
  }
  if (transactionCount === 0) throw new Error('Relay 报价没有可执行交易');
  if (pendingTransactionCount === 0) throw new Error('Relay 报价没有待执行交易');
  const expectedInputAmount = BigInt(expected.originAmount);
  if (sameAddress(expected.originCurrency, EVM_NATIVE_CURRENCY_ADDRESS)) {
    if (pendingTransactionValue !== expectedInputAmount) {
      throw new Error('Relay 原生币交易 value 与报价输入数量不一致，已阻止执行');
    }
  } else if (pendingTransactionValue !== 0n) {
    throw new Error('Relay 代币路线包含未报价的原生币 value，已阻止执行');
  }
}

const EVM_NETWORKS: Record<
  number,
  { chainName: string; rpcUrls: string[]; blockExplorerUrls: string[]; symbol: string }
> = {
  11155111: {
    chainName: 'Sepolia',
    rpcUrls: ['https://ethereum-sepolia-rpc.publicnode.com'],
    blockExplorerUrls: ['https://sepolia.etherscan.io'],
    symbol: 'ETH',
  },
  84532: {
    chainName: 'Base Sepolia',
    rpcUrls: ['https://sepolia.base.org'],
    blockExplorerUrls: ['https://sepolia.basescan.org'],
    symbol: 'ETH',
  },
  42161: {
    chainName: 'Arbitrum One',
    rpcUrls: ['https://arb1.arbitrum.io/rpc'],
    blockExplorerUrls: ['https://arbiscan.io'],
    symbol: 'ETH',
  },
  8453: {
    chainName: 'Base',
    rpcUrls: ['https://mainnet.base.org'],
    blockExplorerUrls: ['https://basescan.org'],
    symbol: 'ETH',
  },
  137: {
    chainName: 'Polygon',
    rpcUrls: ['https://polygon-rpc.com'],
    blockExplorerUrls: ['https://polygonscan.com'],
    symbol: 'POL',
  },
};

async function switchToChain(chainId: number) {
  if (!window.ethereum) throw new Error('未检测到 EVM 钱包');
  const chainIdHex = `0x${chainId.toString(16)}`;
  try {
    await window.ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: chainIdHex }],
    });
  } catch (error: any) {
    const network = EVM_NETWORKS[chainId];
    if (error?.code !== 4902 || !network) throw error;
    await window.ethereum.request({
      method: 'wallet_addEthereumChain',
      params: [
        {
          chainId: chainIdHex,
          chainName: network.chainName,
          nativeCurrency: { name: network.symbol, symbol: network.symbol, decimals: 18 },
          rpcUrls: network.rpcUrls,
          blockExplorerUrls: network.blockExplorerUrls,
        },
      ],
    });
    await window.ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: chainIdHex }],
    });
  }
}

async function waitForReceipt(txHash: string, timeoutMs = 180000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const receipt = (await window.ethereum!.request({
      method: 'eth_getTransactionReceipt',
      params: [txHash],
    })) as { status?: string | number } | null;
    if (receipt) {
      let successful = false;
      try {
        successful = receipt.status != null && BigInt(receipt.status) === 1n;
      } catch {
        successful = false;
      }
      if (!successful) throw new Error(`源链交易失败或回执状态无效：${txHash}`);
      return receipt;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`等待源链交易确认超时：${txHash}`);
}

async function assertActiveAccount(expectedUser: string, expectedChainId?: number) {
  const accounts = (await window.ethereum!.request({ method: 'eth_accounts' })) as string[];
  if (!sameAddress(accounts?.[0], expectedUser)) {
    throw new Error('钱包账户已变化，请重新连接并获取报价');
  }
  if (expectedChainId != null) {
    const chainId = (await window.ethereum!.request({ method: 'eth_chainId' })) as string;
    if (Number(BigInt(chainId)) !== expectedChainId) {
      throw new Error('钱包未切换到报价来源链，已阻止发送交易');
    }
  }
}

export async function executeRelayQuote(
  quote: RelayQuote,
  expected: RelayQuoteExpectation,
  onProgress?: (progress: RelayExecutionProgress) => void | Promise<void>,
) {
  if (!window.ethereum) throw new Error('未检测到 EVM 钱包');
  await assertActiveAccount(expected.user);
  assertRelayQuoteSafe(quote, expected);

  const txHashes: string[] = [];
  for (const step of quote.steps) {
    for (let itemIndex = 0; itemIndex < step.items.length; itemIndex += 1) {
      const item = step.items[itemIndex];
      if (item.status?.toLowerCase() === 'complete') continue;
      const data = item.data!;
      const chainId = Number(data.chainId);
      await switchToChain(chainId);
      await assertActiveAccount(expected.user, chainId);
      await onProgress?.({ stepId: step.id, itemIndex, chainId, phase: 'ready' });

      const txHash = (await window.ethereum.request({
        method: 'eth_sendTransaction',
        params: [
          {
            from: expected.user,
            to: data.to,
            data: data.data,
            value: toRpcQuantity(data.value),
          },
        ],
      })) as string;
      if (!/^0x[a-fA-F0-9]{64}$/.test(txHash)) {
        throw new Error('钱包未返回有效的交易哈希');
      }
      txHashes.push(txHash);
      await onProgress?.({
        stepId: step.id,
        itemIndex,
        chainId,
        phase: 'submitted',
        txHash,
      });
      await waitForReceipt(txHash);
      await onProgress?.({
        stepId: step.id,
        itemIndex,
        chainId,
        phase: 'confirmed',
        txHash,
      });
    }
  }

  return txHashes;
}

/** 仅在 Robinhood 主网 Relay 成功后读取官方 USDG 余额。 */
export async function getRobinhoodUsdGBalance(address: string) {
  if (!isAddress(address)) throw new Error('无效的钱包地址');
  const calldata = `0x70a08231${address.slice(2).toLowerCase().padStart(64, '0')}`;
  const response = await fetch(ROBINHOOD_MAINNET_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'eth_call',
      params: [{ to: ROBINHOOD_USDG_ADDRESS, data: calldata }, 'latest'],
    }),
  });
  if (!response.ok) throw new Error('Robinhood RPC 余额查询失败');
  const payload = (await response.json()) as { result?: string; error?: { message?: string } };
  if (!payload.result) throw new Error(payload.error?.message || 'Robinhood RPC 未返回 USDG 余额');
  return formatTokenUnits(BigInt(payload.result).toString(), 6);
}
