export const proposalTranslations = {
  zh: {
    'prop-1': {
      title: '提高节点质押激励配额分配上限到 45%',
      description:
        '优化 AVM 创世池在 Uniswap 毕业后的 LP 分红参数，从平台运营池缩减 5% 配给质押节点运营商，使得运营商分红比例到达 45% 以最大限度鼓励多点去中心保障。',
    },
    'prop-2': {
      title: '优化 RiseAI 轻量边缘节点验证出块周期',
      description:
        '由于边缘计算集群波动，建议把区块核准窗口期。从原 100 个区块高度拉宽至 150 个区块，最大化减少非必要通信过耗，维持网路通畅。',
    },
    'prop-3': {
      title: '为 NodeX 联合曲线配置临时校正套利缓释垫',
      description:
        '为对冲突发性的二级跨链交易所滑点套利倒卖，提案允许自动调用 5% AVM 后备基金提供即时地板刚兑保护，稳定基本盘。',
    },
    'prop-4': {
      title: '拟定 Floor Anchor 外部迁移后 LP 收益结构比例',
      description:
        '在代币触发 100% 募资毕业向 Uniswap 跃迁后，重新规划分成：创始人 50%、节点 Staker 35%，剩余 15% 锁定为抗压保险保证金资产部。',
    },
    'prop-5': {
      title: '审查批准 LayerZero 多链消息桥接通道插件接口',
      description:
        '将 LayerZero 官方防范协议正式纳入毕业代币清算阶段的安全白名单中，打通资产多链交互通路。',
    },
    'prop-6': {
      title: '扩张 Nexus 预言机单周期采信节点到 12 核心验证商',
      description:
        '为了提供极具可信度的加权，建议将数据接收规模设定到 12 个分散式多链节点反馈，替换老旧的 8 个源。',
    },
    'prop-7': {
      title: '授权 Coral 主权算力群并入 RiseAI 路由主网',
      description:
        '白名单并入 Coral 服务商算力，依照一等节点规范分发密钥，扩充全网 20,000T 以上的零知识文件吞吐承兑深度。',
    },
    'prop-8': {
      title: '调低 Nexus 项目发起人毕业后分成扣点',
      description:
        '因前期硬件折旧回本已过，提议缩减创作者份额到 40%，对应补充到 40% 节点 stakers 中，多余 20% 流入平台。',
    },
  },
  en: {
    'prop-1': {
      title: 'Increase Node Staking Reward Allocation',
      description:
        'Adjust the AVM Genesis graduation pool fee splits to route 5% more from Platform Reserve back to Node Holders, setting Node Staker yield to 45% to maximize long-term decentralization.',
    },
    'prop-2': {
      title: 'Update Edge Node Verification Interval',
      description:
        'Modify the verifier verification block window. Sets verification epochs from 100 blocks to 150 blocks to reduce telemetry overhead on minor compute clusters.',
    },
    'prop-3': {
      title: 'Initiate Curve Trading Dynamic Buffer',
      description:
        'Unlock 5% supplementary reserves of the curve floor mechanism to counteract momentary arbitrage anomalies on secondary markets.',
    },
    'prop-4': {
      title: 'Redistribute LP split after graduation pool',
      description:
        'When FLOOR graduates, route 50% back into Creator reserves, 35% into Nodes, keeping 15% for Floor security insurance audits.',
    },
    'prop-5': {
      title: 'Approve Bridge Interoperability Hook',
      description:
        'Whitelist the LayerZero cross-chain message router as an official bridge hook on graduated liquidity modules.',
    },
    'prop-6': {
      title: 'Expand Multi-Oracle Weightings to 12 Feeds',
      description:
        'Enable expanded integration parameters incorporating 12 continuous validator feeds rather than the current standard of 8.',
    },
    'prop-7': {
      title: 'Add Coral Storage Nodes to Authorized Mesh',
      description:
        'Proposal to whitelist Coral compute cluster nodes inside the RiseAI regional storage routing mesh under class-A guidelines.',
    },
    'prop-8': {
      title: 'Adjust Nexus Creator Fee Allocation',
      description:
        'Revise LP splits post-graduation to provide Creator 40%, Nodes stakers 40%, and Platform reserves 20% down from initial parameters.',
    },
  },
} as const;

export const badgeTranslations = {
  zh: {
    'badge-1': {
      name: '创世守护者',
      description: '在联合定价曲线激活前，以种子 staker 身份完整申购首次节点发售密钥。',
    },
    'badge-2': {
      name: '不懈探索家',
      description: '向刚性地板防护储备金库锁入并 Pledge 累计超过 $10,000 等值资金。',
    },
    'badge-3': {
      name: '飞速腾飞者',
      description: '持有代币并亲自见证了通证储备突破上限，成功跃升 Uniswap 永续分润池。',
    },
    'badge-4': {
      name: '民主发言人',
      description: '在去中心化治理草案大厅中，投出累计 3 票或以上的关键决定票据。',
    },
    'badge-5': {
      name: '流动性大亨',
      description: '首次领回并提款由于运行验证密钥而在外部毕业池累计产生的多额 LP 分润。',
    },
    'badge-6': {
      name: '创世先锋',
      description: '利用自营无滑点曲线成功快速完成 10 笔以上的即时成交换单。',
    },
  },
  en: {
    'badge-1': {
      name: 'Early Anchor',
      description: 'Participated in a Node Offering filled sequence prior to Curve Activation.',
    },
    'badge-2': {
      name: 'Resilient Staker',
      description: 'Pledged more than $10,000 worth of tokens inside floor protection vaults.',
    },
    'badge-3': {
      name: 'Direct Graduater',
      description:
        'Held token positions active when the reserve scaled from Curve to graduated Uniswap Pool.',
    },
    'badge-4': {
      name: 'Democratic Voice',
      description: 'Voted on 3 or more parameter adjustment proposals in the Governance Hall.',
    },
    'badge-5': {
      name: 'Liquidity Patron',
      description: 'Collected supplementary LP Fee streams from graduated capsules.',
    },
    'badge-6': {
      name: 'Genesis Pioneer',
      description: 'Executed 10 or more secure bonding-curve trades with zero slippage.',
    },
  },
} as const;

export const auditTranslations = {
  zh: {
    'g-1': '全面验证智能合约气费安全防护逻辑（Gas Safety）。漏付风险彻底扫清，合约架构健康度良好。',
    'g-2': '完成最新区块扫描同步 [19841980 - 19842010]，准确解析并更新 3 笔创本联合曲线换算交易。',
    'g-3': '拦截多签待审参数 #19：正在初始化毕业项目向主网跨链桥接网关的对接多方审核指令。',
    'g-4': '全网对等网关网络抽测。美东主网时速 14ms，备份服务器 28ms，数据广播处于同步状态。',
    'g-5': '锁仓 Pledge 定时利率结算自动跑批。成功清算派送全网 128 个委托节点的累计奖励分红款。',
  },
  en: {
    'g-1': 'Comprehensive smart contract gas safety loop verified. Gas price stable.',
    'g-2': 'Scanned blocks [19841980 - 19842010]. Processed 3 bonding curve logs.',
    'g-3': 'Pending proposal #19: Transition graduated pool bridge hooks initialized.',
    'g-4': 'Validated nodes latency. Mainnet ping 14ms (US-East), backup ping 28ms.',
    'g-5': 'Pledge payout reward scheduler trigger finalized. Dispatched 128 items.',
  },
} as const;
