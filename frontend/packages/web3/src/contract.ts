import { SeedXProjectAbi } from './abi';
import { TOKEN_DECIMALS } from './config';
import { config, ensureWalletProvider, walletAddress, web3 } from './core';
import { movePointLeft, movePointRight } from './utils';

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
