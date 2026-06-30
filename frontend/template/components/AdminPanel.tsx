/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { 
  ShieldAlert, CheckCircle2, ChevronRight, Play, AlertTriangle, 
  Terminal, RefreshCw, Cpu, Activity, Server, Radio, KeyRound 
} from 'lucide-react';
import { AdminSystemStatus, AuditLog } from '../types';
import { useLanguage } from '../LanguageContext';

interface AdminPanelProps {
  systemStatus: AdminSystemStatus;
  auditLogs: AuditLog[];
  onTriggerSmokeRun: () => void;
  onTriggerIndexRebuild: () => void;
  onTriggerRpcPing: () => void;
  onTriggerMultisigSign: (id: string) => void;
}

export default function AdminPanel({
  systemStatus,
  auditLogs,
  onTriggerSmokeRun,
  onTriggerIndexRebuild,
  onTriggerRpcPing,
  onTriggerMultisigSign
}: AdminPanelProps) {
  const [skipGraylist, setSkipGraylist] = useState(true);
  const [pingSpeed, setPingSpeed] = useState(14);
  const [runningSmoke, setRunningSmoke] = useState(false);
  const [rebuildingIndex, setRebuildingIndex] = useState(false);
  const [measuringPing, setMeasuringPing] = useState(false);
  const { lang, t, localizeAuditLog } = useLanguage();

  // Trigger simulated ping test
  const executePingAction = () => {
    setMeasuringPing(true);
    setTimeout(() => {
      onTriggerRpcPing();
      setPingSpeed(Math.floor(Math.random() * 25) + 8);
      setMeasuringPing(false);
    }, 800);
  };

  // Trigger simulated index rebuild
  const executeIndexAction = () => {
    setRebuildingIndex(true);
    setTimeout(() => {
      onTriggerIndexRebuild();
      setRebuildingIndex(false);
    }, 1200);
  };

  // Trigger simulated contract smoke gas testing
  const executeSmokeAction = () => {
    setRunningSmoke(true);
    setTimeout(() => {
      onTriggerSmokeRun();
      setRunningSmoke(false);
    }, 1500);
  };

  return (
    <div className="space-y-8 py-2 text-left font-sans animate-fade-in">
      
      {/* SECTION 1: HEADER STAMPS (Trust Badge Wall) */}
      <div className="text-left space-y-2 pb-4 border-b border-white/5">
        <h2 className="text-3xl font-semibold tracking-tight text-white flex items-center gap-2">
          <Activity className="w-8 h-8 text-[#7cf7c3]" />
          <span>{lang === 'zh' ? '多签共识智脑与自动化运维终端' : 'Operations & Verification Terminal'}</span>
        </h2>
        <p className="text-slate-400 text-sm max-w-2xl">
          {lang === 'zh' 
            ? '在此观测主网区块哈希同步高程，执行高并发防砸重入压测，或对多签智能授权池进行联署验证投票。' 
            : 'Observe block synchronizations, execute gas safety smoke benchmarks, or sign multisig queues directly through automated consensus emulators.'}
        </p>
      </div>

      {/* HEALTH STATUS CERTIFICATE STAMP TILES */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        
        <div className="bg-slate-950/40 border border-emerald-500/20 p-4 rounded-xl text-center space-y-1">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto" />
          <div className="text-[10px] uppercase font-mono text-slate-400 tracking-wider">{lang === 'zh' ? 'MySQL 数据库后端' : 'MySQL BACKEND'}</div>
          <div className="text-xs font-mono font-bold text-white">{lang === 'zh' ? '服务运行健康' : 'HEALTHY'}</div>
        </div>

        <div className="bg-slate-950/40 border border-emerald-500/20 p-4 rounded-xl text-center space-y-1">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto" />
          <div className="text-[10px] uppercase font-mono text-slate-400 tracking-wider">{lang === 'zh' ? '守护索引服务端' : 'INDEXER WORKER'}</div>
          <div className="text-xs font-mono font-bold text-white">{lang === 'zh' ? '高程解析在线' : 'ONLINE'}</div>
        </div>

        <div className="bg-slate-950/40 border border-emerald-500/20 p-4 rounded-xl text-center space-y-1">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto" />
          <div className="text-[10px] uppercase font-mono text-slate-400 tracking-wider">{lang === 'zh' ? 'RPC 共识网络账目' : 'RPC NETWORK'}</div>
          <div className="text-xs font-mono font-bold text-emerald-400">{lang === 'zh' ? '账本完全同步' : 'SYNCED'}</div>
        </div>

        <div className="bg-slate-950/40 border border-emerald-500/20 p-4 rounded-xl text-center space-y-1">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto" />
          <div className="text-[10px] uppercase font-mono text-slate-400 tracking-wider">{lang === 'zh' ? '防砸重入燃气压测' : 'SMOKE GAS TEST'}</div>
          <div className="text-xs font-mono font-bold text-white">{lang === 'zh' ? '测试用例通过' : 'PASSED'}</div>
        </div>

        <div className="bg-slate-950/40 border border-emerald-500/20 p-4 rounded-xl text-center space-y-1 col-span-2 md:col-span-1">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto" />
          <div className="text-[10px] uppercase font-mono text-slate-400 tracking-wider">{lang === 'zh' ? '多签白名单共识池' : 'MULTISIG ROUTER'}</div>
          <div className="text-xs font-mono font-bold text-white">{lang === 'zh' ? '三签白名单就绪' : 'ACTIVE'}</div>
        </div>

      </div>

      {/* CORE OPERATIONS MODULES CARDS (Section 14.2) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        
        {/* Left Side: Operations Suite (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            
            {/* MODULE 1: RUNTIME SETTINGS & GRAYLISTS */}
            <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-6 space-y-4">
              <div className="flex gap-2 items-center text-white">
                <Server className="w-5 h-5 text-sky-400" />
                <h3 className="text-sm font-semibold font-mono uppercase tracking-wider">{lang === 'zh' ? '智能防砸防御机制开关' : 'Contract Guard Configuration'}</h3>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                {lang === 'zh' 
                  ? '修改哈希沙盒内执行合约的 Gas 最大消耗上限与可信认证白名单防刷。' 
                  : 'Tune gas-usage profiles and consensus safety conditions executed inside simulated block sandboxes.'}
              </p>
              
              <div className="pt-2 border-t border-white/5">
                <label className="flex items-center gap-2.5 text-xs font-mono text-slate-300 select-none cursor-pointer">
                  <input 
                    type="checkbox" 
                    checked={skipGraylist} 
                    onChange={(e) => setSkipGraylist(e.target.checked)}
                    className="w-4 h-4 rounded bg-slate-950 border border-white/15 text-sky-400 checked:bg-sky-450 focus:ring-0 cursor-pointer"
                  />
                  <span>{lang === 'zh' ? '跳过哈希沙盒风控预审查白名单' : 'Skip sandbox graylist check'}</span>
                </label>
              </div>
            </div>

            {/* MODULE 2: RPC TELEMETRY PINGS */}
            <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
              <div>
                <div className="flex gap-2 items-center text-white">
                  <Radio className="w-5 h-5 text-emerald-400 animate-pulse" />
                  <h3 className="text-sm font-semibold font-mono uppercase tracking-wider">{lang === 'zh' ? '心跳转播延迟检测' : 'RPC latency check'}</h3>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed mt-2">
                  {lang === 'zh' 
                    ? '测试多签验证人节点在低延迟测试网络内的心跳回执往返耗时。' 
                    : 'Sample roundtrip latency values for node coordination across geo-distributed US-East routers.'}
                </p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-white/5 font-mono text-xs">
                <div>
                  <span className="text-slate-500 text-[10px] uppercase">{lang === 'zh' ? '测速往返' : 'PING LATENCY'}</span>
                  <div className="text-lg font-bold text-emerald-300">{pingSpeed} ms</div>
                </div>
                <button
                  disabled={measuringPing}
                  onClick={executePingAction}
                  className="px-3.5 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 rounded-lg text-xs font-bold font-mono border border-emerald-500/20 flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  {measuringPing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3 h-3" />}
                  <span>{lang === 'zh' ? '即抽测脉搏' : 'Probe'}</span>
                </button>
              </div>
            </div>

            {/* MODULE 3: MANUAL INDEX REBUILDS */}
            <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
              <div>
                <div className="flex gap-2 items-center text-white">
                  <Cpu className="w-5 h-5 text-amber-300" />
                  <h3 className="text-sm font-semibold font-mono uppercase tracking-wider">{lang === 'zh' ? '区块时序漏记重拉轮巡' : 'Sync index rebuild'}</h3>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed mt-2">
                  {lang === 'zh' 
                    ? '强制对底层归档存储进行快速心跳扫描，重建遗漏的二级对换历史记录。' 
                    : 'Execute custom sweeps to fetch logs on the block height database, indexing missing curve swappings.'}
                </p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-white/5 font-mono text-xs">
                <div>
                  <span className="text-slate-500 text-[10px] uppercase">{lang === 'zh' ? '当前区块高度' : 'INDEX HEIGHT'}</span>
                  <div className="text-sm font-bold text-white">{systemStatus.blockHeight.toLocaleString()}</div>
                </div>
                <button
                  disabled={rebuildingIndex}
                  onClick={executeIndexAction}
                  className="px-3.5 py-2 bg-amber-550/10 hover:bg-amber-550/20 text-amber-300 rounded-lg text-xs font-bold font-mono border border-amber-500/20 flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  {rebuildingIndex ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3 h-3" />}
                  <span>{lang === 'zh' ? '全高重建' : 'Sweep'}</span>
                </button>
              </div>
            </div>

            {/* MODULE 4: CONTRACT SECURITY BENCHMARKS */}
            <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-6 space-y-4 flex flex-col justify-between">
              <div>
                <div className="flex gap-2 items-center text-white">
                  <ShieldAlert className="w-5 h-5 text-red-400" />
                  <h3 className="text-sm font-semibold font-mono uppercase tracking-wider">{lang === 'zh' ? '高并发防砸防侵压测' : 'Smoke-Loop Gas analysis'}</h3>
                </div>
                <p className="text-[11px] text-slate-450 leading-relaxed mt-2">
                  {lang === 'zh' 
                    ? '对锚定金库进行模拟 10,000 TPS 循环高并发转账，侦测防砸与套利漏洞。' 
                    : 'Simulate high-concurrency reentrancy stress vectors across active AVM Vault contract instances.'}
                </p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-white/5 font-mono text-xs">
                <div>
                  <span className="text-slate-500 text-[10px] uppercase">{lang === 'zh' ? '安全测试回执' : 'SMOKE LOG STATUS'}</span>
                  <div className="text-sm font-bold text-white">{lang === 'zh' ? '防重入安全' : 'Gas Optimistic'}</div>
                </div>
                <button
                  disabled={runningSmoke}
                  onClick={executeSmokeAction}
                  className="px-3.5 py-2 bg-red-950/40 hover:bg-red-900/40 text-red-300 rounded-lg text-xs font-bold font-mono border border-red-500/20 flex items-center gap-1.5 transition-all cursor-pointer"
                >
                  {runningSmoke ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3 h-3" />}
                  <span>{lang === 'zh' ? '执行暴力压测' : 'Benchmark'}</span>
                </button>
              </div>
            </div>

          </div>

          {/* MODULE 5: MULTISIG SIGNING DECK */}
          <div className="bg-white/[0.02] border border-white/10 rounded-2xl p-6 space-y-4">
            <div className="flex gap-2 items-center text-white border-b border-white/5 pb-3">
              <KeyRound className="w-5 h-5 text-indigo-400" />
              <h3 className="text-sm font-semibold font-mono uppercase tracking-wider">{lang === 'zh' ? '多签共识升级授权队列' : 'Multisig Authorization queue'}</h3>
            </div>

            <div className="space-y-3.5">
              <div className="bg-[#030712] border border-white/5 p-4 rounded-xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3.5 font-mono text-xs">
                <div className="text-left space-y-1">
                  <span className="px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-400 text-[8px] font-bold border border-indigo-500/20 uppercase">
                    {lang === 'zh' ? '多签审查序号 #19' : 'Queue index #19'}
                  </span>
                  <h4 className="text-sm font-bold text-white uppercase">{lang === 'zh' ? '白名单多链桥接核心路由: Layerzero' : 'Whitelist bridge router: Layerzero'}</h4>
                  <p className="text-[10px] text-slate-450 font-normal leading-normal font-sans">
                    {lang === 'zh' 
                      ? '允许已毕业的通证通过全链跨链胶囊。当前联署达成进度 2/3。' 
                      : 'Enable cross-chain message buffers on graduated liquidity positions. Awaiting 2 / 3 consensus confirmations.'}
                  </p>
                </div>
                <button
                  id="sign-multisig-trigger"
                  onClick={() => {
                    onTriggerMultisigSign('multisig-19');
                    alert(lang === 'zh' 
                      ? '通过自治签名收集器捕获了多签协调人签名！本合规跨链提案现已 100% 成功批准生效！' 
                      : 'Consensus signature collected from 0xDemoWallet coordinators! Whitelist proposal has successfully passed.');
                  }}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1 font-mono cursor-pointer"
                >
                  <span>{lang === 'zh' ? '签署多控同意' : 'Authorize Sign'}</span>
                </button>
              </div>
            </div>
          </div>

        </div>

        {/* Right Shell Log Stream terminal (5 cols) */}
        <div className="lg:col-span-5 flex flex-col bg-white/[0.02] border border-white/10 rounded-2xl overflow-hidden text-left font-mono text-xs">
          <div className="px-4 py-3 bg-white/[0.01] border-b border-white/10 flex items-center gap-1.5 text-slate-350">
            <Terminal className="w-4 h-4 text-sky-400" />
            <span>{lang === 'zh' ? '后台高程结算沙盒运行时实况运维日志轮巡终端' : 'Operational Log Output terminal'}</span>
          </div>

          <div className="p-4 flex-grow flex flex-col justify-between space-y-4 max-h-[420px] overflow-y-auto font-mono text-[11px] leading-relaxed text-slate-300">
            {/* Terminal lines streaming simulation */}
            <div className="space-y-3.5">
              {auditLogs.map((log) => {
                const localizedLog = localizeAuditLog(log);
                return (
                  <div key={localizedLog.id} className="space-y-0.5">
                    <div className="flex justify-between text-[9px] text-slate-500 font-mono">
                      <span className={`font-bold ${
                        localizedLog.status === 'success' ? 'text-emerald-450' :
                        localizedLog.status === 'warning' ? 'text-amber-450' :
                        localizedLog.status === 'error' ? 'text-red-405' :
                        'text-sky-450'
                      }`}>
                        [{localizedLog.module}]
                      </span>
                      <span>{localizedLog.timestamp}</span>
                    </div>
                    <p className="pl-2 border-l border-white/10 text-slate-300 font-sans">{localizedLog.message}</p>
                  </div>
                );
              })}
            </div>

            <div className="text-[10px] text-slate-500 italic pt-4 border-t border-white/5">
              {lang === 'zh' ? '正在监听主网交易纪元结转状态... 轮巡缓存缓冲就绪' : 'Listening for ledger triggers epochs... Output buffers streaming active.'}
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
