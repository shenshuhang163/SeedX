/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { TrendingUp, BarChart2, Shield, Calendar, RefreshCw } from 'lucide-react';
import { Project } from '../types';
import { useLanguage } from '../LanguageContext';
import { useTheme } from '../ThemeContext';

interface KLineChartProps {
  project: Project;
}

interface CandleData {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  floor: number;
}

export default function KLineChart({ project }: KLineChartProps) {
  const { lang, t } = useLanguage();
  const { theme } = useTheme();
  const [timeframe, setTimeframe] = useState<'1m' | '5m' | '1h' | '1d'>('1d');
  
  // Ref and size states for ResizeObserver
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 680, height: 350 });

  // Hover state for interactive crosshair
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [mouseY, setMouseY] = useState<number | null>(null);

  // ResizeObserver to handle canvas constraint sizing
  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      if (!entries || entries.length === 0) return;
      const { width, height } = entries[0].contentRect;
      setDimensions({
        width: Math.max(width, 300),
        height: Math.max(height, 280),
      });
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  // Generate deterministic candlestick data based on project attributes
  const candleSeries = useMemo<CandleData[]>(() => {
    const totalCandles = 40;
    const currentPrice = project.currentPrice;
    const floorPrice = project.floorPrice;
    
    // Seeded random number generator so charts look cohesive and stable
    const seedRandom = (index: number) => {
      const x = Math.sin(index + (project.id === 'neverzero' ? 3.5 : 1.2)) * 10000;
      return x - Math.floor(x);
    };

    // Generate timestamps
    const now = new Date();
    const timestamps: string[] = [];
    for (let i = 0; i < totalCandles; i++) {
      const d = new Date(now);
      if (timeframe === '1d') {
        d.setDate(now.getDate() - (totalCandles - 1 - i));
        const month = d.getMonth() + 1;
        const date = d.getDate();
        // Mimic Chinese text and formatting in the screenshot
        if (i === 0 || d.getDate() === 1 || date === 5 || date === 15 || date === 25) {
          timestamps.push(lang === 'zh' ? `${month}月` : `${month}/${date}`);
        } else if (date % 4 === 0) {
          timestamps.push(lang === 'zh' ? `${date}日` : `${date}d`);
        } else {
          timestamps.push('');
        }
      } else if (timeframe === '1h') {
        d.setHours(now.getHours() - (totalCandles - 1 - i));
        timestamps.push(`${d.getHours()}:00`);
      } else if (timeframe === '5m') {
        d.setMinutes(now.getMinutes() - (totalCandles - 1 - i) * 5);
        timestamps.push(`${d.getHours()}:${d.getMinutes() < 10 ? '0' : ''}${d.getMinutes()}`);
      } else { // 1m
        d.setMinutes(now.getMinutes() - (totalCandles - 1 - i));
        timestamps.push(`${d.getHours()}:${d.getMinutes() < 10 ? '0' : ''}${d.getMinutes()}`);
      }
    }

    // Mathematical progression of the Floor support line (rises quadratic as supply fills up)
    const floorCurve: number[] = [];
    for (let i = 0; i < totalCandles; i++) {
      const ratio = i / (totalCandles - 1);
      // Generate a smooth quadratic curve rising up to target floorPrice
      const floorValue = floorPrice * (0.45 + 0.55 * Math.pow(ratio, 2));
      floorCurve.push(Number(floorValue.toFixed(6)));
    }

    // Base trend generator corresponding to a highly realistic high-amplitude BSC token launch pump and correction
    const getBaseTrend = (idx: number) => {
      // Create a classic double top / launch pump curve
      if (idx < 12) {
        // High momentum initial launch pump
        const r = idx / 11;
        return 0.35 + 0.85 * Math.pow(r, 1.4); // goes from 0.35 to 1.2
      } else if (idx < 22) {
        // Sudden post-launch dump/retracement
        const r = (idx - 12) / 9;
        return 1.2 - 0.55 * Math.sin(r * Math.PI / 2); // dumps from 1.2 to 0.65
      } else if (idx < 32) {
        // Double top re-pump from floor backing
        const r = (idx - 22) / 9;
        return 0.65 + 0.4 * Math.sin(r * Math.PI / 2); // pumps back up to 1.05
      } else {
        // Stabilization toward 1.0
        const r = (idx - 32) / 7;
        return 1.05 - 0.05 * r; // ends at 1.0
      }
    };

    // 1. Generate unscaled values first
    const unscaledCandles: { open: number; close: number; high: number; low: number; volume: number }[] = [];
    
    for (let i = 0; i < totalCandles; i++) {
      const randVal = seedRandom(i);
      const trend = getBaseTrend(i);
      
      // Calculate closing price first
      const closeRaw = trend * (1 + (randVal - 0.5) * 0.22); // up to 11% daily swing
      
      // Set open price near the previous close price to represent continuous trading
      let openRaw = i === 0 
        ? closeRaw * 0.9 
        : unscaledCandles[i - 1].close * (1 + (seedRandom(i + 130) - 0.5) * 0.02);
      
      // Calculate volatile high/low wicks
      let highRaw = Math.max(openRaw, closeRaw) * (1 + seedRandom(i + 70) * 0.08); // high wicks can shoot up to 8%
      let lowRaw = Math.min(openRaw, closeRaw) * (1 - seedRandom(i + 120) * 0.08); // low wicks can drop down to 8%
      
      // Volume correlates with absolute candle body length and some noise
      const bodyDelta = Math.abs(openRaw - closeRaw) / trend;
      const baseVol = project.volume24h ? (project.volume24h / 30) : 5000;
      const volume = Math.floor(baseVol * (1 + bodyDelta * 8 + randVal * 2));
      
      unscaledCandles.push({
        open: openRaw,
        close: closeRaw,
        high: highRaw,
        low: lowRaw,
        volume
      });
    }

    // 2. Compute scaling factor to align the final close price with project.currentPrice
    const finalCloseUnscaled = unscaledCandles[totalCandles - 1].close;
    const scale = currentPrice / finalCloseUnscaled;

    // 3. Scale values and map to actual CandleData objects, ensuring values never break floorCurve rules
    const data: CandleData[] = unscaledCandles.map((c, i) => {
      const fLevel = floorCurve[i];
      let open = c.open * scale;
      let close = i === totalCandles - 1 ? currentPrice : c.close * scale;
      let high = c.high * scale;
      let low = c.low * scale;

      // Rigid protocol floor constraint protection
      if (low < fLevel * 1.002) low = fLevel * (1.002 + seedRandom(i) * 0.005);
      if (close < fLevel * 1.004) close = fLevel * (1.004 + seedRandom(i) * 0.006);
      if (open < fLevel * 1.006) open = fLevel * (1.006 + seedRandom(i) * 0.007);
      
      // Clean up boundaries
      high = Math.max(high, open, close);
      low = Math.min(low, open, close);

      return {
        time: timestamps[i],
        open: Number(open.toFixed(6)),
        close: Number(close.toFixed(6)),
        high: Number(high.toFixed(6)),
        low: Number(low.toFixed(6)),
        volume: c.volume,
        floor: fLevel
      };
    });

    return data;
  }, [project.currentPrice, project.floorPrice, project.id, timeframe, lang]);

  // Coordinates Mapping and scales
  const scales = useMemo(() => {
    const padding = { top: 30, right: 80, bottom: 30, left: 15 };
    const candles = candleSeries;
    
    if (candles.length === 0) return { xScale: () => 0, yScale: () => 0, vScale: () => 0, ...padding, yMin: 0, yMax: 0 };

    const yValues = candles.flatMap(c => [c.high, c.low, c.floor]);
    let yMin = Math.min(...yValues);
    let yMax = Math.max(...yValues);

    // Give some margin breathing room on Y-axis
    const yRange = yMax - yMin;
    yMin = Math.max(0, yMin - yRange * 0.12);
    yMax = yMax + yRange * 0.12;

    const maxVolume = Math.max(...candles.map(c => c.volume));

    const totalWidth = dimensions.width;
    const totalHeight = dimensions.height;

    const availWidth = totalWidth - padding.left - padding.right;
    const availHeight = totalHeight - padding.top - padding.bottom;

    const stepWidth = availWidth / candles.length;

    const xScale = (idx: number) => padding.left + idx * stepWidth + stepWidth / 2;
    const yScale = (val: number) => {
      const pct = (val - yMin) / (yMax - yMin);
      return padding.top + (1 - pct) * availHeight;
    };
    
    const vScale = (vol: number) => {
      if (maxVolume === 0) return 0;
      // Volume occupies 15% of bottom height
      const pct = vol / maxVolume;
      return pct * (availHeight * 0.15);
    };

    return { xScale, yScale, vScale, stepWidth, ...padding, yMin, yMax, maxVolume };
  }, [candleSeries, dimensions]);

  // Handle move inside chart to update interactive tracker crosshair
  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement, MouseEvent>) => {
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const relativeX = x - scales.left;
    const index = Math.floor(relativeX / scales.stepWidth);
    
    if (index >= 0 && index < candleSeries.length) {
      setHoverIndex(index);
      setMouseY(y);
    } else {
      setHoverIndex(null);
      setMouseY(null);
    }
  };

  const handleMouseLeave = () => {
    setHoverIndex(null);
    setMouseY(null);
  };

  // Currently inspected candle details
  const inspectedCandle = hoverIndex !== null ? candleSeries[hoverIndex] : candleSeries[candleSeries.length - 1];

  // Grid line values
  const yTicks = useMemo(() => {
    const ticks = [];
    const step = (scales.yMax - scales.yMin) / 6;
    for (let i = 1; i <= 5; i++) {
      ticks.push(scales.yMin + step * i);
    }
    return ticks;
  }, [scales.yMin, scales.yMax]);

  return (
    <div className={`border rounded-2xl flex flex-col justify-between text-left relative overflow-hidden transition-all duration-300 ${theme.isLight ? 'bg-white border-slate-205 shadow-xs' : 'bg-[#030712]/40 border-white/10'}`} id="candlestick-chart-container">
      {/* Chart Top Metadata Header from screenshot */}
      <div className={`flex flex-wrap items-center justify-between border-b px-5 py-3 gap-3 transition-colors ${theme.isLight ? 'border-slate-200 bg-slate-50' : 'border-white/10 bg-white/[0.01]'}`}>
        {/* Token details and live rates */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            {project.brandImage && (
              <img 
                src={project.brandImage} 
                alt={`${project.name} logo`} 
                referrerPolicy="no-referrer"
                className={`w-5 h-5 rounded-full object-cover shrink-0 border ${theme.isLight ? 'border-slate-200' : 'border-white/10'}`}
              />
            )}
            <span className={`font-sans font-extrabold text-sm ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>{project.name}</span>
            <span className={`font-mono text-[10px] uppercase font-bold ${theme.isLight ? 'text-slate-500' : 'text-slate-500'}`}>{project.symbol}</span>
          </div>

          <div className={`flex items-center gap-4 font-mono text-[11px] border-l pl-4 ${theme.isLight ? 'border-slate-200' : 'border-white/10'}`}>
            <div>
              <span className={`mr-1.5 ${theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-500'}`}>{lang === 'zh' ? '价格' : 'Price'}</span>
              <span className={`font-bold ${theme.isLight ? 'text-slate-950' : 'text-white'}`}>{project.currentPrice.toFixed(6)} BNB</span>
            </div>
            <div>
              <span className={`mr-1.5 ${theme.isLight ? 'text-slate-600 font-medium' : 'text-slate-500'}`}>{lang === 'zh' ? '地板价' : 'Floor'}</span>
              <span className="text-pink-550 font-bold">{project.floorPrice.toFixed(6)} BNB</span>
            </div>
          </div>
        </div>

        {/* Interactive timeframe pill selectors and active ticks */}
        <div className="flex items-center gap-3">
          {/* Timeframe switch */}
          <div className={`flex items-center border rounded-lg p-0.5 ${theme.isLight ? 'bg-slate-100 border-slate-200' : 'bg-[#050b18] border-white/10'}`}>
            {(['1m', '5m', '1h', '1d'] as const).map((tf) => (
              <button
                key={tf}
                onClick={() => setTimeframe(tf)}
                className={`px-2.5 py-1 text-[10px] font-bold font-mono rounded-md transition-all cursor-pointer ${
                  timeframe === tf 
                    ? theme.isLight 
                      ? 'bg-white text-indigo-700 shadow-xs border border-slate-200/60' 
                      : 'bg-white/10 text-white border border-white/10 shadow-sm' 
                    : theme.isLight
                      ? 'text-slate-500 hover:text-slate-900'
                      : 'text-slate-500 hover:text-slate-200'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <span className={`flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-1 rounded-lg border shrink-0 select-none transition-colors ${theme.isLight ? 'bg-emerald-50 text-emerald-800 border-emerald-305' : 'bg-[#10b981]/10 text-emerald-400 border border-[#10b981]/15'}`}>
            <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse"></span>
            <span>{lang === 'zh' ? '实时' : 'LIVE'}</span>
          </span>
        </div>
      </div>

      {/* Floating high-fidelity OHLC panel */}
      {inspectedCandle && (
        <div className={`border-b px-5 py-1.5 font-mono text-[10px] flex flex-wrap gap-x-4 gap-y-0.5 z-10 transition-colors ${theme.isLight ? 'bg-slate-50/80 border-slate-200 text-slate-700' : 'bg-[#050b18]/60 border-white/5 text-slate-400'}`}>
          <span className={theme.isLight ? 'text-indigo-650 font-bold' : 'text-sky-300 font-bold'}>{project.symbol}</span>
          <span>Open: <span className={inspectedCandle.close >= inspectedCandle.open ? 'text-emerald-555 font-semibold' : 'text-rose-555 font-semibold'}>{inspectedCandle.open.toFixed(6)}</span></span>
          <span>High: <span className="text-emerald-555 font-semibold">{inspectedCandle.high.toFixed(6)}</span></span>
          <span>Low: <span className="text-rose-555 font-semibold">{inspectedCandle.low.toFixed(6)}</span></span>
          <span>Close: <span className={inspectedCandle.close >= inspectedCandle.open ? 'text-emerald-555 font-semibold' : 'text-rose-555 font-semibold'}>{inspectedCandle.close.toFixed(6)}</span></span>
          <span>Vol: <span className={`font-semibold ${theme.isLight ? 'text-slate-900' : 'text-white'}`}>{inspectedCandle.volume.toLocaleString()}</span></span>
          {hoverIndex !== null && <span className={`ml-auto px-1 rounded ${theme.isLight ? 'bg-slate-200/60 text-slate-700' : 'bg-white/5 text-slate-500'}`}>{lang === 'zh' ? '历史数据' : 'History'}</span>}
        </div>
      )}

      {/* The main SVG K-line chart area with bounds mapping */}
      <div className="flex-grow p-4 relative" ref={containerRef} style={{ minHeight: '280px' }}>
        <svg
          width={dimensions.width}
          height={dimensions.height}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          className="absolute inset-0 select-none cursor-crosshair overflow-visible"
        >
          {/* Background Grid structure lines */}
          {yTicks.map((tick, i) => {
            const y = scales.yScale(tick);
            return (
              <g key={`y-grid-${i}`}>
                <line
                  x1={scales.left}
                  y1={y}
                  x2={dimensions.width - scales.right}
                  y2={y}
                  stroke={theme.isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.05)'}
                  strokeDasharray="2 4"
                />
                {/* Horizontal price values labels */}
                <text
                  x={dimensions.width - scales.right + 8}
                  y={y + 3}
                  fill={theme.isLight ? 'rgba(71, 85, 105, 0.9)' : 'rgba(156, 163, 175, 0.6)'}
                  fontSize={9}
                  fontFamily="monospace"
                >
                  {tick.toFixed(6)}
                </text>
              </g>
            );
          })}

          {/* Draw volume bars at the very bottom layout (15% height bounds) */}
          {candleSeries.map((c, i) => {
            const x = scales.xScale(i);
            const isUp = c.close >= c.open;
            const barHeight = scales.vScale(c.volume);
            const volumeY = dimensions.height - scales.bottom - barHeight;

            return (
              <rect
                key={`volume-${i}`}
                x={x - scales.stepWidth * 0.35}
                y={volumeY}
                width={scales.stepWidth * 0.7}
                height={Math.max(1, barHeight)}
                fill={isUp ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.15)'}
                stroke={isUp ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)'}
                strokeWidth={0.5}
              />
            );
          })}

          {/* Draw pink-shaded Area representing dynamic AVM floor backing */}
          {(() => {
            const points = candleSeries.map((c, i) => `${scales.xScale(i)},${scales.yScale(c.floor)}`);
            if (points.length === 0) return null;
            
            const startX = scales.xScale(0);
            const endX = scales.xScale(candleSeries.length - 1);
            const fillBottomY = dimensions.height - scales.bottom;
            
            const dPath = `M ${startX},${scales.yScale(candleSeries[0].floor)} ` + 
                         candleSeries.slice(1).map((c, i) => `L ${scales.xScale(i + 1)},${scales.yScale(c.floor)}`).join(' ') +
                         ` L ${endX},${fillBottomY} L ${startX},${fillBottomY} Z`;
            
            return (
              <g>
                <defs>
                  <linearGradient id="pinkFloorGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ef4444" stopOpacity={theme.isLight ? 0.08 : 0.15} />
                    <stop offset="100%" stopColor="#ef4444" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <path d={dPath} fill="url(#pinkFloorGrad)" />
                <path 
                  d={`M ${startX},${scales.yScale(candleSeries[0].floor)} ` + candleSeries.slice(1).map((c, i) => `L ${scales.xScale(i + 1)},${scales.yScale(c.floor)}`).join(' ')}
                  fill="none"
                  stroke="#ef4444"
                  strokeWidth={1.5}
                  strokeDasharray="2 3"
                />
              </g>
            );
          })()}

          {/* Draw Candlesticks */}
          {candleSeries.map((c, i) => {
            const x = scales.xScale(i);
            const yHigh = scales.yScale(c.high);
            const yLow = scales.yScale(c.low);
            const yOpen = scales.yScale(c.open);
            const yClose = scales.yScale(c.close);
            
            const isUp = c.close >= c.open;
            const candleWidth = Math.max(3, scales.stepWidth * 0.7);
            const candleBodyHeight = Math.max(1, Math.abs(yOpen - yClose));
            const yMinBody = Math.min(yOpen, yClose);

            const colorTheme = isUp ? '#10b981' : '#f43f5e';

            return (
              <g key={`candle-${i}`}>
                {/* Candle wick line shadow */}
                <line
                  x1={x}
                  y1={yHigh}
                  x2={x}
                  y2={yLow}
                  stroke={colorTheme}
                  strokeWidth={1.2}
                />
                {/* Candle solid filled body */}
                <rect
                  x={x - candleWidth / 2}
                  y={yMinBody}
                  width={candleWidth}
                  height={candleBodyHeight}
                  fill={colorTheme}
                  rx={0.5}
                />
              </g>
            );
          })}

          {/* Pink Floor supporting indicator horizontal label line at the right */}
          {(() => {
            const lastIdx = candleSeries.length - 1;
            const fx = scales.xScale(lastIdx);
            const fy = scales.yScale(project.floorPrice);
            return (
              <g>
                <line
                  x1={scales.left}
                  y1={fy}
                  x2={dimensions.width - scales.right}
                  y2={fy}
                  stroke="#ef4444"
                  strokeOpacity={theme.isLight ? 0.3 : 0.4}
                  strokeWidth={1}
                  strokeDasharray="2 2"
                />
                
                {/* Pink indicator badge matching screenshot exactly */}
                <g transform={`translate(${dimensions.width - scales.right}, ${fy - 7.5})`}>
                  <rect
                    width={72}
                    height={15}
                    rx={2}
                    fill="#ec4899"
                  />
                  <text
                    x={4}
                    y={10.5}
                    fill="#ffffff"
                    fontSize={8}
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    Floor {project.floorPrice.toFixed(6)}
                  </text>
                </g>
              </g>
            );
          })()}

          {/* Green actual current market price horizontal label line at the right */}
          {(() => {
            const py = scales.yScale(project.currentPrice);
            return (
              <g>
                <line
                  x1={scales.left}
                  y1={py}
                  x2={dimensions.width - scales.right}
                  y2={py}
                  stroke="#10b981"
                  strokeOpacity={0.6}
                  strokeWidth={1.2}
                />
                
                {/* Green price tag mapping */}
                <g transform={`translate(${dimensions.width - scales.right}, ${py - 7.5})`}>
                  <rect
                    width={72}
                    height={15}
                    rx={2}
                    fill="#10b981"
                  />
                  <text
                    x={4}
                    y={10.5}
                    fill="#ffffff"
                    fontSize={8}
                    fontFamily="monospace"
                    fontWeight="bold"
                  >
                    {project.currentPrice.toFixed(6)}
                  </text>
                </g>
              </g>
            );
          })()}

          {/* Interactive cursor tracking lines (hover crosshairs) */}
          {hoverIndex !== null && inspectedCandle && (
            <g>
              {/* Vertical tracking dashed helper */}
              <line
                x1={scales.xScale(hoverIndex)}
                y1={scales.top}
                x2={scales.xScale(hoverIndex)}
                y2={dimensions.height - scales.bottom}
                stroke={theme.isLight ? 'rgba(0,0,0,0.2)' : 'rgba(255, 255, 255, 0.25)'}
                strokeDasharray="3 3"
                strokeWidth={1}
              />

              {/* Horizontal tracked closing value line helper */}
              {mouseY !== null && (
                <line
                  x1={scales.left}
                  y1={mouseY}
                  x2={dimensions.width - scales.right}
                  y2={mouseY}
                  stroke={theme.isLight ? 'rgba(0,0,0,0.2)' : 'rgba(255, 255, 255, 0.25)'}
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
              )}

              {/* Vertical x-axis selected point label */}
              {inspectedCandle.time && (
                <g transform={`translate(${scales.xScale(hoverIndex) - 25}, ${dimensions.height - scales.bottom + 4})`}>
                  <rect
                    width={50}
                    height={14}
                    rx={2}
                    fill={theme.isLight ? '#f1f5f9' : '#1e293b'}
                    stroke={theme.isLight ? '#cbd5e1' : 'rgba(255,255,255,0.15)'}
                    strokeWidth={0.5}
                  />
                  <text
                    x={25}
                    y={10}
                    textAnchor="middle"
                    fill={theme.isLight ? '#475569' : '#9ca3af'}
                    fontSize={8}
                    fontFamily="sans-serif"
                  >
                    {inspectedCandle.time}
                  </text>
                </g>
              )}
            </g>
          )}

          {/* Horizontal X-Axis timeframes labels */}
          {candleSeries.map((c, i) => {
            if (!c.time) return null;
            const x = scales.xScale(i);
            
            return (
              <text
                key={`x-label-${i}`}
                x={x}
                y={dimensions.height - 8}
                textAnchor="middle"
                fill={theme.isLight ? 'rgba(71, 85, 105, 0.6)' : 'rgba(156, 163, 175, 0.4)'}
                fontSize={9}
                fontFamily="sans-serif"
              >
                {c.time}
              </text>
            );
          })}
        </svg>

        {/* Brand logo label trace at lower left corner exactly from screenshot */}
        <div className="absolute bottom-10 left-5 pointer-events-none opacity-20 flex items-center gap-1">
          <TrendingUp className={`w-4 h-4 ${theme.isLight ? 'text-slate-400' : 'text-white'}`} />
          <span className={`font-mono text-[9px] tracking-widest uppercase font-bold ${theme.isLight ? 'text-slate-550' : 'text-white'}`}>AVM CHART ENG</span>
        </div>
      </div>
    </div>
  );
}
