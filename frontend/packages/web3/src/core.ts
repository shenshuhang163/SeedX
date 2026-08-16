import Web3 from 'web3';

import { config } from './config';

export { config } from './config';
export type { Web3NetworkConfig } from './config';

export let walletAddress: string | undefined;
export let web3: Web3 | undefined;

export type WalletChangeHandler = (payload: {
  accounts: string[];
  chainId?: string;
  reason: 'accountsChanged' | 'chainChanged' | 'disconnect';
}) => void;

let walletChangeHandler: WalletChangeHandler | undefined;
let walletListenersBound = false;

function bindWalletListeners() {
  const provider = window.ethereum;
  if (!provider || walletListenersBound) return;
  walletListenersBound = true;

  provider.on?.('accountsChanged', (accounts: unknown) => {
    const list = Array.isArray(accounts) ? (accounts as string[]) : [];
    walletAddress = list[0];
    if (!list.length) {
      web3 = undefined;
    } else if (provider) {
      web3 = new Web3(provider);
    }
    walletChangeHandler?.({ accounts: list, reason: 'accountsChanged' });
  });

  provider.on?.('chainChanged', (chainId: unknown) => {
    const id = String(chainId || '');
    walletChangeHandler?.({
      accounts: walletAddress ? [walletAddress] : [],
      chainId: id,
      reason: 'chainChanged',
    });
  });

  provider.on?.('disconnect', () => {
    walletAddress = undefined;
    web3 = undefined;
    walletChangeHandler?.({ accounts: [], reason: 'disconnect' });
  });
}

/** 注册钱包账户/网络变化回调；应用层应清空报价并重新 SIWE */
export function onWalletChange(handler: WalletChangeHandler) {
  walletChangeHandler = handler;
  bindWalletListeners();
}

export async function getActiveAccount(): Promise<string | undefined> {
  if (!window.ethereum) return undefined;
  const accounts = (await window.ethereum.request({
    method: 'eth_accounts',
  })) as string[];
  return accounts[0];
}

/** 从已授权的钱包扩展恢复 web3 实例（刷新页面后会话存在但模块状态未初始化） */
export async function ensureWalletProvider(expectedAddress?: string): Promise<string> {
  if (!window.ethereum) {
    throw new Error('Wallet is not connected');
  }

  bindWalletListeners();

  const accounts = (await window.ethereum.request({
    method: 'eth_accounts',
  })) as string[];

  const active = accounts[0];
  if (!active) {
    throw new Error('Wallet is not connected');
  }

  if (expectedAddress && active.toLowerCase() !== expectedAddress.toLowerCase()) {
    throw new Error('钱包账户与登录会话不一致，请重新连接并签名登录');
  }

  walletAddress = active;
  if (!web3) {
    web3 = new Web3(window.ethereum);
  }

  return walletAddress;
}

export async function connectWallet(): Promise<string> {
  if (!window.ethereum) {
    throw new Error('Ethereum wallet is not installed');
  }

  const accounts = (await window.ethereum.request({
    method: 'eth_requestAccounts',
  })) as string[];

  walletAddress = accounts[0];
  web3 = new Web3(window.ethereum);
  bindWalletListeners();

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
            nativeCurrency: config.nativeCurrency,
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
