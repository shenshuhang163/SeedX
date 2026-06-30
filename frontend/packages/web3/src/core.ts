import Web3 from 'web3';

import { config } from './config';

export { config } from './config';
export type { Web3NetworkConfig } from './config';

export let walletAddress: string | undefined;
export let web3: Web3 | undefined;

export async function connectWallet(): Promise<string> {
  if (!window.ethereum) {
    throw new Error('Ethereum wallet is not installed');
  }

  const accounts = (await window.ethereum.request({
    method: 'eth_requestAccounts',
  })) as string[];

  walletAddress = accounts[0];
  web3 = new Web3(window.ethereum);

  await ensureCorrectChain();

  return walletAddress;
}

export async function getChainId(): Promise<string> {
  const chainId = (await window.ethereum!.request({ method: 'eth_chainId' })) as string;
  return chainId;
}

export async function ensureCorrectChain(): Promise<void> {
  const provider = window.ethereum;
  if (!provider) return;

  const currentChainId = (await provider.request({ method: 'eth_chainId' })) as string;
  if (currentChainId.toLowerCase() === config.chainIdHex.toLowerCase()) {
    return;
  }

  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: config.chainIdHex }],
    });
  } catch (error: any) {
    if (error?.code === 4902) {
      await provider.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: config.chainIdHex,
            chainName: config.chainName,
            nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
            rpcUrls: [config.rpcUrl],
            blockExplorerUrls: [config.explorerUrl],
          },
        ],
      });
      return;
    }

    throw error;
  }
}

export async function personalSign(message: string, address: string): Promise<string> {
  const signature = (await window.ethereum!.request({
    method: 'personal_sign',
    params: [message, address],
  })) as string;

  return signature;
}

export async function disconnectWallet(): Promise<void> {
  if (window.ethereum?.request) {
    try {
      await window.ethereum.request({
        method: 'wallet_revokePermissions',
        params: [{ eth_accounts: {} }],
      });
    } catch {
      // 部分钱包不支持 revoke，仅清理本地状态
    }
  }

  walletAddress = undefined;
  web3 = undefined;
}
