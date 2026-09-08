import {
  config,
  ensureCorrectChain,
  ensureWalletProvider,
  executeTxFlow,
  isApprovalRequiredPreflight,
  sendContractTransaction,
  submitRequiredApprovals,
  type TxParamsPayload,
} from '@packages/web3';

export async function sendPreparedContractTx(
  payload: Pick<TxParamsPayload, 'target' | 'calldata' | 'value' | 'chainId'>,
  expectedAddress?: string,
) {
  await ensureWalletProvider(expectedAddress);
  await ensureCorrectChain();
  if (!payload.target || !payload.calldata) {
    throw new Error('交易参数不完整');
  }
  if (payload.chainId != null && Number(payload.chainId) !== config.chainId) {
    throw new Error(`交易 chainId 与配置不一致：${payload.chainId} ≠ ${config.chainId}`);
  }
  return sendContractTransaction({
    target: payload.target,
    data: payload.calldata,
    value: payload.value,
    chainId: payload.chainId,
  });
}

export async function executeProjectActionTx(
  fetchParams: () => Promise<TxParamsPayload>,
  expectedAddress?: string,
) {
  let txParams = await fetchParams();
  if (isApprovalRequiredPreflight(txParams)) {
    await submitRequiredApprovals(txParams, { expectedAddress });
    txParams = await fetchParams();
  }
  return executeTxFlow(txParams, { expectedAddress });
}
