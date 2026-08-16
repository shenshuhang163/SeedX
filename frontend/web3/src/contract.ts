import { SeedXProjectAbi } from './abi';
import { TOKEN_DECIMALS } from './config';
import { config, ensureWalletProvider, walletAddress, web3 } from './core';
import { isUnlimitedApprovalAmount, movePointLeft, movePointRight } from './utils';

function assertWeb3Ready() {
  if (!web3 || !walletAddress) {
    throw new Error('Wallet is not connected');
  }
}

export function getUsdtContract() {
  assertWeb3Ready();

  return new web3!.eth.Contract(config.UsdtAbi, config.UsdtAddress, {
    from: walletAddress,
  });
}

export function getPlatformContract() {
  assertWeb3Ready();

  return new web3!.eth.Contract(config.SeedXPlatformAbi, config.SeedXPlatformAddress, {
    from: walletAddress,
  });
}

export function getProjectContract(projectAddress: string) {
  assertWeb3Ready();

  return new web3!.eth.Contract(SeedXProjectAbi, projectAddress, {
    from: walletAddress,
  });
}

export async function getUsdtBalance(address?: string) {
  return getErc20Balance(config.UsdtAddress, address, config.UsdtDecimals);
}

export async function getErc20BalanceRaw(tokenAddress: string, owner?: string) {
  const target = owner || walletAddress;
  if (!target || !web3) return '0';

  const tokenContract = new web3.eth.Contract(config.UsdtAbi, tokenAddress);
  return (await tokenContract.methods.balanceOf(target).call()) as unknown as string;
}

export async function getErc20Balance(
  tokenAddress: string,
  owner?: string,
  decimals = config.UsdtDecimals,
) {
  const balance = await getErc20BalanceRaw(tokenAddress, owner);
  return movePointLeft(balance, decimals);
}

export async function getTokenBalance(projectAddress: string, address?: string) {
  const target = address || walletAddress;
  if (!target || !web3) return '0';

  const projectContract = new web3.eth.Contract(SeedXProjectAbi, projectAddress);
  const balance = (await projectContract.methods.balanceOf(target).call()) as unknown as string;

  // 项目 Token 固定 18 位；稳定币精度由 config.UsdtDecimals 单独处理
  return movePointLeft(balance as string, TOKEN_DECIMALS);
}

export async function getAllowance(tokenAddress: string, spender: string, owner?: string) {
  assertWeb3Ready();

  const ownerAddress = owner || walletAddress!;
  const tokenContract = new web3!.eth.Contract(config.UsdtAbi, tokenAddress, {
    from: walletAddress,
  });

  const allowance = (await tokenContract.methods.allowance(ownerAddress, spender).call()) as unknown as string;

  return allowance;
}

export async function approveToken(tokenAddress: string, spender: string, amount: string) {
  assertWeb3Ready();

  if (isUnlimitedApprovalAmount(amount)) {
    throw new Error('已拒绝无限授权，请刷新后使用精确额度授权');
  }

  const tokenContract = new web3!.eth.Contract(config.UsdtAbi, tokenAddress, {
    from: walletAddress,
  });

  return tokenContract.methods.approve(spender, amount).send({ from: walletAddress });
}

export async function transferUsdt(to: string, amount: string) {
  const usdtContract = getUsdtContract();
  const rawAmount = movePointRight(amount, config.UsdtDecimals);

  return usdtContract.methods.transfer(to, rawAmount).send({ from: walletAddress });
}

export async function mintTestUsdt(amount = '10000', expectedAddress?: string) {
  await ensureWalletProvider(expectedAddress);
  const usdtContract = getUsdtContract();
  const rawAmount = movePointRight(amount, config.UsdtDecimals);

  return usdtContract.methods.mint(walletAddress!, rawAmount).send({ from: walletAddress });
}

/** 读取项目固化的单笔上限与节点释放周期（勿用 Platform.scaleTiers 推断旧项目） */
export async function getTradeAndVestingConfig(projectAddress: string): Promise<{
  maxSingleTradeBps: number;
  nodeVestingCliffDuration: number;
  nodeVestingTotalDuration: number;
}> {
  const projectContract = getProjectContract(projectAddress);
  const result = (await projectContract.methods.tradeAndVestingConfig().call()) as {
    maxSingleTradeBps: string | number | bigint;
    nodeVestingCliffDuration: string | number | bigint;
    nodeVestingTotalDuration: string | number | bigint;
  };
  return {
    maxSingleTradeBps: Number(result.maxSingleTradeBps),
    nodeVestingCliffDuration: Number(result.nodeVestingCliffDuration),
    nodeVestingTotalDuration: Number(result.nodeVestingTotalDuration),
  };
}

/** 原子读取用户质押聚合仓位：(amount, debt, costBasis) */
export async function getPledgePosition(
  projectAddress: string,
  userAddress?: string,
): Promise<{ amount: string; debt: string; costBasis: string }> {
  assertWeb3Ready();
  const target = userAddress || walletAddress!;
  const projectContract = getProjectContract(projectAddress);
  const result = (await projectContract.methods.pledgePosition(target).call()) as {
    amount?: string | number | bigint;
    debt?: string | number | bigint;
    costBasis?: string | number | bigint;
    0?: string | number | bigint;
    1?: string | number | bigint;
    2?: string | number | bigint;
  };
  return {
    amount: String(result.amount ?? result[0] ?? '0'),
    debt: String(result.debt ?? result[1] ?? '0'),
    costBasis: String(result.costBasis ?? result[2] ?? '0'),
  };
}

/** claimableFees 已含 lazy 节点收益，勿再累加内部 accumulator */
export async function getClaimableFees(projectAddress: string, userAddress?: string) {
  assertWeb3Ready();
  const target = userAddress || walletAddress!;
  const projectContract = getProjectContract(projectAddress);
  return String(await projectContract.methods.claimableFees(target).call());
}

/** claimableTaxes 已含 lazy 节点收益，勿再累加内部 accumulator */
export async function getClaimableTaxes(projectAddress: string, userAddress?: string) {
  assertWeb3Ready();
  const target = userAddress || walletAddress!;
  const projectContract = getProjectContract(projectAddress);
  return String(await projectContract.methods.claimableTaxes(target).call());
}
