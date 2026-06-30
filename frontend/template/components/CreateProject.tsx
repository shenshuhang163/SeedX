/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { AlertOctagon, Check, Cpu, Image as ImageIcon, Info, Layers, Loader2, RefreshCw, Shield, Sparkles, Trash2, TrendingUp, Upload } from 'lucide-react';
import React, { useState } from 'react';

import { useLanguage } from '../LanguageContext';
import { Project } from '../types';

interface CreateProjectProps {
  onProjectCreated: (newProj: Project) => void;
  walletConnected: boolean;
  triggerWalletConnect: () => void;
  activeCreatorAddress: string;
}

export default function CreateProject({
  onProjectCreated,
  walletConnected,
  triggerWalletConnect,
  activeCreatorAddress
}: CreateProjectProps) {
  const { lang, t } = useLanguage();
  const [loading, setLoading] = useState(false);
  const [loadPercent, setLoadPercent] = useState(0);
  const [loadStatus, setLoadStatus] = useState('');

  // Form Inputs State
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [description, setDescription] = useState('');
  const [details, setDetails] = useState('');
  const [targetAmount, setTargetAmount] = useState(250000);
  const [maxSupply, setMaxSupply] = useState(5000000);
  const [nodePrice, setNodePrice] = useState(200);
  const [totalNodes, setTotalNodes] = useState(800);
  const [pledgeApy, setPledgeApy] = useState(22);
  const [brandImage, setBrandImage] = useState<string | null>(null);

  // Drag and Drop Drag Active state
  const [dragActive, setDragActive] = useState(false);

  // Under the hood premium ice-blue custom layouts
  const defaultTheme = {
    textColor: 'text-sky-300',
    accentColor: '#9be7ff',
    borderColor: 'border-sky-500/20',
    bgGradient: 'from-sky-950/30',
    radialBg: 'radial-gradient(circle at 50% 50%, rgba(155,231,255,0.15) 0%, transparent 70%)'
  };

  // Handle local logo file upload readers
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        alert(lang === 'zh' ? '图标图片不得大于 2MB。' : 'Image size should be less than 2MB.');
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          setBrandImage(event.target.result as string);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        alert(lang === 'zh' ? '图标图片不得大于 2MB。' : 'Image size should be less than 2MB.');
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          setBrandImage(event.target.result as string);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const triggerLaunchSimulation = () => {
    if (!name || !symbol || !description) {
      alert(lang === 'zh' ? '请完整填写代币全称、代号缩写和一句话摘要。' : 'Please fill out Token Name, Symbol, and Elevator Pitch.');
      return;
    }

    if (!walletConnected) {
      alert(lang === 'zh' ? '请点击右上角或下方连接钱包，以签名授权发布流程。' : 'Please connect your Demo Wallet to sign and authorize the deployment process.');
      return;
    }

    setLoading(true);
    setLoadPercent(0);
    setLoadStatus(lang === 'zh' ? '正在编写创世状态账簿、标定清算硬位与地板价保护安全参数...' : 'Serializing launch parameters & floor safety locks...');

    // Progress Simulation Timing Loop
    const steps = lang === 'zh' ? [
      { percentage: 20, label: '正在打包链上创世代币数据架构配置...' },
      { percentage: 40, label: '正在等待您的模拟签名凭证安全授权认证...' },
      { percentage: 65, label: '正在向去中心共识节点路由器广播创世区块...' },
      { percentage: 85, label: '守护索引器正在快照全网区块高度并保存您所上传的品牌视觉LOGO...' },
      { percentage: 100, label: '代币出场部署校验通过！新发行合约实例已永久归档生效率。' }
    ] : [
      { percentage: 20, label: 'Packing on-chain metadata structures...' },
      { percentage: 40, label: 'Awaiting mock provider wallet signature approval...' },
      { percentage: 65, label: 'Broadcasting transactions to consensus routers...' },
      { percentage: 85, label: 'Worker indexing system synchronizing ledger height and brand visual assets...' },
      { percentage: 100, label: 'Integration validated! Launch parameters successfully stored.' }
    ];

    let currentStepIdx = 0;
    const interval = setInterval(() => {
      if (currentStepIdx < steps.length) {
        setLoadPercent(steps[currentStepIdx].percentage);
        setLoadStatus(steps[currentStepIdx].label);
        currentStepIdx++;
      } else {
        clearInterval(interval);
        
        // Finalize state save
        const finalizedProject: Project = {
          id: symbol.toLowerCase() + '-token',
          name: name,
          symbol: symbol.toUpperCase(),
          description: description,
          details: details || (lang === 'zh'
            ? `本代币是由发起人团队通过去中心化 AVM 发射台自主生成的创世高阶资产 ${name} (${symbol.toUpperCase()}) 深度技术详情描述。参数经智能协议托管刚性锁定。`
            : `This is the comprehensive product story of ${name} (${symbol.toUpperCase()}) compiled dynamically inside the launchpad. Core parameters enforce static buybacks.`),
          status: 'node_sale', // Enters node sale stage
          textColor: defaultTheme.textColor,
          accentColor: defaultTheme.accentColor,
          borderColor: defaultTheme.borderColor,
          bgGradient: defaultTheme.bgGradient,
          radialBg: defaultTheme.radialBg,
          currentPrice: 0.10, // Starting default price
          floorPrice: targetAmount / (maxSupply * 1.5), // Formula calculated floor price
          supply: 0,
          maxSupply: maxSupply,
          raisedAmount: 0,
          targetAmount: targetAmount,
          nodePrice: nodePrice,
          totalNodes: totalNodes,
          soldNodes: 0,
          pledgeApy: pledgeApy,
          totalPledged: 0,
          lpSplits: { nodes: 45, creator: 40, platform: 15 },
          creatorAddress: activeCreatorAddress,
          brandImage: brandImage || undefined
        };

        onProjectCreated(finalizedProject);
        setLoading(false);
      }
    }, 900);
  };

  return (
    <div className="text-white space-y-8 py-4 animate-fade-in">
      {/* Narrative Section Header */}
      <div className="text-left space-y-2 pb-4 border-b border-white/5">
        <h2 className="text-3xl font-semibold tracking-tight text-white flex items-center gap-2">
          <Sparkles className="w-8 h-8 text-sky-400" />
          <span>{lang === 'zh' ? '创世代币一键发布市场' : t('create.title')}</span>
        </h2>
        <p className="text-slate-400 text-sm max-w-2xl font-sans">
          {lang === 'zh' 
            ? '所有关键经济模型及品牌视觉在此页面统一设置，智能协议代扣代托管，在去中心 AVM 网络内快捷布防。'
            : t('create.desc')}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Input Form - Single unified page (8 cols) */}
        <div className="lg:col-span-8 bg-white/[0.02] border border-white/10 rounded-2xl p-6 sm:p-8 space-y-8 text-left relative overflow-hidden">
          
          {/* SECTION 1: IDENTITY */}
          <div className="space-y-4 border-b border-white/5 pb-6">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-sky-400/20 text-sky-400 flex items-center justify-center font-mono text-xs font-bold">1</span>
              <h3 className="text-lg font-medium text-white">{lang === 'zh' ? '定义代币创世基础属性' : 'Define Token Identity'}</h3>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-sans">
              <div className="md:col-span-2 space-y-2">
                <label className="block text-xs font-mono uppercase text-slate-450">{t('create.form.name')}</label>
                <input 
                  type="text" 
                  value={name} 
                  required
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., RiseAI Cognitive Network" 
                  className="w-full bg-[#030712] border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-sky-400 transition-all"
                />
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-mono uppercase text-slate-450">{t('create.form.symbol')}</label>
                <input 
                  type="text" 
                  value={symbol} 
                  required
                  onChange={(e) => setSymbol(e.target.value)}
                  placeholder="e.g., RISEAI" 
                  className="w-full bg-[#030712] border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-sky-400 transition-all font-mono uppercase"
                />
              </div>
            </div>

            <div className="space-y-2 font-sans">
              <label className="block text-xs font-mono uppercase text-slate-450">{t('create.form.pitch')}</label>
              <input 
                type="text" 
                value={description} 
                required
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g., Decentralized compute-credit tokens that auto-rebalance through curve pricing..." 
                maxLength={160}
                className="w-full bg-[#030712] border border-white/10 rounded-xl px-3.5 py-3 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-sky-400 transition-all"
              />
            </div>

            <div className="space-y-2 font-sans">
              <label className="block text-xs font-mono uppercase text-slate-450">{t('create.form.details')}</label>
              <textarea 
                value={details} 
                onChange={(e) => setDetails(e.target.value)}
                rows={3}
                placeholder={lang === 'zh' ? '细化讲解您的技术理念、网络应用支撑模式等长篇书写。' : 'Detail how your protocol, services, stakers, and curve trading operate.'} 
                className="w-full bg-[#030712] border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:border-sky-400 transition-all resize-none"
              />
            </div>
          </div>

          {/* SECTION 2: CUSTOM BRAND IMAGE UPLOAD */}
          <div className="space-y-4 border-b border-white/5 pb-6 font-sans">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 flex items-center justify-center font-mono text-xs font-bold">2</span>
              <h3 className="text-lg font-medium text-white">{lang === 'zh' ? '上传品牌风格视觉LOGO/图像' : 'Upload Brand Visual Image'}</h3>
            </div>
            <p className="text-xs text-slate-400">{lang === 'zh' ? '请拖拽或选择您项目的官方标识/主视觉。该资产会在代币大厅卡片与二级曲线详情页中做核心展示。' : 'Upload a custom emblem or vector image for your protocol. This logo anchors roadshow presentations.'}</p>

            {/* Drag and Drop Container */}
            <div 
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-2xl p-6 transition-all relative flex flex-col items-center justify-center min-h-[160px] cursor-pointer ${
                dragActive 
                  ? 'border-sky-400 bg-sky-400/5' 
                  : brandImage 
                    ? 'border-emerald-500/30 bg-emerald-500/[0.02]' 
                    : 'border-white/10 hover:border-white/20 bg-white/[0.01]'
              }`}
            >
              <input 
                type="file" 
                id="brand-image-picker"
                accept="image/*"
                onChange={handleLogoUpload}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
              />

              {brandImage ? (
                <div className="relative z-30 flex flex-col items-center gap-3 text-center">
                  <div className="relative group">
                    <img 
                      src={brandImage} 
                      alt="Brand Custom Logo" 
                      referrerPolicy="no-referrer"
                      className="w-20 h-20 rounded-2xl object-cover border border-emerald-500/20 shadow-lg shadow-emerald-550/10"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setBrandImage(null);
                      }}
                      className="absolute -top-2 -right-2 bg-red-600 hover:bg-red-700 text-white p-1.5 rounded-full shadow-md hover:scale-110 transition-all z-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-xs text-slate-350">
                    <span className="text-emerald-400 font-bold">●</span> {lang === 'zh' ? '品牌图像已就绪' : 'Brand Image loaded successfully'}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center p-4 text-center pointer-events-none space-y-2">
                  <div className="p-3 bg-white/5 rounded-full border border-white/15">
                    <Upload className="w-6 h-6 text-slate-400" />
                  </div>
                  <div className="text-sm font-medium text-slate-250">
                    <span className="text-sky-300 font-semibold">{lang === 'zh' ? '点击上传' : 'Click to upload'}</span> {lang === 'zh' ? '或将图像拖拽至此' : 'or drag & drop logo here'}
                  </div>
                  <p className="text-[10px] text-slate-500 font-mono">PNG, JPG, WEBP, SVG (Max 2MB)</p>
                </div>
              )}
            </div>
          </div>

          {/* SECTION 3: ECONOMIC PARAMETERS */}
          <div className="space-y-4 border-b border-white/5 pb-6">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center font-mono text-xs font-bold">3</span>
              <h3 className="text-lg font-medium text-white">{lang === 'zh' ? '验证节点质押与年化设定' : 'Staking & Node Parameters'}</h3>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2 font-sans">
                <label className="block text-xs font-mono uppercase text-slate-450">{t('create.form.node.price')}</label>
                <input 
                  type="number" 
                  value={nodePrice} 
                  onChange={(e) => setNodePrice(Number(e.target.value))}
                  className="w-full bg-[#030712] border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-sky-400 font-mono"
                />
              </div>

              <div className="space-y-2 font-sans">
                <label className="block text-xs font-mono uppercase text-slate-450">{t('create.form.node.total')}</label>
                <input 
                  type="number" 
                  value={totalNodes} 
                  onChange={(e) => setTotalNodes(Number(e.target.value))}
                  className="w-full bg-[#030712] border border-white/10 rounded-xl px-4 py-3 text-sm text-slate-200 focus:outline-none focus:border-sky-400 font-mono"
                />
              </div>

              <div className="space-y-2 md:col-span-2">
                <div className="flex justify-between items-center text-xs font-mono mb-1">
                  <span className="text-slate-450">{t('create.form.node.apy')}</span>
                  <span className="text-[#f7d794] font-bold">{pledgeApy}% APY</span>
                </div>
                <input 
                  type="range" 
                  min={5} 
                  max={40} 
                  value={pledgeApy} 
                  onChange={(e) => setPledgeApy(Number(e.target.value))}
                  className="w-full h-1.5 bg-slate-900 rounded-lg appearance-none cursor-pointer accent-amber-400"
                />
                <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                  <span>5% {lang === 'zh' ? '稳定分配' : 'Stabilizer'}</span>
                  <span>40% {lang === 'zh' ? '激进高爆' : 'Extreme APY'}</span>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-amber-500/5 border border-amber-400/10 flex gap-3 text-xs leading-relaxed text-slate-300 font-sans">
              <Cpu className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <span className="font-semibold text-white">{lang === 'zh' ? '早期节点融通储备估值：' : 'Node Backing Fund:'}</span> {lang === 'zh' ? '本期发行的验证许可证全部售罄时，将一共募集并锁入 ' : 'If all node keys are completely subscribed, it will raise up to '} <span className="font-bold text-amber-300">${(nodePrice * totalNodes).toLocaleString()} USD</span> {lang === 'zh' ? ' 的保证金资金，为联合定价曲线筑基稳护。' : ' of collateralized support to secure your token curves.'}
              </div>
            </div>
          </div>

          {/* SECTION 4: RESONANCE SCALE */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-sky-450/20 text-sky-300 flex items-center justify-center font-mono text-xs font-bold">4</span>
              <h3 className="text-lg font-medium text-white">{lang === 'zh' ? '确定公募融资与底线承兑' : 'Determine Raising Scale'}</h3>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs font-mono">
                  <span className="text-slate-450">{t('create.form.raise')}</span>
                  <span className="text-sky-300 font-bold">${targetAmount.toLocaleString()} USD</span>
                </div>
                <input 
                  type="range" 
                  min={50000} 
                  max={1000000} 
                  step={25000}
                  value={targetAmount} 
                  onChange={(e) => setTargetAmount(Number(e.target.value))}
                  className="w-full h-1.5 bg-slate-900 rounded-lg appearance-none cursor-pointer accent-sky-400"
                />
                <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                  <span>$50,000 ({lang === 'zh' ? '起筹硬顶' : 'Min Scale'})</span>
                  <span>$1,000,000 ({lang === 'zh' ? '最大硬顶' : 'Max Cap'})</span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between items-center text-xs font-mono">
                  <span className="text-slate-450">{t('create.form.supply')}</span>
                  <span className="text-sky-300 font-bold">{maxSupply.toLocaleString()} {symbol || 'TOKEN'}</span>
                </div>
                <input 
                  type="range" 
                  min={500000} 
                  max={20000000} 
                  step={100000}
                  value={maxSupply} 
                  onChange={(e) => setMaxSupply(Number(e.target.value))}
                  className="w-full h-1.5 bg-slate-900 rounded-lg appearance-none cursor-pointer accent-sky-400"
                />
                <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                  <span>500,000</span>
                  <span>20,000,000 Limit</span>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl bg-sky-500/5 border border-sky-400/10 flex gap-3 text-xs leading-relaxed text-slate-300 font-sans">
              <Info className="w-5 h-5 text-sky-400 shrink-0" />
              <div>
                <span className="font-semibold text-white">{lang === 'zh' ? '刚性承兑地板价保障原理：' : 'The Floor Pricing Concept:'}</span> {lang === 'zh' ? '基于您锁定的储备金硬顶与最大代币发行， AVM 算法会在公募达成后自动将刚兑保底价线标定为 ' : 'Based on your Target and maximum supply parameters, the dynamic AVM launch algorithms will anchor a baseline value of roughly '} <span className="font-bold text-emerald-400">${(targetAmount / (maxSupply * 1.5)).toFixed(3)}</span> {lang === 'zh' ? ' USDC美金（支持二级交易用户全天候刚性承兑回购）。' : ' as the mathematically protected return price.'}
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-white/5 space-y-4">
            {/* Wallet missing and warning info */}
            {!walletConnected ? (
              <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 flex flex-col sm:flex-row justify-between items-center gap-4 text-left">
                <div className="flex gap-2.5 text-xs text-slate-350">
                  <AlertOctagon className="w-5 h-5 text-red-400 shrink-0" />
                  <div>
                    <span className="font-bold text-white">{lang === 'zh' ? '钱包未签名识别：' : 'Provider Disconnected:'}</span> {t('create.form.dis')}
                  </div>
                </div>
                <button
                  onClick={triggerWalletConnect}
                  className="px-4 py-2 bg-gradient-to-r from-sky-400 to-indigo-500 text-slate-900 rounded-lg text-xs font-bold font-mono whitespace-nowrap hover:opacity-90 transition-all cursor-pointer"
                >
                  {t('create.form.dis.btn')}
                </button>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/10 flex gap-2.5 text-xs text-slate-350 text-left">
                <Check className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <span className="font-bold text-white">{lang === 'zh' ? '冷热钱包联合授信成功：' : 'Wallet Linked:'}</span> {t('create.form.con')}
                </div>
              </div>
            )}

            {/* DEPLOY BUTTON */}
            <button
              onClick={triggerLaunchSimulation}
              disabled={loading || !walletConnected}
              className={`w-full py-4 rounded-xl font-bold text-sm tracking-wide transition-all text-slate-900 flex items-center justify-center gap-1.5 ${
                loading || !walletConnected
                  ? 'bg-slate-700 text-slate-450 cursor-not-allowed opacity-50'
                  : 'bg-gradient-to-r from-sky-300 via-emerald-300 to-amber-300 hover:opacity-95 active:scale-98 cursor-pointer shadow-lg shadow-sky-450/10'
              }`}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{lang === 'zh' ? '一键广播去中心布放创世代币合约' : t('create.btn.deploy')}</span>
            </button>
          </div>

          {/* SIMULATION LOADER OVERLAY */}
          {loading && (
            <div className="absolute inset-0 bg-[#030712]/95 flex flex-col items-center justify-center space-y-6 p-6 z-45 text-center">
              <div className="relative flex items-center justify-center">
                <Loader2 className="w-16 h-16 text-sky-400 animate-spin" />
                <span className="absolute font-mono text-xs font-bold text-white">{loadPercent}%</span>
              </div>
              <div className="space-y-2 max-w-sm">
                <h4 className="font-semibold text-lg text-white">{t('create.loading.title')}</h4>
                <p className="text-xs text-sky-300 font-mono animate-pulse">{loadStatus}</p>
                <div className="h-1.5 w-full bg-slate-900 rounded-full overflow-hidden">
                  <div 
                    className="h-full bg-gradient-to-r from-sky-450 via-emerald-450 to-amber-450 transition-all duration-300"
                    style={{ width: `${loadPercent}%` }}
                  ></div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Token Card Live Preview (4 cols) */}
        <div className="lg:col-span-4 space-y-6 text-left sticky top-6">
          <div className="uppercase tracking-widest text-[#9be7ff] font-mono text-[10px] font-bold">{t('create.preview.title')}</div>
          
          <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-6 relative overflow-hidden">
            <div className="absolute inset-0 opacity-40 pointer-events-none" style={{ background: defaultTheme.radialBg }}></div>
            
            <div className="relative z-10 space-y-6">
              <div className="flex justify-between items-center">
                <div className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 text-[10px] font-mono font-bold uppercase tracking-wider border border-amber-400/20">
                  {lang === 'zh' ? '节点预备认购中' : 'Node offering'}
                </div>
                <span className="text-[10px] text-slate-500 font-mono uppercase">AVM Standard v3</span>
              </div>

              {/* Symbol Icon Box & Text Header */}
              <div className="flex items-center gap-3">
                {brandImage ? (
                  <img 
                    src={brandImage} 
                    alt="Logo Preview" 
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-xl object-cover border border-white/10 shrink-0" 
                  />
                ) : (
                  <div className="w-14 h-14 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center font-mono text-xl font-bold shrink-0 text-sky-300">
                    {symbol ? symbol.slice(0, 2).toUpperCase() : 'L'}
                  </div>
                )}
                <div className="space-y-1">
                  <h4 className="text-xl font-bold tracking-tight text-white leading-tight truncate max-w-[150px]">
                    {name || (lang === 'zh' ? '代币全称' : 'Token Name')}
                  </h4>
                  <div className="text-xs font-mono font-bold text-sky-300">
                    {symbol ? symbol.toUpperCase() : 'SYMBOL'}
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-400 leading-relaxed min-h-[48px] text-left">
                {description || (lang === 'zh' ? '代币一句话摘要，将根据您的左侧输入实时同步在这里呈现...' : 'Elevator pitch summary matches live descriptions...')}
              </p>

              <div className="grid grid-cols-2 gap-4 pt-4 border-t border-white/5 font-mono text-[11px] leading-tight text-left">
                <div>
                  <div className="text-slate-500">{lang === 'zh' ? '筹资回购目标' : 'Raise Scale target'}</div>
                  <div className="text-xs font-bold text-white">${targetAmount.toLocaleString()}</div>
                </div>
                <div>
                  <div className="text-slate-500">{lang === 'zh' ? '流通曲线硬顶' : 'Maximum Supply'}</div>
                  <div className="text-xs font-bold text-white">{maxSupply.toLocaleString()}</div>
                </div>
                <div>
                  <div className="text-slate-500">{lang === 'zh' ? '节点首发许可' : 'Node offering'}</div>
                  <div className="text-xs font-bold text-white">{totalNodes} {lang === 'zh' ? '个密钥' : 'license keys'}</div>
                </div>
                <div>
                  <div className="text-slate-500 font-mono">{lang === 'zh' ? '预计质押年息' : 'Pledge Yield'}</div>
                  <div className="text-xs font-bold text-amber-300">{pledgeApy}% APY</div>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Guide */}
          <div className="p-5 rounded-2xl bg-white/[0.01] border border-white/5 space-y-3 text-left">
            <h5 className="text-xs font-semibold text-slate-300 flex items-center gap-1.5 font-sans">
              <Info className="w-4 h-4 text-sky-400" />
              <span>{lang === 'zh' ? '代币经济学兑现机制' : 'How Token parameters settle'}</span>
            </h5>
            <p className="text-[11px] text-slate-400 leading-relaxed font-sans">
              {t('create.preview.info')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
