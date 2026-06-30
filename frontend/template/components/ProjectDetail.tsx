/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { 
  TrendingUp, Shield, Cpu, Lock, Award, Coins, Info, ArrowLeft, 
  ChevronRight, Calendar, Layers, Send, RefreshCw, CheckCircle2, 
  MessageSquare, UserCheck, AlertCircle, Copy, Check, ArrowUpRight
} from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, ReferenceLine, ComposedChart, Bar, Line } from 'recharts';
import { Project, TxHistory } from '../types';
import { useLanguage } from '../LanguageContext';
import { useTheme } from '../ThemeContext';
import KLineChart from './KLineChart';

interface ProjectDetailProps {
  project: Project;
  onBack: () => void;
  walletConnected: boolean;
  walletBalance: { usdc: number; avm: number };
  onUpdateWallet: (amountUsdc: number, amountAvm: number) => void;
  onAddTransaction: (tx: TxHistory) => void;
  onUpdateProject: (updatedProj: Project) => void;
  timeline: any[];
  onAddTimelineEvent: (event: any) => void;
  transactions: TxHistory[];
}

export default function ProjectDetail({
  project,
  onBack,
  walletConnected,
  walletBalance,
  onUpdateWallet,
  onAddTransaction,
  onUpdateProject,
  timeline,
  onAddTimelineEvent,
  transactions
}: ProjectDetailProps) {
  const [activeTab, setActiveTab] = useState<'swap' | 'node' | 'pledge' | 'capsule' | 'events'>('swap');
  const { lang, t } = useLanguage();
  const { theme } = useTheme();
  
  // Copy state tracker
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Filter and pre-populate relevant transaction records for this project symbol
  const projectTransactions = useMemo(() => {
    const matched = transactions.filter(
      (tx) => tx.projectSymbol?.toUpperCase() === project.symbol?.toUpperCase()
    );

    if (matched.length < 5) {
      const seeded: TxHistory[] = [];
      const types: Array<'buy' | 'sell' | 'node_buy' | 'pledge'> = ['buy', 'sell', 'buy', 'pledge', 'node_buy'];
      const addresses = ['0x8891...C9E9', '0xf4a9...D216', '0x74bd...3319', '0xcc0a...391a', '0x1c1c...2E1F'];
      const times = [
        lang === 'zh' ? '6分钟前' : '6m ago',
        lang === 'zh' ? '18分钟前' : '18m ago',
        lang === 'zh' ? '1小时前' : '1h ago',
        lang === 'zh' ? '3小时前' : '3h ago',
        lang === 'zh' ? '8小时前' : '8h ago',
      ];
      
      const seedRandom = (i: number) => {
        const x = Math.sin(i + (project.id === 'neverzero' ? 5.12 : 2.56)) * 10000;
        return x - Math.floor(x);
      };

      for (let i = 0; i < 5; i++) {
        const rand = seedRandom(i);
        const type = types[i];
        
        let amount = '';
        let valueUsd = '';
        let price = '';
        const basePrice = project.currentPrice;
        
        if (type === 'buy') {
          const qty = Math.floor(1500 + rand * 3500);
          amount = qty.toLocaleString();
          price = `${basePrice.toFixed(6)} BNB`;
          valueUsd = `${(qty * basePrice).toFixed(4)} BNB`;
        } else if (type === 'sell') {
          const qty = Math.floor(800 + rand * 2200);
          amount = qty.toLocaleString();
          price = `${(basePrice * 0.98).toFixed(6)} BNB`;
          valueUsd = `${(qty * basePrice * 0.98).toFixed(4)} BNB`;
        } else if (type === 'node_buy') {
          const qty = 1 + Math.floor(rand * 3);
          amount = `${qty} ${lang === 'zh' ? '个授权' : 'License(s)'}`;
          price = `${project.nodePrice} USDC`;
          valueUsd = `$${(qty * project.nodePrice).toLocaleString()}`;
        } else { // pledge
          const qty = Math.floor(500 + rand * 1500);
          amount = qty.toLocaleString();
          price = `${basePrice.toFixed(6)} BNB`;
          valueUsd = `${(qty * basePrice).toFixed(4)} BNB`;
        }

        seeded.push({
          id: `seeded-tx-${project.id}-${i}`,
          type,
          projectSymbol: project.symbol,
          amount,
          valueUsd,
          userAddress: addresses[i],
          status: 'success',
          timestamp: times[i],
          txHash: `0x${Math.floor(rand * 1048576).toString(16).padStart(5, '0')}...${Math.floor(rand * 65536).toString(16).padStart(4, '0')}88fa`
        });
      }

      return [...matched, ...seeded];
    }

    return matched;
  }, [transactions, project.symbol, project.id, lang, project.currentPrice, project.nodePrice]);

  // Tab Actions States
  const [swapType, setSwapType] = useState<'buy' | 'sell'>('buy');
  const [swapAmount, setSwapAmount] = useState<number>(100); // in base token or USDC
  const [nodeInput, setNodeInput] = useState<number>(1);
  const [pledgeInput, setPledgeInput] = useState<number>(500);
  const [successMsg, setSuccessMsg] = useState<string>('');

  // Project Timeline Filtered
  const projectEvents = useMemo(() => {
    return timeline.filter((item) => item.projId === project.id);
  }, [timeline, project.id]);

  // Bonding Curve Coordinate Generator
  // Follows a quadratic bonding curve formula: P(x) = Floor + (x / MaxSupply)^2 * Delta
  const curveData = useMemo(() => {
    const points = [];
    const maxSteps = 20;
    const maxSupplyValue = project.maxSupply || 5000000;
    const startFloor = project.floorPrice;
    const currentPrice = project.currentPrice;
    
    // Generate exponential steps
    for (let i = 0; i <= maxSteps; i++) {
      const stepSupply = (maxSupplyValue / maxSteps) * i;
      const ratio = stepSupply / maxSupplyValue;
      const stepPrice = startFloor + (ratio * ratio) * (currentPrice * 1.5 - startFloor);
      
      points.push({
        supply: stepSupply,
        priceByFormula: Number(stepPrice.toFixed(2)),
        floorBackup: Number(startFloor.toFixed(2)),
        supplyLabel: `${(stepSupply / 1000).toFixed(0)}k`
      });
    }
    return points;
  }, [project.maxSupply, project.floorPrice, project.currentPrice]);

  const currentSupplyPercentage = (project.supply / project.maxSupply) * 100;

  // Execute Swap Simulation
  const handleSwap = () => {
    if (!walletConnected) {
      alert(lang === 'zh' 
        ? '模拟操作需要首先绑定钱包签名。请点击右上角连接。' 
        : 'Simulation requires a linked Wallet. Toggle "Simulate Wallet" in the header navigation.');
      return;
    }

    if (swapAmount <= 0) {
      alert(lang === 'zh' 
        ? '请输入有效的交易充值面值。' 
        : 'Please enter a valid positive swap quantity.');
      return;
    }

    if (swapType === 'buy') {
      const costUsdc = swapAmount * project.currentPrice;
      if (walletBalance.usdc < costUsdc) {
        alert(lang === 'zh' 
          ? `余额匮乏！购买这些代币共需要 ${costUsdc.toFixed(2)} USDC 资金支持。请前往控制面板领取测试水龙头。` 
          : `Insufficient simulated USDC balance. Free refills available in your dashboard.`);
        return;
      }

      // Deduct USDC, add project tokens, increment project supply & raised pools
      onUpdateWallet(-costUsdc, swapAmount);
      
      const nextSupply = project.supply + swapAmount;
      const isGraduationTriggered = nextSupply >= project.maxSupply;
      
      // Dynamic Pricing shifts upwards along the curve
      const priceMultiplier = 1 + (swapAmount / project.maxSupply) * 0.15;
      const nextPrice = Number((project.currentPrice * priceMultiplier).toFixed(2));
      const nextFloor = Number((project.floorPrice * (1 + (swapAmount / project.maxSupply) * 0.05)).toFixed(2));

      const updatedProj: Project = {
        ...project,
        supply: isGraduationTriggered ? project.maxSupply : nextSupply,
        raisedAmount: project.raisedAmount + costUsdc,
        currentPrice: nextPrice,
        floorPrice: nextFloor,
        status: isGraduationTriggered ? 'graduated' : project.status
      };

      onUpdateProject(updatedProj);

      // Register TX History
      const txHash = '0x' + Array.from({length: 64}, () => Math.floor(Math.random()*16).toString(16)).join('');
      onAddTransaction({
        id: `tx-sim-${Date.now()}`,
        type: 'buy',
        projectSymbol: project.symbol,
        amount: swapAmount.toLocaleString(),
        valueUsd: costUsdc.toFixed(2),
        userAddress: '0xDemoWallet...99AA',
        status: 'success',
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        txHash
      });

      // Create launchpad notification message
      onAddTimelineEvent({
        id: `timeline-sim-${Date.now()}`,
        projId: project.id,
        type: 'Buy',
        name: 'Curve Buy Swap',
        msg: `0xDemoWallet bought ${swapAmount.toLocaleString()} ${project.symbol} from curve for ${costUsdc.toFixed(2)} USD.`,
        time: 'Just now',
        icon: 'TrendingUp'
      });

      if (isGraduationTriggered) {
        onAddTimelineEvent({
          id: `timeline-sim-grad-${Date.now()}`,
          projId: project.id,
          type: 'Graduation',
          name: 'Target Achieved',
          msg: `${project.name} successfully reached peak curve bounds. Graduated to external Uniswap V3 liquidity capsules!`,
          time: 'Just now',
          icon: 'Award'
        });
        alert(lang === 'zh' 
          ? `热烈祝贺！该代币已 100% 达成清算硬顶，所有底层保底保证金和代币自动注入并毕业迁移至 Uniswap 协议池！` 
          : `Congratulations! ${project.symbol} has graduated fully from the bonding curve structure into Uniswap V3!`);
      }

      setSuccessMsg(lang === 'zh' 
        ? `签署成功：已成功完成储备金承兑对换，买入并获得了 ${swapAmount.toLocaleString()} ${project.symbol}。` 
        : `Swapped USD for ${swapAmount.toLocaleString()} ${project.symbol} successfully.`);
      setTimeout(() => setSuccessMsg(''), 5000);

    } else {
      // SELL SIMULATION
      if (walletBalance.avm < swapAmount) {
        alert(lang === 'zh' 
          ? `余额仓位不足。您的钱包持币量小于将要转出的面值。` 
          : `Insufficient ${project.symbol} tokens in simulated wallet portfolio.`);
        return;
      }

      const payoutUsdc = swapAmount * project.currentPrice * 0.98; // 2% trading fee
      
      onUpdateWallet(payoutUsdc, -swapAmount);

      const nextSupply = Math.max(0, project.supply - swapAmount);
      const priceMultiplier = 1 - (swapAmount / project.maxSupply) * 0.12;
      const nextPrice = Math.max(project.floorPrice, Number((project.currentPrice * priceMultiplier).toFixed(2)));

      const updatedProj: Project = {
        ...project,
        supply: nextSupply,
        currentPrice: nextPrice
      };

      onUpdateProject(updatedProj);

      // Register TX History
      const txHash = '0x' + Array.from({length: 64}, () => Math.floor(Math.random()*16).toString(16)).join('');
      onAddTransaction({
        id: `tx-sim-${Date.now()}`,
        type: 'sell',
        projectSymbol: project.symbol,
        amount: swapAmount.toLocaleString(),
        valueUsd: payoutUsdc.toFixed(2),
        userAddress: '0xDemoWallet...99AA',
        status: 'success',
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        txHash
      });

      onAddTimelineEvent({
        id: `timeline-sim-${Date.now()}`,
        projId: project.id,
        type: 'Sell',
        name: 'Curve Sell Swap',
        msg: `0xDemoWallet swapped back ${swapAmount.toLocaleString()} ${project.symbol} to reserve curve pool for ${payoutUsdc.toFixed(2)} USD.`,
        time: 'Just now',
        icon: 'TrendingDown'
      });

      setSuccessMsg(lang === 'zh' 
        ? `签署成功：卖出了 ${swapAmount.toLocaleString()} 并无损承兑物理性提回 ${payoutUsdc.toFixed(2)} 美元。` 
        : `Returned ${swapAmount.toLocaleString()} ${project.symbol} for ${payoutUsdc.toFixed(2)} USD.`);
      setTimeout(() => setSuccessMsg(''), 5000);
    }
  };

  // Node License purchase
  const handleNodePurchase = () => {
    if (!walletConnected) {
      alert(lang === 'zh' ? '请首先点击右上角连接模拟钱包签署部署验证。' : 'Please connect your Demo Wallet to simulate transactions.');
      return;
    }

    if (nodeInput <= 0) return;
    
    // Remaining keys check
    const avail = project.totalNodes - project.soldNodes;
    if (nodeInput > avail) {
      alert(lang === 'zh' ? `本期首发验证节点额度仅剩余 ${avail} 个出售凭证。` : `Only ${avail} node licenses remain inside block offering pools.`);
      return;
    }

    const priceCode = nodeInput * project.nodePrice;
    if (walletBalance.usdc < priceCode) {
      alert(lang === 'zh' ? `测试资金额度不足：购买这批密钥需要 ${priceCode} USDC USDC。请前往仪表盘免费补水。` : `Insufficient funds. Staking nodes require ${priceCode} USDC.`);
      return;
    }

    onUpdateWallet(-priceCode, 0);

    const nextSold = project.soldNodes + nodeInput;
    const isOfferingFilled = nextSold >= project.totalNodes;

    const updatedProj: Project = {
      ...project,
      soldNodes: nextSold,
      raisedAmount: project.raisedAmount + priceCode,
      status: isOfferingFilled ? 'curve_trading' : project.status
    };

    onUpdateProject(updatedProj);

    // TX History
    const txHash = '0x' + Array.from({length: 64}, () => Math.floor(Math.random()*16).toString(16)).join('');
    onAddTransaction({
      id: `tx-sim-node-${Date.now()}`,
      type: 'node_buy',
      projectSymbol: project.symbol,
      amount: `${nodeInput} licenses`,
      valueUsd: priceCode.toFixed(2),
      userAddress: '0xDemoWallet...99AA',
      status: 'success',
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      txHash
    });

    onAddTimelineEvent({
      id: `timeline-sim-${Date.now()}`,
      projId: project.id,
      type: 'NodeSale',
      name: 'Nodes Offering Subscribed',
      msg: `0xDemoWallet subscribed to ${nodeInput} Node License keys. Vault raise boosted by ${priceCode} USD.`,
      time: 'Just now',
      icon: 'Cpu'
    });

    if (isOfferingFilled) {
      onAddTimelineEvent({
        id: `timeline-sim-filled-${Date.now()}`,
        projId: project.id,
        type: 'NodeSale',
        name: 'Nodes Offering Filled',
        msg: `Nodes offering filled successfully! Curve swap protocols are now officially open.`,
        time: 'Just now',
        icon: 'CheckCircle2'
      });
      alert(lang === 'zh' 
        ? `热烈祝贺！创世验证节点已被社区成员 100% 认领认满！自动解锁 AVM 曲线公众对换交易。` 
        : `Congratulations! The core nodes offering is now 100% full. Curve Swappings are now unlocked!`);
    }

    setSuccessMsg(lang === 'zh' ? `认购许可证密钥成功：已记录 ${nodeInput} 节点激活密钥归属于您。` : `Successfully subscribed to ${nodeInput} licensing nodes key!`);
    setTimeout(() => setSuccessMsg(''), 5000);
  };

  // Pledge Buy Lock Options
  const handlePledgeLock = () => {
    if (!walletConnected) {
      alert(lang === 'zh' ? '请点击右上角绑定连接您的个人冷热钱包。' : 'Toggle "Simulate Wallet" in the header to activate operations.');
      return;
    }

    if (pledgeInput <= 0) return;
    if (walletBalance.avm < pledgeInput) {
      alert(lang === 'zh' ? `持币量不足。当前充值需要 ${pledgeInput} ${project.symbol} 质押。请首先从对换交易柜买入。` : `You do not hold enough balance of ${project.symbol} to pledge. Swap for additional tokens in the Swap tab!`);
      return;
    }

    onUpdateWallet(0, -pledgeInput);

    const updatedProj: Project = {
      ...project,
      totalPledged: project.totalPledged + pledgeInput
    };

    onUpdateProject(updatedProj);

    // TX History
    const txHash = '0x' + Array.from({length: 64}, () => Math.floor(Math.random()*16).toString(16)).join('');
    onAddTransaction({
      id: `tx-sim-pld-${Date.now()}`,
      type: 'pledge',
      projectSymbol: project.symbol,
      amount: pledgeInput.toLocaleString(),
      valueUsd: (pledgeInput * project.currentPrice).toFixed(2),
      userAddress: '0xDemoWallet...99AA',
      status: 'success',
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      txHash
    });

    onAddTimelineEvent({
      id: `timeline-sim-pld-${Date.now()}`,
      projId: project.id,
      type: 'Pledge',
      name: 'Staking Vault Locked',
      msg: `0xDemoWallet pledged and locked ${pledgeInput.toLocaleString()} ${project.symbol} to Floor Anchor Vault at ${project.pledgeApy}% dynamic APY.`,
      time: 'Just now',
      icon: 'Lock'
    });

    setSuccessMsg(lang === 'zh' ? `质押锁定成功：锁定 ${pledgeInput.toLocaleString()} 锁定期开始累积高息。` : `Pledged ${pledgeInput.toLocaleString()} ${project.symbol} to vault securely.`);
    setTimeout(() => setSuccessMsg(''), 5000);
  };

  return (
    <div className="space-y-8 py-2 text-left animate-fade-in">
      {/* Back to listings button */}
      <button 
        onClick={onBack}
        className={`inline-flex items-center gap-1.5 px-4 py-2 border rounded-xl text-xs font-mono transition-all cursor-pointer ${
          theme.isLight 
            ? 'bg-slate-100 hover:bg-slate-200 border-slate-205 text-slate-700 hover:text-slate-900 shadow-xs' 
            : 'border-white/5 bg-white/5 text-slate-350 hover:text-white hover:bg-white/10'
        }`}
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>{lang === 'zh' ? '返回项目大厅' : 'Return to Project Board'}</span>
      </button>

      {/* HERO SECTION DESIGN CONCEPT */}
      <div className={`relative rounded-3xl border p-6 sm:p-10 overflow-hidden transition-all duration-300 bg-gradient-to-b ${
        theme.isLight 
          ? 'border-slate-200/90 from-slate-50 to-white text-slate-950 shadow-xs' 
          : 'border-white/10 from-white/[0.03] to-transparent text-white'
      }`}>
        {/* Dynamic Theme background glow */}
        <div className="absolute inset-0 opacity-40 pointer-events-none" style={{ background: project.radialBg }}></div>
        
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center relative z-10 font-sans">
          <div className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold uppercase ${
                project.status === 'graduated' ? 'bg-sky-500/10 text-sky-400 border border-sky-450/20' :
                project.status === 'curve_trading' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-450/20' :
                project.status === 'node_sale' ? 'bg-amber-500/10 text-amber-400 border border-amber-450/20' :
                'bg-slate-800 text-slate-400'
              }`}>
                {project.status === 'node_sale' ? t('detail.tag.nodesale') : 
                 project.status === 'curve_trading' ? t('detail.tag.curve') : 
                 project.status === 'graduated' ? t('detail.tag.graduated') : 
                 project.status === 'upcoming' ? (lang === 'zh' ? '预备申购' : 'Upcoming') :
                 (project.status as string).replace('_', ' ')}
              </span>
              <span className={`font-mono text-xs ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {lang === 'zh' ? '发起人地址' : 'Creator address'}: {project.creatorAddress}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
              {project.brandImage ? (
                <img 
                  src={project.brandImage} 
                  alt={`${project.name} Logo`} 
                  referrerPolicy="no-referrer"
                  className={`w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover shrink-0 shadow-lg border ${
                    theme.isLight ? 'border-slate-200' : 'border-white/15'
                  }`} 
                />
              ) : (
                <div className={`w-16 h-16 sm:w-20 sm:h-20 rounded-2xl flex items-center justify-center font-mono text-2xl font-bold shrink-0 ${
                  theme.isLight ? 'bg-slate-100 border-slate-200' : 'bg-white/5 border-white/10'
                } border ${project.textColor}`}>
                  {project.symbol.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="space-y-1">
                <h2 className={`text-3xl sm:text-5xl font-semibold tracking-tight flex flex-wrap items-center gap-x-3 gap-y-1 ${
                  theme.isLight ? 'text-slate-900 font-extrabold' : 'text-white'
                }`}>
                  <span>{project.name}</span>
                  <span className={`text-xl sm:text-3xl font-mono ${project.textColor}`}>({project.symbol})</span>
                </h2>
              </div>
            </div>

            <p className={`text-sm leading-relaxed max-w-3xl ${theme.isLight ? 'text-slate-705 font-medium' : 'text-slate-300'}`}>
              {project.details}
            </p>
          </div>

          {/* Quick Stats Grid (4 cols layout style) */}
          <div className={`lg:col-span-4 rounded-2xl p-6 font-mono text-xs space-y-4 border transition-all duration-300 ${
            theme.isLight 
              ? 'bg-slate-50 border-slate-200 text-slate-800' 
              : 'bg-slate-950/40 border-white/5'
          }`}>
            <div className={`flex justify-between items-center pb-2 border-b ${theme.isLight ? 'border-slate-200' : 'border-white/5'}`}>
              <span className={`uppercase text-[10px] ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {lang === 'zh' ? '当前资产价格估值' : 'Current Asset Valuation'}
              </span>
              <span className={`text-lg font-bold ${theme.isLight ? 'text-slate-950' : 'text-white'}`}>
                ${project.currentPrice.toFixed(2)}
              </span>
            </div>
            <div className={`flex justify-between items-center pb-2 border-b ${theme.isLight ? 'border-slate-200' : 'border-white/5'}`}>
              <span className={`uppercase text-[10px] flex items-center gap-1 ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                <Shield className="w-3.5 h-3.5 text-emerald-500" />
                <span>{lang === 'zh' ? '刚性回购地板价保' : 'Protected Floor backing'}</span>
              </span>
              <span className={`${theme.isLight ? 'text-emerald-700' : 'text-emerald-400'} text-md font-bold`}>
                ${project.floorPrice.toFixed(2)}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className={`uppercase text-[10px] ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {lang === 'zh' ? '当前已筹集承兑金' : 'Backing Collateral Raised'}
              </span>
              <span className={`${theme.isLight ? 'text-indigo-600' : 'text-[#f7d794]'} text-md font-bold`}>
                ${project.raisedAmount.toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* GRAPH VIEW & INTERACTIVE COCKPIT CONTROLS BLOCK */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        
        {/* Left K-Line Chart Area (7 cols) */}
        <div className="lg:col-span-7 flex flex-col justify-between h-full">
          <KLineChart project={project} />
          
          {/* Progress gauge for curve completion at the bottom of chart column */}
          <div className={`border rounded-2xl p-4 space-y-2 font-mono text-xs mt-3 select-none transition-all duration-300 ${
            theme.isLight 
              ? 'bg-slate-50 border-slate-200' 
              : 'bg-[#030712]/15 border-white/10'
          }`}>
            <div className="flex justify-between items-center">
              <span className={theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-400'}>
                {lang === 'zh' ? '联合曲线流动进度条:' : 'Curve Progress Index:'}
              </span>
              <span className={`font-bold ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
                {currentSupplyPercentage.toFixed(1)}% {lang === 'zh' ? '已充填' : 'Full'}
              </span>
            </div>
            <div className={`h-1.5 w-full rounded-full overflow-hidden ${theme.isLight ? 'bg-slate-200' : 'bg-slate-950'}`}>
              <div 
                className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-500"
                style={{ width: `${currentSupplyPercentage}%` }}
              ></div>
            </div>
            <div className={`flex justify-between text-[10px] ${theme.isLight ? 'text-slate-500' : 'text-slate-500'}`}>
              <span>{lang === 'zh' ? '已发行供给:' : 'Supply Issued:'} {project.supply.toLocaleString()} {project.symbol}</span>
              <span>{lang === 'zh' ? '毕业清算硬顶:' : 'Graduation Cap:'} {project.maxSupply.toLocaleString()} {project.symbol}</span>
            </div>
          </div>
        </div>

        {/* Right Active Swap & Action tab block (5 cols) */}
        <div className={`lg:col-span-5 flex flex-col border rounded-2xl overflow-hidden text-left transition-all duration-300 ${theme.cardBg} ${theme.cardBorder}`}>
          
          {/* Action Tabs selectors */}
          <div className={`grid grid-cols-5 border-b font-mono text-[10px] sm:text-xs transition-colors ${theme.isLight ? 'border-slate-200 bg-slate-100/30 text-slate-600' : 'border-white/10 bg-white/[0.01] text-slate-400'}`}>
            {[
              { id: 'swap', label: lang === 'zh' ? '兑换交易' : 'Swap' },
              { id: 'node', label: lang === 'zh' ? '第一期节点' : 'Nodes' },
              { id: 'pledge', label: lang === 'zh' ? '质押高息' : 'Pledge' },
              { id: 'capsule', label: lang === 'zh' ? 'LP分税' : 'LP splits' },
              { id: 'events', label: lang === 'zh' ? '时下实况' : 'Timeline' }
            ].map((tabObj) => (
              <button
                key={tabObj.id}
                type="button"
                onClick={() => setActiveTab(tabObj.id as any)}
                className={`py-3.5 text-center transition-all cursor-pointer font-bold ${
                  activeTab === tabObj.id 
                    ? theme.isLight 
                      ? 'text-indigo-600 border-b-2 border-indigo-600 bg-indigo-50/40' 
                      : 'text-sky-450 border-b-2 border-sky-400 bg-white/5' 
                    : theme.isLight
                      ? 'text-slate-500 hover:text-slate-900 hover:bg-slate-100/40'
                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                }`}
              >
                {tabObj.label}
              </button>
            ))}
          </div>

          {/* TAB CONTENT AREA */}
          <div className="p-6 flex-grow flex flex-col justify-between space-y-6 relative">
            
            {/* SUCCESS MSGS */}
            {successMsg && (
              <div className={`p-3 text-xs rounded-xl flex items-center gap-2 font-mono border transition-all ${
                theme.isLight 
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800' 
                  : 'bg-emerald-950/60 border-emerald-500/20 text-emerald-300'
              }`}>
                <CheckCircle2 className="w-4 h-4 text-emerald-500 animate-bounce" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* TAB 1: SWAP DESK (BUY / SELL) */}
            {activeTab === 'swap' && (
              <div className="space-y-4 flex-grow flex flex-col justify-between">
                <div className="space-y-4 font-sans">
                  <div className="flex justify-between items-center font-mono">
                    <span className={`text-xs ${theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-400'}`}>{lang === 'zh' ? '联合曲线流动池柜' : 'Curve Trading Module'}</span>
                    <span className="text-[10px] text-amber-600 font-mono border border-amber-400/20 px-1.5 py-0.5 rounded bg-amber-500/5 uppercase">
                      {lang === 'zh' ? 'AVM 自动刚兑算法授信' : 'AVM mathematically guaranteed'}
                    </span>
                  </div>

                  {project.status === 'node_sale' ? (
                    <div className={`p-4 rounded-xl border flex flex-col gap-2.5 text-xs transition-colors ${
                      theme.isLight ? 'bg-amber-50/50 border-amber-200 text-slate-700' : 'bg-amber-500/5 border-amber-500/20 text-slate-300'
                    }`}>
                      <div className="flex gap-2 items-center text-amber-600 font-bold">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{lang === 'zh' ? '曲线交易暂未解锁激活' : 'Curve Trading Temporarily Locked'}</span>
                      </div>
                      <p className="leading-relaxed font-sans">
                        {lang === 'zh' 
                          ? '该代币当前尚在进行“第一期验证节点”首发申购筹备。只要社区用户认购完许可证密钥额度，本二级价格交易轨会瞬间开放点亮。' 
                          : 'This project is in its initial Nodes Offering phase. Trade curves unlock the moment community node licensing is fully sold out.'}
                      </p>
                      <button
                        onClick={() => setActiveTab('node')}
                        className={`mt-1.5 w-full py-2 rounded-lg text-center font-bold tracking-tight border transition-all font-mono cursor-pointer ${
                          theme.isLight 
                            ? 'bg-amber-100/70 text-amber-800 border-amber-300 hover:bg-amber-100' 
                            : 'bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 border-amber-500/20'
                        }`}
                      >
                        {lang === 'zh' ? '现在前去认购许可证 →' : 'Navigate to Node Offering Tab →'}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* BUY/SELL Toggle */}
                      <div className={`grid grid-cols-2 p-1 rounded-xl border font-mono text-xs transition-colors ${
                        theme.isLight ? 'bg-slate-100 border-slate-200' : 'bg-slate-950 border-white/5'
                      }`}>
                        <button
                          onClick={() => setSwapType('buy')}
                          className={`py-2 rounded-lg text-center transition-all cursor-pointer ${
                            swapType === 'buy' 
                              ? theme.isLight 
                                ? 'bg-indigo-600 text-white font-bold shadow-xs' 
                                : 'bg-sky-400 text-slate-950 font-bold shadow-md shadow-sky-400/10' 
                              : theme.isLight 
                                ? 'text-slate-600 hover:text-slate-900' 
                                : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {lang === 'zh' ? '买入' : 'Buy'} {project.symbol}
                        </button>
                        <button
                          onClick={() => setSwapType('sell')}
                          className={`py-2 rounded-lg text-center transition-all cursor-pointer ${
                            swapType === 'sell' 
                              ? theme.isLight 
                                ? 'bg-rose-600 text-white font-bold shadow-xs' 
                                : 'bg-red-400 text-slate-950 font-bold shadow-md shadow-red-400/10' 
                              : theme.isLight 
                                ? 'text-slate-600 hover:text-slate-900' 
                                : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {lang === 'zh' ? '卖出' : 'Sell'} {project.symbol}
                        </button>
                      </div>

                      {/* Swapping Form */}
                      <div className={`rounded-xl p-4 border space-y-2 transition-colors ${
                        theme.isLight ? 'bg-white border-slate-200' : 'bg-slate-950 border-white/5'
                      }`}>
                        <div className="flex justify-between items-center text-xs font-mono">
                          <span className={theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-400'}>{lang === 'zh' ? '通证兑换额量:' : 'Tokens Quantities:'}</span>
                          <span className={`flex items-center gap-1.5 ${theme.isLight ? 'text-slate-800' : 'text-slate-500'}`}>
                            {lang === 'zh' ? '可用余额: ' : 'Wallet: '}{swapType === 'buy' ? `${walletBalance.usdc.toLocaleString(undefined, { maximumFractionDigits: 1 })} USDC` : `${walletBalance.avm.toFixed(1)} ${project.symbol}`}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 font-mono">
                          <input 
                            type="number" 
                            value={swapAmount} 
                            onChange={(e) => setSwapAmount(Number(e.target.value))}
                            className={`bg-transparent text-xl font-bold focus:outline-none flex-grow ${theme.isLight ? 'text-slate-950' : 'text-white'}`}
                          />
                          <span className={`${theme.isLight ? 'text-slate-700' : 'text-slate-300'} text-sm uppercase font-bold`}>{project.symbol}</span>
                        </div>
                      </div>

                      {/* Math Summary */}
                      <div className={`p-3 rounded-xl border font-mono text-xs space-y-2 transition-colors ${
                        theme.isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.01] border-white/5'
                      }`}>
                        <div className="flex justify-between">
                          <span className={theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-400'}>{lang === 'zh' ? '实时曲线自动估算单价' : 'Estimated swap rate'}</span>
                          <span className={`font-semibold ${theme.isLight ? 'text-slate-950' : 'text-white'}`}>${project.currentPrice.toFixed(2)} USD</span>
                        </div>
                        <div className="flex justify-between">
                          <span className={theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-400'}>{swapType === 'buy' ? (lang === 'zh' ? '实付储备金 USDC' : 'Collateral cost') : (lang === 'zh' ? '无损退出对价 USDC' : 'Return value')}</span>
                          <span className={`${theme.isLight ? 'text-emerald-700' : 'text-emerald-400'} font-bold`}>${(swapAmount * project.currentPrice).toLocaleString()} USD</span>
                        </div>
                        <div className={`flex justify-between text-[11px] pt-1.5 border-t text-slate-500 ${theme.isLight ? 'border-slate-200' : 'border-white/5'}`}>
                          <span>{lang === 'zh' ? '防砸滑点锁定值' : 'Slippage standard'}</span>
                          <span>{lang === 'zh' ? '自主锁定 (0%)' : 'Auto-Closing (0%)'}</span>
                        </div>
                      </div>

                      <button
                        onClick={handleSwap}
                        className={`w-full py-3.5 rounded-xl font-bold text-sm tracking-tight transition-all cursor-pointer font-semibold shadow-sm ${
                          swapType === 'buy' 
                            ? theme.isLight 
                              ? 'bg-indigo-600 hover:bg-indigo-700 text-white' 
                              : 'bg-gradient-to-r from-sky-400 to-indigo-500 text-slate-950' 
                            : theme.isLight 
                              ? 'bg-rose-600 hover:bg-rose-700 text-white' 
                              : 'bg-red-950/40 border border-red-500/20 text-red-300 hover:bg-red-900/40'
                        }`}
                      >
                        {lang === 'zh' ? '申请签署对换事务密钥' : 'Simulate Swapping Signature'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: NODE OFFERING */}
            {activeTab === 'node' && (
              <div className="space-y-4">
                <div className="flex justify-between items-center text-xs font-mono">
                  <span className={theme.isLight ? 'text-slate-600' : 'text-slate-400'}>{lang === 'zh' ? '验证许可密钥首发认购额度' : 'Node Licenses Offering'}</span>
                  <span className={`${theme.isLight ? 'text-amber-700' : 'text-amber-300'} font-bold`}>{project.totalNodes - project.soldNodes} {lang === 'zh' ? '份剩余' : 'remaining'}</span>
                </div>

                <div className={`rounded-xl p-4 border space-y-3 font-mono text-xs transition-colors ${
                  theme.isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950 border-white/5'
                }`}>
                  <div className="flex justify-between">
                    <span className={theme.isLight ? 'text-slate-600' : 'text-slate-400'}>{lang === 'zh' ? '单台验证许可证密钥售价:' : 'Single Key Node Cost:'}</span>
                    <span className={`font-semibold ${theme.isLight ? 'text-slate-950' : 'text-white'}`}>${project.nodePrice} USD</span>
                  </div>
                  <div className="flex justify-between">
                    <span className={theme.isLight ? 'text-slate-600' : 'text-slate-400'}>{lang === 'zh' ? '出块质押预期年化年息 APY:' : 'Assigned Pledge APY split:'}</span>
                    <span className={theme.isLight ? 'text-amber-700 font-bold' : 'text-[#f7d794]'}>{project.pledgeApy}% APY</span>
                  </div>
                  <div className={`flex justify-between pt-2 border-t ${theme.isLight ? 'border-slate-200' : 'border-white/5'}`}>
                    <span className={theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-400'}>{lang === 'zh' ? '当前密钥公开募集成交量:' : 'Licenses Sold count:'}</span>
                    <span className="text-emerald-500 font-bold">{project.soldNodes} / {project.totalNodes}</span>
                  </div>
                </div>

                {project.status === 'node_sale' ? (
                  <div className="space-y-4 font-sans">
                    <div className={`rounded-xl border p-4 space-y-2 transition-all ${
                      theme.isLight ? 'bg-white border-slate-200' : 'bg-white/[0.01]'
                    } ${theme.isLight ? '' : 'border-white/5'}`}>
                      <label className="block text-[10px] text-slate-500 font-mono uppercase">{lang === 'zh' ? '购买许可证密钥数量' : 'Licenses keys count'}</label>
                      <div className="flex items-center justify-between">
                        <input 
                          type="number" 
                          min={1} 
                          value={nodeInput} 
                          onChange={(e) => setNodeInput(Number(e.target.value))}
                          className={`bg-transparent text-lg font-bold font-mono focus:outline-none w-24 ${theme.isLight ? 'text-slate-950' : 'text-white'}`}
                        />
                        <span className={`font-mono text-xs ${theme.isLight ? 'text-slate-500' : 'text-slate-400'}`}>{lang === 'zh' ? '实付金额' : 'Cost'}: ${(nodeInput * project.nodePrice).toLocaleString()} USDC</span>
                      </div>
                    </div>

                    <button
                      onClick={handleNodePurchase}
                      className="w-full py-3.5 bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold rounded-xl text-xs sm:text-sm shadow-sm transition-all font-mono tracking-tight cursor-pointer"
                    >
                      {lang === 'zh' ? `签署认购 ${nodeInput} 份验证许可证密钥` : `Subscribe ${nodeInput} Node License Key(s)`}
                    </button>
                  </div>
                ) : (
                  <div className={`p-4 rounded-xl text-xs flex flex-col gap-2 font-mono border transition-all ${
                    theme.isLight 
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800' 
                      : 'bg-emerald-500/5 border-emerald-500/20 text-emerald-400'
                  }`}>
                    <div className="flex items-center gap-1.5 font-bold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      <span>{lang === 'zh' ? '首批许可密钥已百分百募集点满！' : 'Nodes offering Fully Subscribed'}</span>
                    </div>
                    <p className={`text-[11px] leading-relaxed font-sans ${theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-400'}`}>
                      {lang === 'zh' 
                        ? `规划 of ${project.totalNodes} 台二级计算许可证全部售罄划转。出块奖励参数已启动上线，自动按比例源源不断分税给持有 stakers 钱包。` 
                        : `All ${project.totalNodes} licensing nodes are packed. APY reward parameters are active and yield streams are routing to holders automatically.`}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: STAKING VAULT (PLEDGE) */}
            {activeTab === 'pledge' && (
              <div className="space-y-4 text-xs font-mono">
                <div className="flex justify-between items-center">
                  <span className={theme.isLight ? 'text-slate-600' : 'text-slate-400'}>{lang === 'zh' ? '创世地板价保锁仓生单' : 'Pledge Lock Module'}</span>
                  <span className={`${theme.isLight ? 'text-amber-700' : 'text-[#f7d794]'} font-bold`}>{project.pledgeApy}% {lang === 'zh' ? '年化年息' : 'APY Yield'}</span>
                </div>

                <div className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                  theme.isLight ? 'bg-slate-50 border-slate-200' : 'bg-[#030712] border-white/5'
                }`}>
                  <div className="flex justify-between">
                    <span className={theme.isLight ? 'text-slate-500' : 'text-slate-400'}>{lang === 'zh' ? '公募持有人累计锁仓总量:' : 'Total Tokens Staked:'}</span>
                    <span className={`font-bold ${theme.isLight ? 'text-slate-950' : 'text-white'}`}>{project.totalPledged.toLocaleString()} {project.symbol}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className={theme.isLight ? 'text-slate-500' : 'text-slate-400'}>{lang === 'zh' ? '毕业后手续费对分占比:' : 'Staker split weight:'}</span>
                    <span className={theme.isLight ? 'text-slate-800' : 'text-slate-350'}>{project.lpSplits.nodes}% {lang === 'zh' ? 'Uniswap 流动池手续费分税' : 'of graduation fees'}</span>
                  </div>
                </div>

                <div className="space-y-2.5 font-sans">
                  <label className={`block text-[10px] uppercase ${theme.isLight ? 'text-slate-600' : 'text-slate-400'}`}>{lang === 'zh' ? '质押锁定代币面值' : 'Pledge Quantities'} ({project.symbol})</label>
                  <div className={`flex items-center gap-3 p-3 rounded-xl border transition-colors ${
                    theme.isLight ? 'bg-white border-slate-200' : 'bg-slate-950 border-white/5'
                  }`}>
                    <input 
                      type="number" 
                      value={pledgeInput} 
                      onChange={(e) => setPledgeInput(Number(e.target.value))}
                      className={`bg-transparent text-base font-bold focus:outline-none flex-grow ${theme.isLight ? 'text-slate-950' : 'text-white'}`}
                    />
                    <span className="text-slate-500 uppercase font-mono">{project.symbol}</span>
                  </div>
                </div>

                <button
                  onClick={handlePledgeLock}
                  className={`w-full py-3 border font-bold rounded-xl text-xs transition-all cursor-pointer font-mono ${
                    theme.isLight 
                      ? 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100/80 shadow-xs' 
                      : 'bg-amber-500/10 hover:bg-amber-500/20 text-[#f7d794] border border-amber-500/20'
                  }`}
                >
                  {lang === 'zh' ? '申请签署确定锁仓并授权承兑保底' : 'Confirm Underwriting Pledge Lock'}
                </button>
              </div>
            )}

            {/* TAB 4: OUTPOOL ADAPTER (CAPSULE) */}
            {activeTab === 'capsule' && (
              <div className="space-y-5 text-left font-mono text-xs">
                <div className="space-y-1">
                  <span className={`${theme.isLight ? 'text-indigo-700' : 'text-sky-400'} font-bold`}>{lang === 'zh' ? 'Uniswap V3 毕业流动池升级分税计划' : 'Uniswap V3 Adapter Split'}</span>
                  <div className={`text-[10px] ${theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-500'}`}>{lang === 'zh' ? '资产清算达成溢出后，在二级 Uniswap 流动池中产生无限的交易分红手续费。分配架构如底：' : 'Decentering post-graduation fees flow'}</div>
                </div>

                {/* Simulated split container bars */}
                <div className={`space-y-3.5 rounded-2xl border p-5 transition-colors ${
                  theme.isLight ? 'bg-slate-50/60 border-slate-200' : 'bg-[#030712] border-white/15'
                }`}>
                  <div className="space-y-1.5 font-sans">
                    <div className="font-mono flex justify-between text-[11px]">
                      <span className={`${theme.isLight ? 'text-amber-800' : 'text-amber-300'} flex items-center gap-1`}>
                        <Cpu className="w-3.5 h-3.5" />
                        <span>{lang === 'zh' ? '验证计算许可证持有 stakers 分配占比' : 'Node Holders split'}</span>
                      </span>
                      <span className={`font-bold ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>{project.lpSplits.nodes}%</span>
                    </div>
                    <div className={`h-1.5 w-full rounded-full overflow-hidden ${theme.isLight ? 'bg-slate-200' : 'bg-slate-950'}`}>
                      <div className="h-full bg-amber-400 rounded-full" style={{ width: `${project.lpSplits.nodes}%` }}></div>
                    </div>
                  </div>

                  <div className="space-y-1.5 font-sans">
                    <div className="font-mono flex justify-between text-[11px]">
                      <span className="text-[#8b5cf6] flex items-center gap-1">
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>{lang === 'zh' ? '项目发起创始人研发保证金返税比' : 'Creator Vault'}</span>
                      </span>
                      <span className={`font-bold ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>{project.lpSplits.creator}%</span>
                    </div>
                    <div className={`h-1.5 w-full rounded-full overflow-hidden ${theme.isLight ? 'bg-slate-200' : 'bg-slate-950'}`}>
                      <div className="h-full bg-[#a78bfa] rounded-full" style={{ width: `${project.lpSplits.creator}%` }}></div>
                    </div>
                  </div>

                  <div className="space-y-1.5 font-sans">
                    <div className="font-mono flex justify-between text-[11px]">
                      <span className={`${theme.isLight ? 'text-sky-700' : 'text-[#9be7ff]'} flex items-center gap-1`}>
                        <Coins className="w-3.5 h-3.5" />
                        <span>{lang === 'zh' ? '协议自研防砸自动对换再投保险金' : 'Platform Insurance'}</span>
                      </span>
                      <span className={`font-bold ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>{project.lpSplits.platform}%</span>
                    </div>
                    <div className={`h-1.5 w-full rounded-full overflow-hidden ${theme.isLight ? 'bg-slate-200' : 'bg-slate-950'}`}>
                      <div className="h-full bg-sky-300 rounded-full" style={{ width: `${project.lpSplits.platform}%` }}></div>
                    </div>
                  </div>
                </div>

                <div className={`p-3 rounded-xl border space-y-1.5 leading-relaxed text-[11px] transition-colors ${
                  theme.isLight 
                    ? 'bg-amber-50/40 border-amber-200/65 text-slate-700' 
                    : 'bg-white/[0.01] border-white/5 text-slate-400'
                }`}>
                  <span className={`font-bold flex items-center gap-1 ${theme.isLight ? 'text-slate-800' : 'text-slate-300'}`}>
                    <Info className="w-3.5 h-3.5 text-sky-500" />
                    <span>{lang === 'zh' ? '持续分税流释义:' : 'Collectable Fees:'}</span>
                  </span>
                  <span className="font-sans">{lang === 'zh' ? '资产溢顶毕业入驻 Uniswap 后，系统每日对产生的交易摩擦手续费进行拆拨，持有节点二级许可证的 stakers 随时在仪表盘即可一键承兑分红 USDC 入钱包。' : 'Dynamic volume on Uniswap V3 generates consistent trading fees, automatically claimable by node keys holders relative to split ratios.'}</span>
                </div>
              </div>
            )}

            {/* TAB 5: ACTIVE PROJECT ACTIVITY TIMELINE */}
            {activeTab === 'events' && (
              <div className="flex-grow flex flex-col justify-between font-mono text-xs">
                <div className="space-y-3.5 max-h-[300px] overflow-y-auto pr-1">
                  {projectEvents.length > 0 ? (
                    projectEvents.map((act) => (
                      <div key={act.id} className={`relative pl-5 border-l pb-4 last:pb-0 text-left ${theme.isLight ? 'border-slate-200' : 'border-white/10'}`}>
                        {/* Bullet point */}
                        <div className={`absolute top-0.5 left-0 -translate-x-[4.5px] w-2.5 h-2.5 rounded-full shadow-md ${
                          theme.isLight ? 'bg-indigo-600 shadow-indigo-600/30' : 'bg-sky-400 shadow-sky-400/50'
                        }`}></div>
                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <span className={`font-bold ${theme.isLight ? 'text-slate-800' : 'text-slate-200'}`}>{act.name}</span>
                            <span className={theme.isLight ? 'text-slate-500' : 'text-slate-400'}>{act.time}</span>
                          </div>
                          <p className={`text-[11px] leading-relaxed font-sans ${theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-450'}`}>{act.msg}</p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="py-8 text-center text-slate-500">
                      {lang === 'zh' ? '该项目链上二级交易对换时序为空。只要有任何买入买回，即刻自动同步刷出日志记录。' : 'Zero launch swap history logged on indices. Trades automatically trigger new updates.'}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* DYNAMIC TRANSACTION HISTORY TABLE - BOTTOM BLOCK */}
      <div className={`border rounded-2xl p-6 text-left space-y-4 animate-fade-in transition-all duration-300 ${
        theme.isLight 
          ? 'bg-white border-slate-200 text-slate-900 shadow-xs' 
          : 'bg-[#030712]/45 border-white/10 text-white'
      }`} id="project-transaction-records-desk">
        <div className={`flex items-center justify-between border-b pb-4 ${theme.isLight ? 'border-slate-200' : 'border-white/5'}`}>
          <div className="flex items-center gap-2">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${theme.isLight ? 'bg-emerald-50 text-emerald-600' : 'bg-emerald-500/10 text-emerald-400'}`}>
              <RefreshCw className="w-4.5 h-4.5 animate-spin-slow" />
            </div>
            <div>
              <h3 className={`text-sm font-extrabold tracking-wider font-sans uppercase ${theme.isLight ? 'text-slate-950 font-black' : 'text-white'}`}>
                {lang === 'zh' ? '链上实时交易流水监控 Desk' : 'ON-CHAIN SWAP TRANSACTION DESK'}
              </h3>
              <p className={`text-[11px] font-mono mt-0.5 ${theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-500'}`}>
                {lang === 'zh' ? '监控 SeedX AVM 刚性储备池与联合曲线秒级原子对换。' : 'Atomic bonding curve state changes fully synchronized via RPC.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className={`flex items-center gap-1 text-[10px] font-mono font-bold px-2.5 py-1 rounded-lg border select-none ${
              theme.isLight 
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800' 
                : 'bg-[#10b981]/15 border-[#10b981]/25 text-emerald-400'
            }`}>
              <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-ping"></span>
              <span>{lang === 'zh' ? '数据完全同步中' : 'FULLY SYNCED'}</span>
            </span>
          </div>
        </div>

        {/* Responsive Table Area */}
        <div className="overflow-x-auto">
          <table className="w-full text-left font-mono text-xs border-collapse min-w-[760px]">
            <thead>
              <tr className={`border-b text-[10px] uppercase tracking-wider ${theme.isLight ? 'border-slate-200 text-slate-500 font-bold' : 'border-white/5 text-slate-500'}`}>
                <th className="pb-3 pt-1 pl-2">{lang === 'zh' ? '时间' : 'TIME'}</th>
                <th className="pb-3 pt-1">{lang === 'zh' ? '方向' : 'TYPE'}</th>
                <th className="pb-3 pt-1 text-right">{lang === 'zh' ? '成交单价' : 'PRICE'}</th>
                <th className="pb-3 pt-1 text-right">{lang === 'zh' ? '成交数量' : 'AMOUNT'}</th>
                <th className="pb-3 pt-1 text-right">{lang === 'zh' ? '总价值 / 储备' : 'TOTAL VALUE'}</th>
                <th className="pb-3 pt-1 text-center">{lang === 'zh' ? '交易者' : 'TRADER'}</th>
                <th className="pb-3 pt-1 pr-2 text-right">{lang === 'zh' ? '交易 ID' : 'TX HASH'}</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${theme.isLight ? 'divide-slate-200' : 'divide-white/[0.03]'}`}>
              {projectTransactions.map((tx) => {
                const isBuy = tx.type === 'buy';
                const isSell = tx.type === 'sell';
                const isNode = tx.type === 'node_buy' || tx.type === 'node';
                const isPledge = tx.type === 'pledge';
                
                let directionLabel = '';
                let directionClass = '';
                if (isBuy) {
                  directionLabel = lang === 'zh' ? '买入 Buy' : 'BUY';
                  directionClass = theme.isLight 
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800' 
                    : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20';
                } else if (isSell) {
                  directionLabel = lang === 'zh' ? '卖出 Sell' : 'SELL';
                  directionClass = theme.isLight 
                    ? 'bg-rose-50 border-rose-250 text-rose-800' 
                    : 'bg-rose-500/10 text-rose-400 border border-rose-500/20';
                } else if (isNode) {
                  directionLabel = lang === 'zh' ? '申购 Node' : 'NODE BUY';
                  directionClass = theme.isLight 
                    ? 'bg-indigo-50 border-indigo-200 text-indigo-800' 
                    : 'bg-sky-500/10 text-sky-400 border border-sky-500/20';
                } else {
                  directionLabel = lang === 'zh' ? '质押 Pledge' : 'PLEDGE';
                  directionClass = theme.isLight 
                    ? 'bg-amber-50 border-amber-250 text-amber-805' 
                    : 'bg-amber-500/10 text-amber-400 border border-amber-500/20';
                }

                return (
                  <tr 
                    key={tx.id} 
                    className={`transition-colors ${theme.isLight ? 'hover:bg-slate-50' : 'hover:bg-white/[0.02]'}`}
                  >
                    {/* Timestamp */}
                    <td className={`py-3 px-2 font-sans ${theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-400'}`}>{tx.timestamp}</td>
                    
                    {/* Type Badge */}
                    <td className="py-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold tracking-wide inline-block border ${directionClass}`}>
                        {directionLabel}
                      </span>
                    </td>
                    
                    {/* Price */}
                    <td className={`py-3 text-right font-bold ${theme.isLight ? 'text-slate-900 font-extrabold' : 'text-slate-200'}`}>
                      {tx.type === 'node_buy' || tx.type === 'node' ? tx.price || `${project.nodePrice} USDC` : tx.price || `${project.currentPrice.toFixed(6)} BNB`}
                    </td>
                    
                    {/* Amount */}
                    <td className={`py-3 text-right font-semibold ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>
                      {tx.amount} <span className="text-[10px] text-slate-500 uppercase">{project.symbol}</span>
                    </td>
                    
                    {/* Value */}
                    <td className={`py-3 text-right font-extrabold ${theme.isLight ? 'text-indigo-600' : 'text-[#f7d794]'}`}>
                      {tx.valueUsd}
                    </td>
                    
                    {/* Trader Address */}
                    <td className="py-3 text-center">
                      <button
                        onClick={() => handleCopy(`addr-${tx.id}`, tx.userAddress)}
                        className={`group inline-flex items-center gap-1 px-2 py-1 border rounded-md transition-all cursor-pointer ${
                          theme.isLight 
                            ? 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700 hover:text-slate-950 shadow-2xs' 
                            : 'bg-white/[0.02] hover:bg-white/10 border-white/5 text-slate-300 hover:text-white'
                        }`}
                      >
                        <span className="text-[11px] font-mono select-all">{tx.userAddress}</span>
                        {copiedId === `addr-${tx.id}` ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className={`w-3 h-3 ${theme.isLight ? 'text-slate-400 group-hover:text-slate-600' : 'text-slate-500 group-hover:text-slate-300'}`} />
                        )}
                      </button>
                    </td>
                    
                    {/* Tx Hash */}
                    <td className="py-3 pr-2 text-right">
                      <button
                        onClick={() => handleCopy(`hash-${tx.id}`, tx.txHash || '')}
                        className={`underline font-mono text-[11px] cursor-pointer inline-flex items-center gap-0.5 ${
                          theme.isLight ? 'text-indigo-600 hover:text-indigo-800' : 'text-sky-400 hover:text-sky-300'
                        }`}
                        title={tx.txHash || ''}
                      >
                        <span>{tx.txHash ? `${tx.txHash.slice(0, 6)}...${tx.txHash.slice(-4)}` : '0xDemo'}</span>
                        {copiedId === `hash-${tx.id}` ? (
                          <Check className="w-3 h-3 text-emerald-500 inline" />
                        ) : (
                          <ArrowUpRight className={`w-3 h-3 opacity-60 inline ${theme.isLight ? 'text-indigo-500' : 'text-sky-400'}`} />
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
