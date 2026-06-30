/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect } from 'react';
import { Project, Proposal, Message, Badge, TxHistory, AdminSystemStatus, AuditLog } from './types';

export type LanguageType = 'zh' | 'en';

interface LanguageContextProps {
  lang: LanguageType;
  setLang: (lang: LanguageType) => void;
  t: (key: string) => string;
  localizeProject: (p: Project) => Project;
  localizeProposal: (p: Proposal) => Proposal;
  localizeTimelineItem: (item: any) => any;
  localizeBadge: (bdg: Badge) => Badge;
  localizeMessage: (msg: Message) => Message;
  localizeAuditLog: (log: AuditLog) => AuditLog;
}

const LanguageContext = createContext<LanguageContextProps | undefined>(undefined);

// Core System UI Translations Dictionary
const translations: Record<LanguageType, Record<string, string>> = {
  zh: {
    // Navigation
    'brand.launchpad': '发行平台',
    'brand.sub': '概念展第三版',
    'nav.protocol': '协议首页',
    'nav.projects': '项目广场',
    'nav.launch': '发布市场',
    'nav.governance': '社区治理',
    'nav.dashboard': '个人资产',
    'nav.operations': '运维中心',
    'wallet.disconnect': '断开钱包',
    'wallet.connect': '模拟连接钱包',

    // Hero Section
    'hero.badge': '第三代通证发射范式',
    'hero.title.part1': '安全底线支撑的',
    'hero.title.part2': '去中心代币发行',
    'hero.subtitle': '结合 AVM 价格曲线、验证节点锁仓和毕业清算外部池，为区块链 Web3 创新资产提供不可击穿的流动性地板与防砸盘保护。',
    'hero.btn.launch': '体验项目发射',
    'hero.btn.projects': '浏览演示项目',
    'hero.btn.governance': '参与社区治理',
    'hero.lifecycle.router': 'AVM 周期控制器',
    'hero.current.phase': '当前阶段',
    'hero.phase.escrow': '节点配售托管中',
    'hero.phase.deploy': '配置部署',
    'hero.phase.graduated': '毕业迁移 V3',

    // Value Propositions (Why AVM)
    'why.section.tag': '底层机制保证',
    'why.section.title': '为散户与项目方打造的双重防护网',
    'why.section.sub': '传统的项目发行往往缺乏对二级市场的防护，而 AVM 引入了链上托管锁定参数以强制执行价格兜底。',
    'why.card1.title': '不可跌破的地板价',
    'why.card1.desc': 'AVM 内建储备库储备金算法。即使在最极端的情况下遭遇二级巨鲸抛售，持有者也随时拥有一键全额回购的地盘价刚性兑付保护。',
    'why.card1.foot': '储备金剛性底层回购机制',
    'why.card2.title': '内建联合曲线交易',
    'why.card2.desc': '资产启动后即接入特定的 AVM 联合曲线模型，无第三方做市商操盘。交易深度稳定，滑点根据实时资产配额算法自主闭合。',
    'why.card2.foot': '动态联合曲线自动兑算',
    'why.card3.title': '毕业迁移 Uniswap',
    'why.card3.desc': '当代币交易触达设定的供给阶段，智能托管将销毁所有未售供给，并自动全额转移托管流动性至 Uniswap V3 形成永续分润胶囊。',
    'why.card3.foot': 'LP 分润和外部池迁移桥接',

    // General Stats
    'stats.launched': '已激活发行项目',
    'stats.volume': '模拟累积交易额',
    'stats.participants': '活跃节点验证人',
    'stats.graduated': '成功毕业外部池',

    // Spotlight Segment
    'carousel.tag': '推荐优质发射',
    'carousel.head': '精选项目聚焦栏',
    'carousel.desc': '在此观测每一个基于 AVM 安全周期逐步长大的模型标本，点击以下任意卡片即可进入项目详情舱页。',
    'carousel.of': '共',
    'carousel.id': '项目识别码',
    'carousel.open': '打开项目详情台',
    'carousel.progression': '经济生命力演进进度：',
    'carousel.total.nodes': '总共规划节点许可证：',
    'carousel.sold.nodes': '当前已被申购许可证：',
    'carousel.vault.reserves': '协议托管储备金可用额：',
    'carousel.sponsor': '项目发起人地址：',

    // Projects Hall
    'hall.title': '高维资产发射长廊',
    'hall.desc': '实时监测链上价格走势，申购节点许可证进行质押，或追踪已登录外部 Uniswap 交易池的成熟通证。',
    'hall.filter.all': '显示全部',
    'hall.filter.node': '节点申购中',
    'hall.filter.curve': '联合曲线交易中',
    'hall.filter.graduated': '已顺利毕业',
    'hall.card.price': '当前兑换估值',
    'hall.card.floor': '兜底价格标准',
    'hall.card.staked': '总存仓质押数',
    'hall.card.apy': '持仓质押奖励 APY',
    'hall.card.navigate': '控制台详情舱',

    // Project Detail (Cockpit)
    'detail.back': '返回项目大厅',
    'detail.interactive': '实时数据监控舱',
    'detail.tag.upcoming': '即将开启',
    'detail.tag.nodesale': '节点募集阶段',
    'detail.tag.curve': '联合曲线交易阶段',
    'detail.tag.graduated': '已独立毕业 V3',
    'detail.faucet.msg': '探测到钱包备用资金不足？在仪表板页面一键补充 10,000 美元模拟资金重试。',
    'detail.curve.visual': '联合定价兑换曲线图 (ASSETS)',
    'detail.curve.math': '联合曲线控制方程',
    'detail.curve.y': '当前对应价值量',
    'detail.curve.back': '地板底线兑付价格',
    'detail.trade': '联合曲线去中心化兑换套件',
    'detail.trade.buy': '买入',
    'detail.trade.sell': '卖出',
    'detail.trade.pay': '支付',
    'detail.trade.receive': '获得',
    'detail.trade.est': '预期由于大单交易引起的价格滑点：',
    'detail.trade.fee': '扣除 0.3% 协议路由手续费已分流给节点 stakers：',
    'detail.node.purchase': '去中心化节点委托配售套件',
    'detail.node.desc': '申购节点不仅支持基础网络运行，更能实时瓜分毕业生池永续 LP 套利手续费分润。',
    'detail.node.own': '您的钱包已取得的节点资格：',
    'detail.node.price': '节点单价',
    'detail.node.qty': '申购数量',
    'detail.node.cost': '需结算估总价',
    'detail.node.buybtn': '签名并买入节点',
    'detail.node.full': '该项目验证节点份额已售罄',
    'detail.node.empty': '尚未连接钱包',
    'detail.pledge.title': '流动性通证质押增量仓',
    'detail.pledge.desc': '随时投入您的代币安全锁定至储备库中，以支持网络出块校验，从而赚取高额的链上权益收益。',
    'detail.pledge.balance': '钱包最大持有',
    'detail.pledge.staked': '您质押中的仓位',
    'detail.pledge.btn': '抵押代币',
    'detail.pledge.unbtn': '一键解抵押',
    'detail.splits.title': '永续 LP 毕业收益分成率',
    'detail.splits.desc': '当项目达成募资目标毕业后，在 Uniswap 产生的 LP 交易费用会永久按照如下锁定权重实时流向接收器。',
    'detail.splits.node': '节点运营商分润占比',
    'detail.splits.creator': '创始人创作者占比',
    'detail.splits.platform': '平台储备维护占比',
    'detail.timeline.title': '项目实时动态纪要',
    'detail.timeline.sub': '由区块链索引器解析到的近期大单、节点发行与治理提交。',

    // Create Project View
    'create.title': '项目孵化发布引擎',
    'create.desc': '量身定制您的通证资产。设定募集上限、节点许可证和收益分配比例，依托 AVM 刚性地板算法扫除投资顾虑。',
    'create.step.identity': '项目信息',
    'create.step.scale': '募集规模',
    'create.step.economics': '节点设计',
    'create.step.brand': '品牌风格',
    'create.step.confirm': '确认发布',
    'create.form.name': '代币项目全称',
    'create.form.symbol': '代币短代号 (Ticker)',
    'create.form.pitch': '代币一句话口号 (Elevator Pitch)',
    'create.form.details': '项目长篇故事与详细叙事 (选填)',
    'create.form.raise': 'COLLATERAL 目标募资储备金 ($)',
    'create.form.supply': '代币最大发行硬顶数量',
    'create.form.scale.desc': '根据抵押募集目标和代币最大核销极限，AVM 清算算法会将兑换曲线的安全承兑底价设定为',
    'create.form.node.price': '单个节点许可证售价 (USDC)',
    'create.form.node.total': '全网规划发行的节点质押秘钥总数',
    'create.form.node.apy': '预期质押 APY 回报率',
    'create.form.brand.title': '选择为您定制的视觉艺术风格主题',
    'create.form.confirm.title': '终审您的发布协议链上代码',
    'create.form.confirm.desc': '上述基础资产设定即刻发布入 AVM 智能合约池，成为坚不可摧的底层矩阵。',
    'create.form.dis': '模拟连接断开：请先连接您的模拟钱包再触发发布底层操作。',
    'create.form.dis.btn': '快速连接钱包',
    'create.form.con': '钱包已就绪：发布流程将获取 0xDemoWallet...99AA 的安全数字签名进行合约实例化。',
    'create.btn.back': '上一步',
    'create.btn.next': '继续',
    'create.btn.deploy': '发布并运行代币协议',
    'create.loading.title': '正在部署并运行代币底层合约',
    'create.preview.title': '代币动态实时快照',
    'create.preview.sec': '创世项目发射卡配置',
    'create.preview.foot': '参数结算刚底',
    'create.preview.info': 'AVM 技术协议会在节点首发售罄后，实时向公众释放价格上升曲线对价，项目方无需任何流动性费用注资。',

    // Governance View
    'gov.title': '去中心化提案治理大厅',
    'gov.desc': ' staker 与持币人行使决策权的最前线。可微调任何项目的代币参数、LP 分润比并实时提交链上生效。',
    'gov.btn.open': '提议更改关键参数',
    'gov.pwr': '您的钱包预计持有 staker 被动总算力：',
    'gov.voters': '票数',
    'gov.form.title': '快速建立提案更改草案',
    'gov.form.p': '关联项目',
    'gov.form.t': '更改提案标题',
    'gov.form.d': '变更理据阐述',
    'gov.form.cat': '分类设定',
    'gov.form.cat.p': '资产模型运作机制与流动参数变更',
    'gov.form.cat.f': 'Uniswap 分红在节点、创始和平台间的分配变更',
    'gov.form.p1': '节点运营商分红新配比 (%)',
    'gov.form.p2': '创始人创作者分红新配比 (%)',
    'gov.form.p3': '平台储备维护保障新配比 (%)',
    'gov.form.btn': '向全网发送该提案',
    'gov.card.proposer': '提议者地址：',
    'gov.card.end': '投票截止结算期：',
    'gov.card.category': '提案板块：',
    'gov.card.vote.for': '支持 (票)',
    'gov.card.vote.against': '反对 (票)',
    'gov.card.btn.for': '投出支持票 (+42万票)',
    'gov.card.btn.against': '投出反对票 (+42万票)',
    'gov.card.status.active': '开展中',
    'gov.card.status.queued': '排队执行',
    'gov.card.status.executed': '已顺利执行',
    'gov.card.status.defeated': '提案未通过',

    // Dashboard View
    'dash.title': '自主链上资产档案',
    'dash.val': '全仓兑付评估总估值',
    'dash.val.sub': '系统自动将您持有的所有 AVM 通证、USDC 与衍生节点密钥，经过曲线折中加权汇总的总美元价值。',
    'dash.btn.refill': '模拟领取 10,000 美元 USDC 测试水龙头',
    'dash.balances': '资产额度分屏分类账簿',
    'dash.balances.usdc': '可用 USDC 现金存额',
    'dash.balances.avm': '钱包持有的 $AVM 现货代币',
    'dash.balances.val': '约等价于：',
    'dash.nodes.title': '有效验证节点秘密许可证持有数',
    'dash.nodes.sub': '当前钱包共在以下节点池部署。',
    'dash.nodes.sync': '质押许可证集群监控：良好',
    'dash.fees.title': '未提取的 AVM 系统 LP 实时分红',
    'dash.fees.sub': '由于您持有节点密钥，毕业池产生的手续费正在被源源不断捕获：',
    'dash.fees.btn': '顺畅提币到钱包',
    'dash.fees.loading': '签名广播中...',
    'dash.tx': '钱包近期资金流通账',
    'dash.badges.title': '成就星币探索勋章',
    'dash.badges.sub': '勋章记录了您在联合曲线、节点网络和投票治理中达成的重要里程碑。',
    'dash.badges.unlocked': '已解锁勋章',

    // Admin View
    'admin.title': '区块链运维底层交互终端',
    'admin.desc': '系统极速诊断调试模块。观察微服务状态，强制触发压力测试，或通过多签托管接口调配测试资金参数。',
    'admin.settings.title': '智能合约沙箱环境控制',
    'admin.settings.desc': '通过调试旋钮在沙箱模拟器中注入特定的测试网络波动和区块安全限制。',
    'admin.settings.skip': '绕过外部黑底黑名单地址审计验证',
    'admin.rpc.title': 'RPC 分布式连接采样测试',
    'admin.rpc.desc': '对多地区去中心化网关的 ping 定时请求往返做健康采样，并实时显示在健康底贴。',
    'admin.rpc.btn': '网络测速',
    'admin.index.title': '强制触发分类账索引重构',
    'admin.index.desc': '要求索引器重新扫描创世以来的所有代币事件，补齐偶发性在联合曲线中的区块微小遗漏。',
    'admin.index.h': '当前绝对区块高度：',
    'admin.index.btn': '索引全扫描',
    'admin.smoke.title': '创世合约抗压测试验证',
    'admin.smoke.desc': '利用高并发并发重入性套利机器人压力碰撞 AVM 保险箱，检测资金是否会发生流出。',
    'admin.smoke.btn': '防泄漏注入',
    'admin.multisig.title': '平台多签安全管理决策队列',
    'admin.multisig.tag': '等待多签人签名',
    'admin.multisig.btn': '多签共同授权签字',
    'admin.log.title': '守护后台微服务日志输出终端',
    'admin.log.sub': '正在监听区块，实时分析 AVM 流动池参数异动...',

    // System Notifications Widget
    'notif.title': '消息中心',
    'notif.unread': '条未读'
  },
  en: {
    // Navigation
    'brand.launchpad': 'Launchpad',
    'brand.sub': 'Brand Exhibition v3',
    'nav.protocol': 'Protocol',
    'nav.projects': 'Projects',
    'nav.launch': 'Launch Market',
    'nav.governance': 'Governance',
    'nav.dashboard': 'Dashboard',
    'nav.operations': 'Operations',
    'wallet.disconnect': 'Disconnect Wallet',
    'wallet.connect': 'Simulate Wallet',

    // Hero Section
    'hero.badge': 'Third Paradigm Architecture',
    'hero.title.part1': 'Launch Markets',
    'hero.title.part2': 'With a Floor',
    'hero.subtitle': 'Combining AVM pricing curves, active validation nodes, and graduated external pools to provide an impenetrable liquidity floor and rug-proof protection for novel Web3 assets.',
    'hero.btn.launch': 'Experience Project Launch',
    'hero.btn.projects': 'Browse Demo Projects',
    'hero.btn.governance': 'Browse Governance Loops',
    'hero.lifecycle.router': 'AVM Lifecycle Router',
    'hero.current.phase': 'Current Phase',
    'hero.phase.escrow': 'Auto-Escrow Node Sale',
    'hero.phase.deploy': 'Config Deploy',
    'hero.phase.graduated': 'Graduated V3',

    // Value Propositions (Why AVM)
    'why.section.tag': 'Architectural Guarantees',
    'why.section.title': 'A Launch Path Designed for Floor Protection',
    'why.section.sub': 'Traditional launchpads sell tokens with static reserves. AVM introduces persistent lock parameters to reinforce economic security.',
    'why.card1.title': 'Impenetrable Floor Price',
    'why.card1.desc': 'The AVM reserve algorithms lock the floor price dynamically. Even under severe post-launch sell pressure, holders are guaranteed a 100% reserve-backed buyback.',
    'why.card1.foot': 'Hard Vault Backing',
    'why.card2.title': 'Bonding Curve Swaps',
    'why.card2.desc': 'The platform executes a local AVM mathematical model. No external market makers are required. Slip is bound natively from the very first token.',
    'why.card2.foot': 'Dynamic Bonding curve',
    'why.card3.title': 'Graduation Pool Adapter',
    'why.card3.desc': 'Once the curve capacity is reached, the system auto-migrates pooled reserves to Uniswap V3, burning excess tokens and creating dynamic staker fee capsules.',
    'why.card3.foot': 'Graduation Pool Adapter',

    // General Stats
    'stats.launched': 'Projects Launched',
    'stats.volume': 'Simulated Volume',
    'stats.participants': 'Node Participants',
    'stats.graduated': 'Graduated Pools',

    // Spotlight Segment
    'carousel.tag': 'Featured Launches',
    'carousel.head': 'Interactive Spotlight',
    'carousel.desc': 'Experience the simulated project progression model here. Select any active card below to analyze.',
    'carousel.of': 'of',
    'carousel.id': 'ID',
    'carousel.open': 'Open Interactive Cockpit',
    'carousel.progression': 'Economic Progression:',
    'carousel.total.nodes': 'Total Planned Nodes:',
    'carousel.sold.nodes': 'License Subscribed:',
    'carousel.vault.reserves': 'Protocol Vault reserves:',
    'carousel.sponsor': 'Launch Sponsor:',

    // Projects Hall
    'hall.title': 'Interactive Launch Hall',
    'hall.desc': 'Analyze dynamic price indexes, buy node license keys, stake pledges, or monitor graduated Uniswap pools.',
    'hall.filter.all': 'Show All',
    'hall.filter.node': 'Nodes Sale',
    'hall.filter.curve': 'Curve Active',
    'hall.filter.graduated': 'Graduated',
    'hall.card.price': 'Value index',
    'hall.card.floor': 'Floor standard',
    'hall.card.staked': 'Staked Total',
    'hall.card.apy': 'Pledge rewards',
    'hall.card.navigate': 'Navigate Cockpit Console',

    // Project Detail (Cockpit)
    'detail.back': 'Back to Projects',
    'detail.interactive': 'Interactive Monitor Cockpit',
    'detail.tag.upcoming': 'Upcoming',
    'detail.tag.nodesale': 'Node Offering Stage',
    'detail.tag.curve': 'Bonding Swapping Stage',
    'detail.tag.graduated': 'Graduated Uniswap Pool',
    'detail.faucet.msg': 'Detecting insufficient testing reserves inside your wallet? Go to Dashboard to top up $10,000 USDC.',
    'detail.curve.visual': 'Bonding curve valuation chart (ASSETS)',
    'detail.curve.math': 'Curve Governing Formula',
    'detail.curve.y': 'Current Value Index',
    'detail.curve.back': 'Guaranteed Floor Price',
    'detail.trade': 'Bonding Curve Decentered Swap Suite',
    'detail.trade.buy': 'BUY',
    'detail.trade.sell': 'SELL',
    'detail.trade.pay': 'Pay',
    'detail.trade.receive': 'Receive',
    'detail.trade.est': 'Expected price slippage matching active pool weightings:',
    'detail.trade.fee': '0.3% split fee routed dynamically to decentralized staker keys:',
    'detail.node.purchase': 'Node Key Subscription Console',
    'detail.node.desc': 'Purchasing node keys directly unlocks validation capabilities, routing LP transaction fees perpetual split payouts.',
    'detail.node.own': 'License keys owned by your wallets:',
    'detail.node.price': 'Node unit Price',
    'detail.node.qty': 'Purchase quantity',
    'detail.node.cost': 'Settled price total',
    'detail.node.buybtn': 'Authorize & Buy Node Key',
    'detail.node.full': 'Validation slots fully sold out',
    'detail.node.empty': 'Please connect demo wallet',
    'detail.pledge.title': 'Yield-Pledging Escrow Portal',
    'detail.pledge.desc': 'Stake your active tokens into the sovereign protection vaults to secure transactions and earn staking APY metrics.',
    'detail.pledge.balance': 'Avail Wallet Holding',
    'detail.pledge.staked': 'Escrowed staking stake',
    'detail.pledge.btn': 'Pledge Tokens',
    'detail.pledge.unbtn': 'Unpledge Tokens',
    'detail.splits.title': 'Continuous Graduation LP splits',
    'detail.splits.desc': 'Upon graduation, transaction fees gathered from external pools are continuously splitted to stakeholders.',
    'detail.splits.node': 'Node operators revenue split',
    'detail.splits.creator': 'Creator founder revenue split',
    'detail.splits.platform': 'Platform reserves allocation',
    'detail.timeline.title': 'Platform Operational Ledger',
    'detail.timeline.sub': 'Decalared swaps, staking operations, node subscriptions, and community parameters ballots.',

    // Create Project View
    'create.title': 'Launch Market Engine',
    'create.desc': 'Design parameters, secure backing reserve ratios, and unlock curves. Let the automated AVM floor protection guarantee seed confidence.',
    'create.step.identity': 'Identity',
    'create.step.scale': 'Scale',
    'create.step.economics': 'Economics',
    'create.step.brand': 'Brand Theme',
    'create.step.confirm': 'Confirm Preview',
    'create.form.name': 'Name of Brand Item',
    'create.form.symbol': 'Ticker Symbol',
    'create.form.pitch': 'Elevator Pitch / Summary',
    'create.form.details': 'Deep Project Narrative Details (Optional)',
    'create.form.raise': 'COLLATERAL RAISE TARGET USD ($)',
    'create.form.supply': 'MAXIMUM TOKEN EMISSION LIMIT',
    'create.form.scale.desc': 'Based on your Collateral Target and maximum emission parameters, the dynamic AVM launch algorithms will anchor a baseline return value of',
    'create.form.node.price': 'Single License Node Price (USDC)',
    'create.form.node.total': 'Total Deployable Node Licenses',
    'create.form.node.apy': 'ESTIMATED APY REWARD FROM GRADUATION FEES',
    'create.form.brand.title': 'Configure Premium Brand Theme',
    'create.form.confirm.title': 'Review Launch Architecture Parameters',
    'create.form.confirm.desc': 'Upon final validation, the smart contracts are initialized and deployed straight to the AVM network ledger.',
    'create.form.dis': 'Provider Disconnected: You must connect your wallet before launching novel tokens.',
    'create.form.dis.btn': 'Connect Wallet Code',
    'create.form.con': 'Wallet Linked: Dynamic signature will be fetched from 0xDemoWallet...99AA during simulated deploy.',
    'create.btn.back': 'Back',
    'create.btn.next': 'Continue',
    'create.btn.deploy': 'Deploy Simulated Token',
    'create.loading.title': 'Launching Dynamic Token Contraints',
    'create.preview.title': 'Dynamic Live Preview',
    'create.preview.sec': 'Spotlight Initializer Card',
    'create.preview.foot': 'Hard Settle Valuation',
    'create.preview.info': 'AVM launches guarantee high-protection token backing curves. Swaps activate immediately after node offering slots fill.',

    // Governance View
    'gov.title': 'Operations & Voting Hall',
    'gov.desc': 'Primary hub for stakers and token holders to cast votes, adjust fees split curves, and submit parameter adjustments directly.',
    'gov.btn.open': 'Propose Parameter Adjustment',
    'gov.pwr': 'Staking Weight backing your ballots:',
    'gov.voters': 'Votes',
    'gov.form.title': 'Create New Governance Ballot Proposal',
    'gov.form.p': 'Target Project Symbol',
    'gov.form.t': 'Ballot/Proposal title',
    'gov.form.d': 'Detailed description & rationale',
    'gov.form.cat': 'Classification',
    'gov.form.cat.p': 'System parameter controls & security constants',
    'gov.form.cat.f': 'Graduated LP Splits allocation adjustments',
    'gov.form.p1': 'New Node Operators allocation (%)',
    'gov.form.p2': 'New Founder Creator allocation (%)',
    'gov.form.p3': 'New Platform Reserve allocation (%)',
    'gov.form.btn': 'Broadcast Ballot to Ledger',
    'gov.card.proposer': 'Proposer:',
    'gov.card.end': 'EndTime Threshold:',
    'gov.card.category': 'Category:',
    'gov.card.vote.for': 'Votes For',
    'gov.card.vote.against': 'Votes Against',
    'gov.card.btn.for': 'Cody Ballot FOR (+420K votes)',
    'gov.card.btn.against': 'Cody Ballot AGAINST (+420K votes)',
    'gov.card.status.active': 'Active',
    'gov.card.status.queued': 'Queued',
    'gov.card.status.executed': 'Executed',
    'gov.card.status.defeated': 'Defeated',

    // Dashboard View
    'dash.title': 'Sovereign Asset Portfolio',
    'dash.val': 'USD Valuation',
    'dash.val.sub': 'Calculating aggregate rates across USD wallets, active tokens balances, and dynamic curve-adjusted market quotes.',
    'dash.btn.refill': 'Refill $10,000 USDC Faucet',
    'dash.balances': 'Balances Ledger',
    'dash.balances.usdc': 'USDC Reserve Balance',
    'dash.balances.avm': 'AVM Genesis Holdings',
    'dash.balances.val': 'Value:',
    'dash.nodes.title': 'Node Holdings & LP Splits',
    'dash.nodes.sub': 'Active key licences currently backing active computing blocks.',
    'dash.nodes.sync': 'Staker Licences Sync: Active',
    'dash.fees.title': 'Unclaimed dynamic LP Split fees',
    'dash.fees.sub': 'Continuous payout fees harvested from active liquidity pools:',
    'dash.fees.btn': 'Claim to Wallet',
    'dash.fees.loading': 'Broadcasting...',
    'dash.tx': 'Transaction Ledger',
    'dash.badges.title': 'Achievement & Badges Wall',
    'dash.badges.sub': 'Ranks accumulate dynamically as you interact with platform curves, nodes, and split parameters.',
    'dash.badges.unlocked': 'UNLOCKED',

    // Admin View
    'admin.title': 'Operations & Verification Terminal',
    'admin.desc': 'Observe block synchronizations, execute gas safety smoke benchmarks, or sign multisig queues directly through automated consensus emulators.',
    'admin.settings.title': 'Contract Guard Configuration',
    'admin.settings.desc': 'Tune gas-usage profiles and consensus safety conditions executed inside simulated block sandboxes.',
    'admin.settings.skip': 'Skip sandbox graylist check',
    'admin.rpc.title': 'RPC latency check',
    'admin.rpc.desc': 'Sample roundtrip latency values for node coordination across geo-distributed US-East routers.',
    'admin.rpc.btn': 'Probe',
    'admin.index.title': 'Sync index rebuild',
    'admin.index.desc': 'Execute custom sweeps to fetch logs on the block height database, indexing missing curve swappings.',
    'admin.index.h': 'INDEX HEIGHT:',
    'admin.index.btn': 'Sweep',
    'admin.smoke.title': 'Smoke-Loop Gas analysis',
    'admin.smoke.desc': 'Simulate high-concurrency reentrancy stress vectors across active AVM Vault contract instances.',
    'admin.smoke.btn': 'Benchmark',
    'admin.multisig.title': 'Multisig Authorization queue',
    'admin.multisig.tag': 'Awaiting multi-sig',
    'admin.multisig.btn': 'Authorize Sign',
    'admin.log.title': 'Operational Log Output terminal',
    'admin.log.sub': 'Listening for ledger triggers epochs... Output buffers streaming active.',

    // System Notifications Widget
    'notif.title': 'Platform Messages',
    'notif.unread': 'unread'
  }
};

// Dynamic data translator dictionary
// Let's create project mapping records
const projectTranslations: Record<LanguageType, Record<string, { name: string; description: string; details: string }>> = {
  zh: {
    'avm-token': {
      name: 'AVM 创世共识协议',
      description: '驱动 AVM 联合曲线池防御、防砸盘储备锁和分布式事务路由的核心基础通证。',
      details: 'AVM 创世协议是整个流动性保护网的核心，保障价格深度刚性承兑，系统回扣所得服务费均按权重流向 stakers 节点。'
    },
    'rise-ai': {
      name: 'RiseAI 算力治理网络',
      description: '去中心化高性能算力额度通证，价格根据联合曲线实时响应算力资源租用需求进行调节。',
      details: 'RiseAI 通过边缘硬件和许可密钥组织服务器集群，开发者根据算力绑定价格，实现完全去中心化的硬件算力套期。'
    },
    'node-x': {
      name: 'NodeX 矩阵协议实验室',
      description: '前沿的零知识对等数据库，提供跨链存储、防伪校验以及分布式 ZK 证明证明保障。',
      details: 'staker 开启本地 NodeX 处理请求，赚取即时打包手续费，通证自带 AVM 曲线调节能力，滑点基本实现无限小。'
    },
    'floor-pro': {
      name: 'Floor 锚定防砸盘协议',
      description: '动态代币金库系统，将二级价格直接与托管保证金池挂钩，提供无上限刚底兜底退出标准。',
      details: '在二级由于投机分子砸盘时，金库自带买入机制，直接在退税口岸吃满全部抛售，为创投天使提供终极本金保护。'
    },
    'violet-orbit': {
      name: 'Violet Orbit 卫星代理网',
      description: '由分布式小星节点组成的通讯带宽中介，通过 AVM 上传遥感数据进行通证定价与交易。',
      details: 'Violet Orbit 太空传感器直接对接 AVM 自主曲线流动性模型。支持陆地基站实时用 ORBIT 清算带宽开箱。'
    },
    'hyper-flow': {
      name: 'HyperFlow Streaming L3 侧链',
      description: '极高周转的超廉 L3 小额付款流水线。专为在线游戏道具循环及微小账款实时流打造。',
      details: 'HyperFlow 通过曲线高流动性，确保在三层架构上产生数万 QPS 快结保障，将交易滑点和气费锁牢在微毫。'
    },
    'solv-mesh': {
      name: 'SolvMesh 主权数据联邦',
      description: '零信任主权公司架构认证器，将企业内网身份与无许可公链建立极高强度的加密学挂钩。',
      details: 'SolvMesh 规避臃肿的国家注册商机制，通过 AVM 平和的上升换购曲线分配本币身份标识符，支持弹性自主命名。'
    },
    'nexus-index': {
      name: 'Nexus 主动价格喂价预言机',
      description: '多链联合预言机验证集群，持续向 AVM 合约喂送参考加权估值，调节底层地价。',
      details: 'Nexus 驱动实时防砸盘价格检测计，保障底层买断和回购的科学性，防范滑点套利套路。'
    }
  },
  en: {
    'avm-token': {
      name: 'AVM Genesis Protocol',
      description: 'The foundation layer token powering AVM Curve liquidity protections and multi-node transaction routing.',
      details: 'AVM Genesis is the baseline protocol of the network. It handles the deployment mechanics, curve math guarantees, and feeds initial fees back into the node-staker ecosystem. Supported by custom floor-price mechanics, it guarantees consistent value backing through simulated on-chain reserve locking.'
    },
    'rise-ai': {
      name: 'RiseAI Cognitive Network',
      description: 'Decentralized compute-credit tokens that auto-rebalance through curve pricing relative to aggregate compute demand.',
      details: 'RiseAI distributes high-performance computing resources using local nodes. Compute suppliers stake RISEAI tokens to obtain node licensing, whereas developers buy computing power through the dynamic AVM bonding curve, establishing an elastic pricing loop connected to real hardware utilization.'
    },
    'node-x': {
      name: 'NodeX Matrix Labs',
      description: 'An advanced cluster protocol providing edge database hosting and zero-knowledge state-proof guarantees.',
      details: 'NodeX is a zero-knowledge edge data warehouse. Stakers operate local NodeX instances, earning dynamic fees while verifying client data proofs. The curve facilitates immediate utility scaling, ensuring zero transaction slippage for edge cloud integrations.'
    },
    'floor-pro': {
      name: 'Floor Anchor Protocol',
      description: 'Dynamic vault system linking capital reserves directly to stable index thresholds, ensuring hard price-back guarantees.',
      details: 'Floor Anchor Protocol serves as an escrow standard. It leverages its backing pools on the AVM launchpad to buy back tokens automatically if market pricing approaches index-floor limits, offering absolute safety rails to pre-market seed investors.'
    },
    'violet-orbit': {
      name: 'Violet Orbit Space',
      description: 'A community mesh satellite constellation proxying satellite telemetry bandwidth directly onto sovereign ledgers.',
      details: 'Violet Orbit delivers premium space-bound data proxies. Bandwidth consumers can exchange real telemetry packages directly via the Orbit curve, utilizing distributed orbit stakers on Earth to buffer satellite package packets.'
    },
    'hyper-flow': {
      name: 'HyperFlow Streaming L3',
      description: 'An ultra-cheap transaction pipelining engine designed for micro-payment networks and virtual game loops.',
      details: 'HyperFlow scales network communication of micro-payments. It uses AVM curve liquidity to back fast settlement guarantees across layer-three networks.'
    },
    'solv-mesh': {
      name: 'Sovereign SolvMesh',
      description: 'A sovereign identity and data mesh linking zero-trust enterprise silos with permissionless public ledgers.',
      details: 'SolvMesh structures distributed company rosters. Through the AVM token curve, organizations reserve identity partitions dynamically without relying on static centralized registrars.'
    },
    'nexus-index': {
      name: 'Nexus Index Oracle',
      description: 'Omni-chain feed nodes streaming real-time valuation weights directly into AVM contracts to dynamic-adjust floors.',
      details: 'Nexus powers the dynamic floor calculator. Continuous updates feed valuation weights into AVM vaults to adjust floor-underwriting guarantees automatically.'
    }
  }
};

// Proposals Dynamic dictionary mappings
const proposalTranslations: Record<LanguageType, Record<string, { title: string; description: string }>> = {
  zh: {
    'prop-1': {
      title: '提高节点质押激励配额分配上限到 45%',
      description: '优化 AVM 创世池在 Uniswap 毕业后的 LP 分红参数，从平台运营池缩减 5% 配给质押节点运营商，使得运营商分红比例到达 45% 以最大限度鼓励多点去中心保障。'
    },
    'prop-2': {
      title: '优化 RiseAI 轻量边缘节点验证出块周期',
      description: '由于边缘计算集群波动，建议把区块核准窗口期。从原 100 个区块高度拉宽至 150 个区块，最大化减少非必要通信过耗，维持网路通畅。'
    },
    'prop-3': {
      title: '为 NodeX 联合曲线配置临时校正套利缓释垫',
      description: '为对冲突发性的二级跨链交易所滑点套利倒卖，提案允许自动调用 5% AVM 后备基金提供即时地板刚兑保护，稳定基本盘。'
    },
    'prop-4': {
      title: '拟定 Floor Anchor 外部迁移后 LP 收益结构比例',
      description: '在代币触发 100% 募资毕业向 Uniswap 跃迁后，重新规划分成：创始人 50%、节点 Staker 35%，剩余 15% 锁定为抗压保险保证金资产部。'
    },
    'prop-5': {
      title: '审查批准 LayerZero 多链消息桥接通道插件接口',
      description: '将 LayerZero 官方防范协议正式纳入毕业代币清算阶段的安全白名单中，打通资产多链交互通路。'
    },
    'prop-6': {
      title: '扩张 Nexus 预言机单周期采信节点到 12 核心验证商',
      description: '为了提供极具可信度的加权，建议将数据接收规模设定到 12 个分散式多链节点反馈，替换老旧的 8 个源。'
    },
    'prop-7': {
      title: '授权 Coral 主权算力群并入 RiseAI 路由主网',
      description: '白名单并入 Coral 服务商算力，依照一等节点规范分发密钥，扩充全网 20,000T 以上的零知识文件吞吐承兑深度。'
    },
    'prop-8': {
      title: '调低 Nexus 项目发起人毕业后分成扣点',
      description: '因前期硬件折旧回本已过，提议缩减创作者份额到 40%，对应补充到 40% 节点 stakers 中，多余 20% 流入平台。'
    }
  },
  en: {
    'prop-1': {
      title: 'Increase Node Staking Reward Allocation',
      description: 'Adjust the AVM Genesis graduation pool fee splits to route 5% more from Platform Reserve back to Node Holders, setting Node Staker yield to 45% to maximize long-term decentralization.'
    },
    'prop-2': {
      title: 'Update Edge Node Verification Interval',
      description: 'Modify the verifier verification block window. Sets verification epochs from 100 blocks to 150 blocks to reduce telemetry overhead on minor compute clusters.'
    },
    'prop-3': {
      title: 'Initiate Curve Trading Dynamic Buffer',
      description: 'Unlock 5% supplementary reserves of the curve floor mechanism to counteract momentary arbitrage anomalies on secondary markets.'
    },
    'prop-4': {
      title: 'Redistribute LP split after graduation pool',
      description: 'When FLOOR graduates, route 50% back into Creator reserves, 35% into Nodes, keeping 15% for Floor security insurance audits.'
    },
    'prop-5': {
      title: 'Approve Bridge Interoperability Hook',
      description: 'Whitelist the LayerZero cross-chain message router as an official bridge hook on graduated liquidity modules.'
    },
    'prop-6': {
      title: 'Expand Multi-Oracle Weightings to 12 Feeds',
      description: 'Enable expanded integration parameters incorporating 12 continuous validator feeds rather than the current standard of 8.'
    },
    'prop-7': {
      title: 'Add Coral Storage Nodes to Authorized Mesh',
      description: 'Proposal to whitelist Coral compute cluster nodes inside the RiseAI regional storage routing mesh under class-A guidelines.'
    },
    'prop-8': {
      title: 'Adjust Nexus Creator Fee Allocation',
      description: 'Revise LP splits post-graduation to provide Creator 40%, Nodes stakers 40%, and Platform reserves 20% down from initial parameters.'
    }
  }
};

// Badges translation values
const badgeTranslations: Record<LanguageType, Record<string, { name: string; description: string }>> = {
  zh: {
    'badge-1': { name: '创世守护者', description: '在联合定价曲线激活前，以种子 staker 身份完整申购首次节点发售密钥。' },
    'badge-2': { name: '不懈探索家', description: '向刚性地板防护储备金库锁入并 Pledge 累计超过 $10,000 等值资金。' },
    'badge-3': { name: '飞速腾飞者', description: '持有代币并亲自见证了通证储备突破上限，成功跃升 Uniswap 永续分润池。' },
    'badge-4': { name: '民主发言人', description: '在去中心化治理草案大厅中，投出累计 3 票或以上的关键决定票据。' },
    'badge-5': { name: '流动性大亨', description: '首次领回并提款由于运行验证密钥而在外部毕业池累计产生的多额 LP 分润。' },
    'badge-6': { name: '创世先锋', description: '利用自营无滑点曲线成功快速完成 10 笔以上的即时成交换单。' }
  },
  en: {
    'badge-1': { name: 'Early Anchor', description: 'Participated in a Node Offering filled sequence prior to Curve Activation.' },
    'badge-2': { name: 'Resilient Staker', description: 'Pledged more than $10,000 worth of tokens inside floor protection vaults.' },
    'badge-3': { name: 'Direct Graduater', description: 'Held token positions active when the reserve scaled from Curve to graduated Uniswap Pool.' },
    'badge-4': { name: 'Democratic Voice', description: 'Voted on 3 or more parameter adjustment proposals in the Governance Hall.' },
    'badge-5': { name: 'Liquidity Patron', description: 'Collected supplementary LP Fee streams from graduated capsules.' },
    'badge-6': { name: 'Genesis Pioneer', description: 'Executed 10 or more secure bonding-curve trades with zero slippage.' }
  }
};

// Audit parameters translation values
const auditTranslations: Record<LanguageType, Record<string, string>> = {
  zh: {
    'g-1': '全面验证智能合约气费安全防护逻辑（Gas Safety）。漏付风险彻底扫清，合约架构健康度良好。',
    'g-2': '完成最新区块扫描同步 [19841980 - 19842010]，准确解析并更新 3 笔创本联合曲线换算交易。',
    'g-3': '拦截多签待审参数 #19：正在初始化毕业项目向主网跨链桥接网关的对接多方审核指令。',
    'g-4': '全网对等网关网络抽测。美东主网时速 14ms，备份服务器 28ms，数据广播处于同步状态。',
    'g-5': '锁仓 Pledge 定时利率结算自动跑批。成功清算派送全网 128 个委托节点的累计奖励分红款。'
  },
  en: {
    'g-1': 'Comprehensive smart contract gas safety loop verified. Gas price stable. Zero vulnerabilities found.',
    'g-2': 'Scanned blocks [19841980 - 19842010]. Processed 3 bonding curve logs.',
    'g-3': 'Pending proposal #19: Transition graduated pool bridge hooks initialized.',
    'g-4': 'Validated nodes latency. Mainnet ping 14ms (US-East), backup ping 28ms.',
    'g-5': 'Pledge payout reward scheduler trigger finalized. Dispatched 128 items.'
  }
};

// Notifications translation dictionary
const notificationTranslations: Record<LanguageType, Record<string, { title: string; content: string }>> = {
  zh: {
    'msg-1': { title: '创世资产安全全满审计 passed', content: 'AVM 发射大圣堂已交付第三方进行完整多边漏出应压力安全检查，结论高度拟定合规，可承受高频重入测试。' },
    'msg-2': { title: 'NodeX Matrix Labs 节点售罄', content: 'NodeX 特制密钥全网首批 1200 个分发许可证已申购完结！持有人质押锁仓及联合底阶兑换功能正式激活！' },
    'msg-3': { title: '治理决策案 #1 执行完成', content: '全网关于将 AVM 分成配额中，节点份额提高到 45% 的提案自动根据链上共识被智能托管强执通过。' },
    'msg-4': { title: '节点费率激励流派送成功', content: '由于您锁质了 2 套 AVM Genesis 创世许可证密钥，昨日产生的 Uniswap 交易分成合计 24.12 美元成功划付至可用钱包。' },
    'msg-5': { title: '触发防砸盘储备底线垫支刚兑', content: '由于突发投机套利，RISEAI 的币价进入底价刚性承兑窗口（0.95 USD），智能安全阀全额开启为抛购垫支！' }
  },
  en: {
    'msg-1': { title: 'Security Standard Audited', content: 'AVM Launchpad finished its third external smoke testing cycle. All simulation parameters resolved as highly persistent.' },
    'msg-2': { title: 'NodeX Matrix Labs Sold Out', content: 'The Node offering of NODEX fully packed! Space staking options are now accessible.' },
    'msg-3': { title: 'Proposal Executed #1', content: 'AVM dynamic fee split parameters adjusted! Staking revenue yield distributed successfully.' },
    'msg-4': { title: 'Yield Distributed', content: 'Your node license yield of AVM Genesis Protocol yielded 24.12 USD rewards. Collected to wallet.' },
    'msg-5': { title: 'Floor Protection Activated', content: 'RISEAI price approached the protection threshold of 0.95 USD. Buyback floor safety guarantee backed.' }
  }
};

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Chinese by default as user requested ("默认中文")
  const [lang, setLang] = useState<LanguageType>('zh');

  useEffect(() => {
    // If user previously selected language, persist it
    const stored = localStorage.getItem('avm_selected_lang') as LanguageType;
    if (stored === 'en' || stored === 'zh') {
      setLang(stored);
    }
  }, []);

  const handleSetLang = (newLang: LanguageType) => {
    setLang(newLang);
    localStorage.setItem('avm_selected_lang', newLang);
  };

  const t = (key: string): string => {
    const section = translations[lang];
    if (section && section[key]) {
      return section[key];
    }
    // Fallback to English, then to the key itself
    return translations['en'][key] || key;
  };

  // Helper function to localise a project payload
  const localizeProject = (p: Project): Project => {
    const projDict = projectTranslations[lang];
    if (projDict && projDict[p.id]) {
      return {
        ...p,
        name: projDict[p.id].name,
        description: projDict[p.id].description,
        details: projDict[p.id].details,
      };
    }
    return p;
  };

  // Helper function to localise a proposal
  const localizeProposal = (prop: Proposal): Proposal => {
    const propDict = proposalTranslations[lang];
    if (propDict && propDict[prop.id]) {
      return {
        ...prop,
        title: propDict[prop.id].title,
        description: propDict[prop.id].description,
      };
    }
    return prop;
  };

  // Helper function to localise mock timeline events
  const localizeTimelineItem = (item: any): any => {
    if (!item || !item.id) return item;
    // Let's translate some key phrases based on type
    if (lang === 'zh') {
      let localizedMsg = item.msg;
      // Simple substitutions
      if (item.type === 'Graduation') {
        localizedMsg = localizedMsg.replace('Protocol hit target supply reserves. Graduated pool migrated to Uniswap V3.', '达到目标储备，池子顺利毕业迁移至 Uniswap V3。');
        localizedMsg = localizedMsg.replace('pool successfully created at Uniswap V3. Dynamic Fee Adapters configured.', '池子成功于 Uniswap V3 创建，并配置动态手续费分配器。');
      } else if (item.type === 'Buy') {
        localizedMsg = localizedMsg.replace('swapped', '在联合曲线中，将').replace('for', '换成了');
        localizedMsg = localizedMsg.replace('bought', '买入了');
        localizedMsg = localizedMsg.replace('from Uniswap graduated pool.', '（通过 Uniswap 毕业交易池）。');
        localizedMsg = localizedMsg.replace('Curve incremented price by', '联合曲线动态上调价格');
      } else if (item.type === 'NodeSale') {
        localizedMsg = localizedMsg.replace('Matrix Labs fully sold 1,200 licensing nodes. Curve trading is now unlocked.', '规划首批 1200 个许可证份额全部成交锁定。自此联合曲线交易入口对外畅流！');
        localizedMsg = localizedMsg.replace('bought', '认购了').replace('Node Licenses of', '个二级质押密钥：');
        localizedMsg = localizedMsg.replace('filled 600 nodes within 36 minutes of public offering.', '在发售开启后的 36 分钟内被大众完全塞爆抢购一空。');
        localizedMsg = localizedMsg.replace('reserved 10 licenses of', '认购预约了 10 份验证密钥：');
      } else if (item.type === 'Pledge') {
        localizedMsg = localizedMsg.replace('pledged', '锁仓并质押了').replace('tokens to Vault Anchor alpha.', '代币，参与创世地板承兑。');
        localizedMsg = localizedMsg.replace('locked', '锁定托管了').replace('to node-cred rewards pool.', '代币，开始享受节点出块校验分成。');
      } else if (item.type === 'Proposal') {
        localizedMsg = localizedMsg.replace('Proposal #1 (Adjust Nodes Split to 40%) has successfully executed.', '通过社区投票，治理提案 #1 (调高节点分润占比至 40%) 现已正式部署生效率。');
      } else if (item.type === 'Sell') {
        localizedMsg = localizedMsg.replace('sold', '将').replace('back to bonding curve for', '卖回给联合定价金库，变现').replace('Floor Guaranteed Price.', '的地板回购保价资金。');
      } else if (item.type === 'Deploy') {
        localizedMsg = localizedMsg.replace('submitted registration and scaled token indices.', '向主板队列提交了代币质押注册，并启动经济学算力曲线定价。');
        localizedMsg = localizedMsg.replace('initialized node deployment. Target raise:', '初始化验证节点募资，设募资硬顶为');
        localizedMsg = localizedMsg.replace('entered the launchpad queues with 50,000 initial collateral.', '锁定 50,000 美元作为承兑基础，加入了拟上市序列队。');
      }
      
      // Localize type & name label
      const localizedName = item.type === 'Graduation' ? '池子毕业迁徙' :
                            item.type === 'Buy' ? '曲线买入成交' :
                            item.type === 'NodeSale' ? '节点首发募集' :
                            item.type === 'Pledge' ? '质押进行中' :
                            item.type === 'Proposal' ? '治理决定重构' :
                            item.type === 'Sell' ? '曲线卖出承兑' :
                            item.type === 'Deploy' ? '通证合约发布' : item.name;

      const localizedTime = item.time.replace('hours ago', '小时前')
                                     .replace('day ago', '天前')
                                     .replace('days ago', '天前')
                                     .replace('week ago', '周前')
                                     .replace('weeks ago', '周前');

      return {
        ...item,
        name: localizedName,
        msg: localizedMsg,
        time: localizedTime
      };
    }
    return item;
  };

  // Localize badge names & descriptions
  const localizeBadge = (bdg: Badge): Badge => {
    const bdgDict = badgeTranslations[lang];
    if (bdgDict && bdgDict[bdg.id]) {
      return {
        ...bdg,
        name: bdgDict[bdg.id].name,
        description: bdgDict[bdg.id].description
      };
    }
    return bdg;
  };

  // Localize messages/notifications payload
  const localizeMessage = (msg: Message): Message => {
    const msgDict = notificationTranslations[lang];
    if (msgDict && msgDict[msg.id]) {
      return {
        ...msg,
        title: msgDict[msg.id].title,
        content: msgDict[msg.id].content,
        time: lang === 'zh' ? msg.time.replace('hour ago', '小时前')
                                      .replace('hours ago', '小时前')
                                      .replace('day ago', '天前')
                                      .replace('days ago', '天前') : msg.time
      };
    }
    // Also translate generic dynamically generated timeline events in context
    if (lang === 'zh') {
      const timeTranslated = msg.time.replace('Just now', '刚刚').replace('hour ago', '小时前');
      return {
        ...msg,
        time: timeTranslated,
        title: msg.title.replace('New Token Deployed', '创世通证发布成功数据锁入').replace('New Ballot Broadcasted', '社区治理新发起全新提案草稿'),
        content: msg.content.replace('parameter standard locked on AVM router!', '发行各项资产与安全金库设定现已绑定入 AVM 合约控制器！')
                            .replace('Global ballot proposed:', '发起全网权益投票草稿：')
                            .replace('. Voting active.', '，正在大厅公示并征集质押权重中。')
      };
    }
    return msg;
  };

  // Localize operator audit logs
  const localizeAuditLog = (log: AuditLog): AuditLog => {
    const auditDict = auditTranslations[lang];
    if (auditDict && auditDict[log.id]) {
      return {
        ...log,
        message: auditDict[log.id]
      };
    }
    // Dynamic simulated ones that come with admin panel actions
    if (lang === 'zh') {
      let localizedMsg = log.message;
      if (log.module === 'SMOKE_RUN') {
        localizedMsg = '防砸盘高并发智能溢出漏洞扫描（Gas safety check loops）执行完毕。无重入泄漏。';
      } else if (log.module === 'INDEXER') {
        localizedMsg = `由于指令触发，强制要求索引在区块高度扫荡重试。在 AVM 链上交易模型正常重构上线。`;
      } else if (log.module === 'RPC_SAMPLE') {
        localizedMsg = `对分布式 RPC 进行测速。美东主要网关时延返回 14ms。一切在白名单内正常广播。`;
      } else if (log.module === 'MULTISIG') {
        localizedMsg = '多方签名（Consensus approved）已集存通过，跃迁路由规则已在链上即刻部署运行。';
      } else if (log.module === 'GOV_EXEC') {
        localizedMsg = localizedMsg.replace('Proposal #', '社区议案 #')
                                   .replace('successfully executed parameters adjustments on-chain.', '已锁定法定算力支持阀，托管规则被改写。');
      }
      return {
        ...log,
        message: localizedMsg
      };
    }
    return log;
  };

  return (
    <LanguageContext.Provider value={{
      lang,
      setLang: handleSetLang,
      t,
      localizeProject,
      localizeProposal,
      localizeTimelineItem,
      localizeBadge,
      localizeMessage,
      localizeAuditLog
    }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
