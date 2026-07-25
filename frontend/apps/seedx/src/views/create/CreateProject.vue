<template>
  <div class="animate-fade-in space-y-8 py-4 text-white">
    <div class="space-y-2 border-b border-white/5 pb-4 text-left">
      <h2 class="flex items-center gap-2 text-3xl font-semibold tracking-tight text-white">
        <Sparkles class="h-8 w-8 text-sky-400" />
        <span>
          {{ isZh ? '创世代币一键发布市场' : t('launchpad.create.title') }}
        </span>
      </h2>
      <p class="max-w-2xl font-sans text-sm text-slate-400">
        {{
          isZh
            ? '所有关键经济模型及品牌视觉在此页面统一设置，智能协议代扣代托管，在去中心 AVM 网络内快捷布防。'
            : t('launchpad.create.desc')
        }}
      </p>
    </div>

    <div class="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
      <div
        class="relative space-y-8 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02] p-6 text-left sm:p-8 lg:col-span-8"
      >
        <a-form layout="vertical" :model="form" class="space-y-8">
          <div class="space-y-4 border-b border-white/5 pb-6">
            <div class="flex items-center gap-2">
              <span
                class="flex h-6 w-6 items-center justify-center rounded-full bg-sky-400/20 font-mono text-xs font-bold text-sky-400"
              >
                1
              </span>
              <h3 class="text-lg font-medium text-white">
                {{ isZh ? '定义代币创世基础属性' : 'Define Token Identity' }}
              </h3>
            </div>

            <div class="grid grid-cols-1 gap-4 font-sans md:grid-cols-3">
              <a-form-item class="mb-0 md:col-span-2" :label="t('launchpad.create.form.name')">
                <a-input
                  v-model:value="form.name"
                  placeholder="e.g., RiseAI Cognitive Network"
                  class="launchpad-input"
                />
              </a-form-item>
              <a-form-item
                class="mb-0"
                :label="t('launchpad.create.form.symbol')"
                :validate-status="symbolValidationStatus"
                :help="symbolValidationHelp"
              >
                <a-input
                  v-model:value="form.symbol"
                  :maxlength="10"
                  placeholder="e.g., RISEAI"
                  class="launchpad-input font-mono uppercase"
                />
              </a-form-item>
            </div>

            <a-form-item class="mb-0" :label="t('launchpad.create.form.pitch')">
              <a-input
                v-model:value="form.description"
                :maxlength="160"
                placeholder="e.g., Decentralized compute-credit tokens..."
                class="launchpad-input"
              />
            </a-form-item>

            <a-form-item class="mb-0" :label="t('launchpad.create.form.details')">
              <a-textarea
                v-model:value="form.details"
                :rows="3"
                :placeholder="
                  isZh
                    ? '细化讲解您的技术理念、网络应用支撑模式等长篇书写。'
                    : 'Detail how your protocol, services, stakers, and curve trading operate.'
                "
                class="launchpad-input resize-none"
              />
            </a-form-item>
          </div>

          <div class="space-y-4 border-b border-white/5 pb-6 font-sans">
            <div class="flex items-center gap-2">
              <span
                class="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-xs font-bold text-emerald-300"
              >
                2
              </span>
              <h3 class="text-lg font-medium text-white">
                {{ isZh ? '上传品牌风格视觉LOGO/图像' : 'Upload Brand Visual Image' }}
              </h3>
            </div>
            <p class="text-xs text-slate-400">
              {{
                isZh
                  ? '请拖拽或选择您项目的官方标识/主视觉。该资产会在代币大厅卡片与二级曲线详情页中做核心展示。'
                  : 'Upload a custom emblem or brand image for your protocol. This logo anchors roadshow presentations.'
              }}
            </p>

            <div
              class="relative flex min-h-[160px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 transition-all"
              :class="
                dragActive
                  ? 'border-sky-400 bg-sky-400/5'
                  : brandImage
                    ? 'border-emerald-500/30 bg-emerald-500/[0.02]'
                    : 'border-white/10 bg-white/[0.01] hover:border-white/20'
              "
              @dragenter.prevent="dragActive = true"
              @dragover.prevent="dragActive = true"
              @dragleave.prevent="dragActive = false"
              @drop.prevent="handleDrop"
            >
              <input
                ref="logoInputRef"
                type="file"
                accept="image/jpeg,image/png,image/gif,image/webp"
                class="absolute inset-0 z-20 h-full w-full cursor-pointer opacity-0"
                :disabled="logoUploading"
                @change="handleLogoUpload"
              />

              <div
                v-if="logoUploading"
                class="relative z-30 flex flex-col items-center gap-3 text-center"
              >
                <Loader2 class="h-8 w-8 animate-spin text-sky-400" />
                <div class="text-xs text-slate-400">
                  {{ isZh ? '正在上传品牌图像...' : 'Uploading brand image...' }}
                </div>
              </div>
              <div
                v-else-if="brandImage"
                class="relative z-30 flex flex-col items-center gap-3 text-center"
              >
                <div class="group relative">
                  <img
                    :src="brandImage"
                    alt="Brand Custom Logo"
                    referrerpolicy="no-referrer"
                    class="h-20 w-20 rounded-2xl border border-emerald-500/20 object-cover shadow-lg"
                  />
                  <button
                    type="button"
                    class="absolute -top-2 -right-2 z-40 rounded-full bg-red-600 p-1.5 text-white shadow-md transition-all hover:scale-110 hover:bg-red-700"
                    @click.stop.prevent="clearBrandImage"
                  >
                    <Trash2 class="h-3.5 w-3.5" />
                  </button>
                </div>
                <div class="text-slate-350 text-xs">
                  <span class="font-bold text-emerald-400">●</span>
                  {{ isZh ? '品牌图像已就绪' : 'Brand Image loaded successfully' }}
                </div>
              </div>
              <div
                v-else
                class="pointer-events-none flex flex-col items-center justify-center space-y-2 p-4 text-center"
              >
                <div class="rounded-full border border-white/15 bg-white/5 p-3">
                  <Upload class="h-6 w-6 text-slate-400" />
                </div>
                <div class="text-slate-250 text-sm font-medium">
                  <span class="font-semibold text-sky-300">
                    {{ isZh ? '点击上传' : 'Click to upload' }}
                  </span>
                  {{ isZh ? ' 或将图像拖拽至此' : ' or drag & drop logo here' }}
                </div>
                <p class="font-mono text-[12px] text-slate-500">PNG, JPG, GIF, WEBP (Max 2MB)</p>
              </div>
            </div>
          </div>

          <div class="space-y-4 border-b border-white/5 pb-6">
            <div class="flex items-center gap-2">
              <span
                class="flex h-6 w-6 items-center justify-center rounded-full bg-amber-500/20 font-mono text-xs font-bold text-amber-400"
              >
                3
              </span>
              <h3 class="text-lg font-medium text-white">
                {{ isZh ? '验证节点与档位参数' : 'Node & Scale Tier Parameters' }}
              </h3>
            </div>

            <div
              v-if="enabledTiers.length"
              class="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 font-sans text-xs text-slate-400"
            >
              <div class="flex items-start gap-2">
                <Lock class="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  {{
                    isZh
                      ? `请选择已启用的协议档位。节点数量/价格默认使用档位 default，可在范围内调整。节点预售时长由档位决定（${tierNodeSaleDurationHours} 小时），不作为创建参数提交。`
                      : `Select an enabled scale tier. Node count/price default to the tier defaults and can be adjusted within range. Node sale duration comes from the tier (${tierNodeSaleDurationHours}h) and is not submitted.`
                  }}
                </div>
              </div>
              <a-form-item class="mb-0" :label="isZh ? '协议档位' : 'Scale Tier'">
                <a-select
                  v-model:value="selectedScaleTier"
                  class="w-full"
                  :options="tierSelectOptions"
                />
              </a-form-item>
            </div>
            <div
              v-else
              class="rounded-xl border border-red-500/20 bg-red-500/10 p-3 font-sans text-xs text-red-300"
            >
              {{
                isZh
                  ? '协议档位配置未加载，请刷新页面后重试。'
                  : 'Scale tier config is not loaded. Please refresh and try again.'
              }}
            </div>

            <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
              <a-form-item class="mb-0" :label="t('launchpad.create.form.node.price')">
                <a-input-number
                  v-model:value="form.nodePrice"
                  :min="tierMinNodePrice"
                  :max="tierMaxNodePrice"
                  :step="1"
                  class="launchpad-input w-full"
                  :placeholder="String(tierDefaultNodePrice)"
                />
                <div class="mt-1 font-mono text-[12px] text-slate-500">
                  {{
                    isZh
                      ? `范围 ${tierMinNodePrice}–${tierMaxNodePrice}，默认 ${tierDefaultNodePrice} ${store.stableTokenSymbol}`
                      : `Range ${tierMinNodePrice}-${tierMaxNodePrice}, default ${tierDefaultNodePrice} ${store.stableTokenSymbol}`
                  }}
                </div>
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.form.node.total')">
                <a-input-number
                  v-model:value="form.nodeCount"
                  :min="tierMinNodeCount"
                  :max="tierMaxNodeCount"
                  :step="1"
                  class="launchpad-input w-full"
                  :placeholder="String(tierDefaultNodeCount)"
                />
                <div class="mt-1 font-mono text-[12px] text-slate-500">
                  {{
                    isZh
                      ? `范围 ${tierMinNodeCount}–${tierMaxNodeCount}，默认 ${tierDefaultNodeCount}`
                      : `Range ${tierMinNodeCount}-${tierMaxNodeCount}, default ${tierDefaultNodeCount}`
                  }}
                </div>
              </a-form-item>
              <div
                class="md:col-span-2 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 font-sans text-[11px] text-slate-400"
              >
                {{
                  isZh
                    ? '普通质押仓位不计年息；质押用于抵押加仓买入，请勿配置虚假 APY。'
                    : 'Ordinary pledge positions do not accrue APY; pledge is collateral for leveraged buy-in.'
                }}
              </div>
            </div>

            <div
              class="flex gap-3 rounded-xl border border-amber-400/10 bg-amber-500/5 p-4 font-sans text-xs leading-relaxed text-slate-300"
            >
              <Cpu class="h-5 w-5 shrink-0 text-amber-400" />
              <div>
                <span class="font-semibold text-white">
                  {{ isZh ? '早期节点融通储备估值：' : 'Node Backing Fund:' }}
                </span>
                {{
                  isZh
                    ? '本期发行的验证许可证全部售罄时，将一共募集并锁入 '
                    : 'If all node keys are completely subscribed, it will raise up to '
                }}
                <span class="font-bold text-amber-300">
                  ${{ tierNodeFund.toLocaleString() }} USD
                </span>
                {{
                  isZh
                    ? ' 的保证金资金，为联合定价曲线筑基稳护。'
                    : ' of collateralized support to secure your token curves.'
                }}
              </div>
            </div>
          </div>

          <div class="space-y-4 border-b border-white/5 pb-6">
            <div class="flex items-center gap-2">
              <span
                class="bg-sky-450/20 flex h-6 w-6 items-center justify-center rounded-full font-mono text-xs font-bold text-sky-300"
              >
                4
              </span>
              <h3 class="text-lg font-medium text-white">
                {{ isZh ? '高级设置（费率 / 附带锁仓资产）' : 'Advanced Settings' }}
              </h3>
            </div>
            <p class="font-sans text-xs text-slate-400">
              {{
                isZh
                  ? '以下参数由 Issuer 自定义并上链。节点附带锁仓资产默认关闭；开启后认购者需额外存入指定 BEP-20。'
                  : 'These Issuer parameters go on-chain. Optional attached locked asset is off by default; when enabled, subscribers must also deposit the external BEP-20.'
              }}
            </p>

            <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
              <a-form-item class="mb-0" :label="isZh ? '买入手续费 %' : 'Buy fee %'">
                <a-input-number
                  v-model:value="form.buyFeeRatePct"
                  :min="0.01"
                  :max="5"
                  :step="0.01"
                  :precision="2"
                  class="launchpad-input w-full"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="isZh ? '卖出手续费 %' : 'Sell fee %'">
                <a-input-number
                  v-model:value="form.sellFeeRatePct"
                  :min="0.01"
                  :max="5"
                  :step="0.01"
                  :precision="2"
                  class="launchpad-input w-full"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="isZh ? '盈利税 %' : 'Profit tax %'">
                <a-input-number
                  v-model:value="form.profitTaxRatePct"
                  :min="0"
                  :max="30"
                  :step="0.01"
                  :precision="2"
                  class="launchpad-input w-full"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="isZh ? '单笔买入最小' : 'Min single buy'">
                <a-input-number
                  v-model:value="form.minSingleBuy"
                  :min="1"
                  :step="1"
                  class="launchpad-input w-full"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="isZh ? '单笔买入最大' : 'Max single buy'">
                <a-input-number
                  v-model:value="form.maxSingleBuy"
                  :min="1"
                  :step="1"
                  class="launchpad-input w-full"
                />
              </a-form-item>
            </div>
            <p class="font-mono text-[11px] text-slate-500">
              {{
                isZh
                  ? '买卖费 0.01%–5.00%（步长 0.01%）；盈利税 0%–30.00%（步长 0.01%）；单笔最小 ≥ 1 稳定币。'
                  : 'Buy/sell fee 0.01%–5.00% (step 0.01%); profit tax 0%–30.00% (step 0.01%); min single buy ≥ 1 stable.'
              }}
            </p>

            <div class="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
              <div class="font-sans text-sm text-slate-200">
                {{ isZh ? '手续费四路分配（合计 10000 bps）' : 'Fee split (must total 10000 bps)' }}
              </div>
              <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
                <a-form-item class="mb-0" :label="isZh ? '地板 bps' : 'Floor bps'">
                  <a-input-number v-model:value="form.feeFloorBps" :min="5000" :max="10000" :step="1" class="launchpad-input w-full" />
                </a-form-item>
                <a-form-item class="mb-0" :label="isZh ? '节点 bps' : 'Node bps'">
                  <a-input-number v-model:value="form.feeNodeBps" :min="0" :max="5000" :step="1" class="launchpad-input w-full" />
                </a-form-item>
                <a-form-item class="mb-0" :label="isZh ? 'Issuer bps' : 'Issuer bps'">
                  <a-input-number v-model:value="form.feeIssuerBps" :min="0" :max="2500" :step="1" class="launchpad-input w-full" />
                </a-form-item>
                <a-form-item class="mb-0" :label="isZh ? '平台 bps' : 'Platform bps'">
                  <a-input-number v-model:value="form.feePlatformBps" :min="0" :max="2500" :step="1" class="launchpad-input w-full" />
                </a-form-item>
              </div>
              <div class="font-mono text-[11px]" :class="feeSplitValid ? 'text-emerald-400' : 'text-rose-400'">
                {{ isZh ? '手续费合计' : 'Fee total' }}: {{ feeSplitTotal }} / 10000
              </div>
            </div>

            <div class="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
              <div class="font-sans text-sm text-slate-200">
                {{ isZh ? '盈利税四路分配（合计 10000 bps）' : 'Tax split (must total 10000 bps)' }}
              </div>
              <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
                <a-form-item class="mb-0" :label="isZh ? '地板 bps' : 'Floor bps'">
                  <a-input-number v-model:value="form.taxFloorBps" :min="5000" :max="10000" :step="1" class="launchpad-input w-full" />
                </a-form-item>
                <a-form-item class="mb-0" :label="isZh ? '节点 bps' : 'Node bps'">
                  <a-input-number v-model:value="form.taxNodeBps" :min="0" :max="5000" :step="1" class="launchpad-input w-full" />
                </a-form-item>
                <a-form-item class="mb-0" :label="isZh ? 'Issuer bps' : 'Issuer bps'">
                  <a-input-number v-model:value="form.taxIssuerBps" :min="0" :max="2500" :step="1" class="launchpad-input w-full" />
                </a-form-item>
                <a-form-item class="mb-0" :label="isZh ? '平台 bps' : 'Platform bps'">
                  <a-input-number v-model:value="form.taxPlatformBps" :min="0" :max="2500" :step="1" class="launchpad-input w-full" />
                </a-form-item>
              </div>
              <div class="font-mono text-[11px]" :class="taxSplitValid ? 'text-emerald-400' : 'text-rose-400'">
                {{ isZh ? '盈利税合计' : 'Tax total' }}: {{ taxSplitTotal }} / 10000
              </div>
              <p class="font-mono text-[11px] text-slate-500">
                {{
                  isZh
                    ? '地板 ≥ 5000；Issuer+平台 ≤ 2500；手续费非地板三项派生的 LP creator+platform ≥ 1000。'
                    : 'Floor ≥ 5000; Issuer+Platform ≤ 2500; fee-derived LP creator+platform ≥ 1000.'
                }}
              </p>
            </div>

            <div class="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3">
              <div class="font-sans text-sm text-slate-300">
                {{ isZh ? '节点附带锁仓资产（可选）' : 'Attached locked asset (optional)' }}
              </div>
              <a-switch v-model:checked="form.altTokenEnabled" />
            </div>
            <div v-if="form.altTokenEnabled" class="grid grid-cols-1 gap-4 md:grid-cols-2">
              <a-form-item class="mb-0 md:col-span-2" :label="isZh ? '资产合约地址' : 'Asset address'">
                <a-input
                  v-model:value="form.altTokenAddress"
                  placeholder="0x..."
                  class="launchpad-input font-mono"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="isZh ? '每节点存入数量' : 'Amount per node'">
                <a-input-number
                  v-model:value="form.altTokenPerNode"
                  :min="0"
                  :step="1"
                  class="launchpad-input w-full"
                />
              </a-form-item>
            </div>
          </div>

          <div class="space-y-4">
            <div class="flex items-center gap-2">
              <span
                class="bg-sky-450/20 flex h-6 w-6 items-center justify-center rounded-full font-mono text-xs font-bold text-sky-300"
              >
                5
              </span>
              <h3 class="text-lg font-medium text-white">
                {{ isZh ? '募集目标（只读派生）' : 'Derived Raise Target' }}
              </h3>
            </div>

            <div class="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div class="space-y-3">
                <div class="flex items-center justify-between font-mono text-xs">
                  <span class="text-slate-450">{{ t('launchpad.create.form.raise') }}</span>
                  <span class="font-bold text-sky-300">
                    ${{ tierNodeFund.toLocaleString() }} USD
                  </span>
                </div>
                <div class="font-mono text-[12px] text-slate-500">
                  {{
                    isZh
                      ? '由 nodeCount × nodePrice 派生，不可单独设置。'
                      : 'Derived from nodeCount × nodePrice; not a free-form on-chain field.'
                  }}
                </div>
              </div>

              <div class="space-y-2">
                <div class="flex items-center justify-between font-mono text-xs">
                  <span class="text-slate-450">
                    {{ isZh ? '预览用展示供应量（非合约参数）' : 'Display supply (off-chain only)' }}
                  </span>
                  <span class="font-bold text-sky-300">
                    {{ form.maxSupply.toLocaleString() }} {{ form.symbol || 'TOKEN' }}
                  </span>
                </div>
                <input
                  v-model.number="form.maxSupply"
                  type="range"
                  min="500000"
                  max="20000000"
                  step="100000"
                  class="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-900 accent-sky-400"
                />
                <div class="mt-1 flex justify-between font-mono text-[12px] text-slate-500">
                  <span>500,000</span>
                  <span>20,000,000 Limit</span>
                </div>
              </div>
            </div>

            <div
              class="flex gap-3 rounded-xl border border-sky-400/10 bg-sky-500/5 p-4 font-sans text-xs leading-relaxed text-slate-300"
            >
              <Info class="h-5 w-5 shrink-0 text-sky-400" />
              <div>
                <span class="font-semibold text-white">
                  {{ isZh ? '刚性承兑地板价保障原理：' : 'The Floor Pricing Concept:' }}
                </span>
                {{
                  isZh
                    ? '基于您锁定的储备金硬顶与最大代币发行， AVM 算法会在公募达成后自动将刚兑保底价线标定为 '
                    : 'Based on your Target and maximum supply parameters, the dynamic AVM launch algorithms will anchor a baseline value of roughly '
                }}
                <span class="font-bold text-emerald-400">${{ floorPrice.toFixed(3) }}</span>
                {{
                  isZh
                    ? ' USDT美金（支持二级交易用户全天候刚性承兑回购）。'
                    : ' as the mathematically protected return price.'
                }}
              </div>
            </div>
          </div>
        </a-form>

        <div class="space-y-4 border-t border-white/5 pt-6">
          <div
            v-if="!walletConnected"
            class="flex flex-col items-center justify-between gap-4 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-left sm:flex-row"
          >
            <div class="text-slate-350 flex gap-2.5 text-xs">
              <AlertOctagon class="h-5 w-5 shrink-0 text-red-400" />
              <div>
                <span class="font-bold text-white">
                  {{ isZh ? '钱包未签名识别：' : 'Provider Disconnected:' }}
                </span>
                {{ t('launchpad.create.form.dis._self') }}
              </div>
            </div>
            <button
              type="button"
              :disabled="walletConnecting"
              class="cursor-pointer rounded-lg bg-gradient-to-r from-sky-400 to-indigo-500 px-4 py-2 font-mono text-xs font-bold whitespace-nowrap text-slate-900 transition-all hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              @click="handleConnectWallet"
            >
              <span v-if="walletConnecting" class="flex items-center gap-1.5">
                <Loader2 class="h-3.5 w-3.5 animate-spin" />
                {{ t('launchpad.create.form.dis.btn') }}
              </span>
              <span v-else>{{ t('launchpad.create.form.dis.btn') }}</span>
            </button>
          </div>
          <div
            v-else
            class="text-slate-350 flex gap-2.5 rounded-xl border border-emerald-500/10 bg-emerald-500/5 p-4 text-left text-xs"
          >
            <Check class="h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <span class="font-bold text-white">
                {{ isZh ? '冷热钱包联合授信成功：' : 'Wallet Linked:' }}
              </span>
              {{ t('launchpad.create.form.con') }}
            </div>
          </div>

          <button
            type="button"
            :disabled="loading || !walletConnected"
            class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-4 text-sm font-bold tracking-wide transition-all"
            :class="
              loading || !walletConnected
                ? 'text-slate-450 cursor-not-allowed bg-slate-700 opacity-50'
                : 'shadow-sky-450/10 bg-gradient-to-r from-sky-300 via-emerald-300 to-amber-300 text-slate-900 shadow-lg hover:opacity-95 active:scale-98'
            "
            @click="triggerLaunchSimulation"
          >
            <span class="flex items-center justify-center gap-1.5">
              <Loader2 v-if="loading" class="h-4 w-4 shrink-0 animate-spin" />
              <Sparkles v-else class="h-4 w-4 shrink-0" />
              {{
                loading
                  ? loadStatus
                  : isZh
                    ? '一键广播去中心布放创世代币合约'
                    : t('launchpad.create.btn.deploy')
              }}
            </span>
          </button>
        </div>
      </div>

      <div class="sticky top-6 space-y-6 text-left lg:col-span-4">
        <div class="font-mono text-[12px] font-bold tracking-widest text-[#9be7ff] uppercase">
          {{ t('launchpad.create.preview.title') }}
        </div>

        <div
          class="relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02] p-6"
        >
          <div
            class="pointer-events-none absolute inset-0 opacity-40"
            :style="{ background: defaultTheme.radialBg }"
          />

          <div class="relative z-10 space-y-6">
            <div class="flex items-center justify-between">
              <div
                class="rounded border border-amber-400/20 bg-amber-500/10 px-2 py-0.5 font-mono text-[12px] font-bold tracking-wider text-amber-400 uppercase"
              >
                {{ isZh ? '节点预备认购中' : 'Node offering' }}
              </div>
              <span class="font-mono text-[12px] text-slate-500 uppercase">AVM Standard v3</span>
            </div>

            <div class="flex items-center gap-3">
              <img
                v-if="brandImage"
                :src="brandImage"
                alt="Logo Preview"
                referrerpolicy="no-referrer"
                class="h-14 w-14 shrink-0 rounded-xl border border-white/10 object-cover"
              />
              <div
                v-else
                class="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 font-mono text-xl font-bold text-sky-300"
              >
                {{ form.symbol ? form.symbol.slice(0, 2).toUpperCase() : 'L' }}
              </div>
              <div class="space-y-1">
                <h4
                  class="max-w-[150px] truncate text-xl leading-tight font-bold tracking-tight text-white"
                >
                  {{ form.name || (isZh ? '代币全称' : 'Token Name') }}
                </h4>
                <div class="font-mono text-xs font-bold text-sky-300">
                  {{ form.symbol ? form.symbol.toUpperCase() : 'SYMBOL' }}
                </div>
              </div>
            </div>

            <p class="min-h-[48px] text-left text-xs leading-relaxed text-slate-400">
              {{
                form.description ||
                (isZh
                  ? '代币一句话摘要，将根据您的左侧输入实时同步在这里呈现...'
                  : 'Elevator pitch summary matches live descriptions...')
              }}
            </p>

            <div
              class="grid grid-cols-2 gap-4 border-t border-white/5 pt-4 text-left font-mono text-[12px] leading-tight"
            >
              <div>
                <div class="text-slate-500">{{ isZh ? '筹资回购目标' : 'Raise Scale target' }}</div>
                <div class="text-xs font-bold text-white">
                  ${{ tierNodeFund.toLocaleString() }}
                </div>
              </div>
              <div>
                <div class="text-slate-500">{{ isZh ? '流通曲线硬顶' : 'Maximum Supply' }}</div>
                <div class="text-xs font-bold text-white">
                  {{ form.maxSupply.toLocaleString() }}
                </div>
              </div>
              <div>
                <div class="text-slate-500">{{ isZh ? '节点首发许可' : 'Node offering' }}</div>
                <div class="text-xs font-bold text-white">
                  {{ tierNodeCount }} {{ isZh ? '个密钥' : 'license keys' }}
                </div>
              </div>
              <div>
                <div class="font-mono text-slate-500">
                  {{ isZh ? '买入手续费' : 'Buy fee' }}
                </div>
                <div class="text-xs font-bold text-amber-300">{{ form.buyFeeRatePct }}%</div>
              </div>
            </div>
          </div>
        </div>

        <div class="space-y-3 rounded-2xl border border-white/5 bg-white/[0.01] p-5 text-left">
          <h5 class="flex items-center gap-1.5 font-sans text-xs font-semibold text-slate-300">
            <Info class="h-4 w-4 text-sky-400" />
            <span>{{ isZh ? '代币经济学兑现机制' : 'How Token parameters settle' }}</span>
          </h5>
          <p class="font-sans text-[12px] leading-relaxed text-slate-400">
            {{ t('launchpad.create.preview.info') }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { message, Modal } from 'ant-design-vue';
import {
  AlertOctagon,
  Check,
  Cpu,
  Info,
  Loader2,
  Lock,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, h, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { uploadLogo } from '@/api';
import { useLaunchpadLocalize } from '@/composables/useLaunchpadLocalize';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { CreateProjectTxParams } from '@/types/api';
import { captureReferralFromLocation } from '@/utils/referral';

const { t } = useI18n();
const router = useRouter();
const { isZh } = useLaunchpadLocalize();
const store = useLaunchpadStore();
const { walletConnected, walletConnecting } = storeToRefs(store);

async function handleConnectWallet() {
  try {
    captureReferralFromLocation();
    await store.connectWallet();
  } catch {
    // 错误已由 request 拦截器或钱包抛出
  }
}

const defaultTheme = {
  textColor: 'text-sky-300',
  accentColor: '#9be7ff',
  borderColor: 'border-sky-500/20',
  bgGradient: 'from-sky-950/30',
  radialBg: 'radial-gradient(circle at 50% 50%, rgba(155,231,255,0.15) 0%, transparent 70%)',
};

function parseStableAmount(value?: string, fallback = 0) {
  if (!value) return fallback;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  if (num >= 1e12) return num / 1e18;
  return num;
}

function parseTierNumber(value?: string, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function formatTierLabel(tier: { scaleTier?: string; tierName?: string; version?: number }) {
  const name =
    tier.tierName ||
    (tier.scaleTier?.startsWith('0x') && (tier.scaleTier?.length || 0) > 10
      ? `${tier.scaleTier.slice(0, 6)}…${tier.scaleTier.slice(-4)}`
      : tier.scaleTier) ||
    'standard';
  return tier.version != null ? `${name} (v${tier.version})` : name;
}

function pctToPpm(pct: number) {
  return Math.round(Math.max(0, pct) * 10_000);
}

function isValidPpmStep(ppm: number, min: number, max: number) {
  return Number.isInteger(ppm) && ppm >= min && ppm <= max && ppm % 100 === 0;
}

function validateSplitBps(floor: number, node: number, issuer: number, platform: number) {
  const total = floor + node + issuer + platform;
  if (total !== 10000) return 'sum';
  if (floor < 5000) return 'floor';
  if (issuer + platform > 2500) return 'issuer_platform';
  return null;
}

const enabledTiers = computed(() => {
  const tiers = store.publicConfig?.scaleTiers || [];
  const enabled = tiers.filter((tier) => tier.enabled);
  return enabled.length ? enabled : tiers;
});

const selectedScaleTier = ref('');
const selectedTier = computed(
  () =>
    enabledTiers.value.find((tier) => tier.scaleTier === selectedScaleTier.value) ||
    enabledTiers.value[0],
);

const tierSelectOptions = computed(() =>
  enabledTiers.value.map((tier) => ({
    value: tier.scaleTier,
    label: formatTierLabel(tier),
  })),
);

watch(
  enabledTiers,
  (tiers) => {
    if (!tiers.length) {
      selectedScaleTier.value = '';
      return;
    }
    if (!tiers.some((tier) => tier.scaleTier === selectedScaleTier.value)) {
      selectedScaleTier.value = tiers[0].scaleTier;
    }
  },
  { immediate: true },
);

const tierDefaultNodeCount = computed(() => parseTierNumber(selectedTier.value?.defaultNodeCount));
const tierMinNodeCount = computed(() =>
  parseTierNumber(selectedTier.value?.minNodeCount, tierDefaultNodeCount.value),
);
const tierMaxNodeCount = computed(() =>
  parseTierNumber(selectedTier.value?.maxNodeCount, tierDefaultNodeCount.value),
);
const tierNodeCount = computed(() =>
  form.nodeCount > 0 ? form.nodeCount : tierDefaultNodeCount.value,
);
const tierDefaultNodePrice = computed(() => parseStableAmount(selectedTier.value?.defaultNodePrice));
const tierMinNodePrice = computed(() =>
  parseStableAmount(selectedTier.value?.minNodePrice, tierDefaultNodePrice.value),
);
const tierMaxNodePrice = computed(() =>
  parseStableAmount(selectedTier.value?.maxNodePrice, tierDefaultNodePrice.value),
);
const tierNodePrice = computed(() =>
  form.nodePrice > 0 ? form.nodePrice : tierDefaultNodePrice.value,
);
const tierNodeFund = computed(() => tierNodeCount.value * tierNodePrice.value);
const tierNodeSaleDurationHours = computed(() => {
  const seconds = Number(selectedTier.value?.nodeSaleDuration || 604800);
  return Math.max(1, Math.round(seconds / 3600));
});
const tokenSymbolPattern = /^[A-Z][A-Z0-9]{0,9}$/;

const form = reactive({
  name: '',
  symbol: '',
  description: '',
  details: '',
  nodeCount: 0,
  nodePrice: 0,
  maxSupply: 5000000,
  buyFeeRatePct: 2,
  sellFeeRatePct: 2,
  profitTaxRatePct: 10,
  minSingleBuy: 1,
  maxSingleBuy: 100000,
  altTokenEnabled: false,
  altTokenAddress: '',
  altTokenPerNode: 0,
  feeFloorBps: 7000,
  feeNodeBps: 1500,
  feeIssuerBps: 750,
  feePlatformBps: 750,
  taxFloorBps: 7000,
  taxNodeBps: 1500,
  taxIssuerBps: 750,
  taxPlatformBps: 750,
});

watch(
  [tierDefaultNodeCount, tierDefaultNodePrice, selectedScaleTier],
  ([defaultNodeCount, defaultNodePrice]) => {
    if (defaultNodeCount > 0) {
      form.nodeCount = defaultNodeCount;
    }
    if (defaultNodePrice > 0) {
      form.nodePrice = defaultNodePrice;
    }
  },
  { immediate: true },
);

const loading = ref(false);
const loadStatus = ref('');
const brandImage = ref<string | null>(null);
const logoUrl = ref<string | null>(null);
const logoUploading = ref(false);
const logoInputRef = ref<HTMLInputElement | null>(null);
const dragActive = ref(false);

const normalizedTokenSymbol = computed(() => form.symbol.toUpperCase());
const symbolValidationHelp = computed(() => {
  if (!form.symbol) return '';
  if (tokenSymbolPattern.test(normalizedTokenSymbol.value)) return '';
  return isZh.value
    ? '代币短代号需为 1-10 位，首字符为大写字母，后续仅允许大写字母或数字。'
    : 'Symbol must be 1-10 chars, start with an uppercase letter, and contain only uppercase letters or digits.';
});
const symbolValidationStatus = computed(() => (symbolValidationHelp.value ? 'error' : undefined));

const feeSplitTotal = computed(
  () => form.feeFloorBps + form.feeNodeBps + form.feeIssuerBps + form.feePlatformBps,
);
const taxSplitTotal = computed(
  () => form.taxFloorBps + form.taxNodeBps + form.taxIssuerBps + form.taxPlatformBps,
);
const feeSplitValid = computed(
  () => validateSplitBps(form.feeFloorBps, form.feeNodeBps, form.feeIssuerBps, form.feePlatformBps) == null,
);
const taxSplitValid = computed(
  () => validateSplitBps(form.taxFloorBps, form.taxNodeBps, form.taxIssuerBps, form.taxPlatformBps) == null,
);

const ALLOWED_LOGO_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

const floorPrice = computed(() =>
  form.maxSupply > 0 ? tierNodeFund.value / (form.maxSupply * 1.5) : 0,
);

function buildProjectDescription() {
  const pitch = form.description.trim();
  const details = form.details.trim();
  if (pitch && details) return `${pitch}\n\n${details}`;
  return details || pitch;
}

function validateLogoFile(file: File) {
  if (file.size > 2 * 1024 * 1024) {
    message.warning(isZh.value ? '图标图片不得大于 2MB。' : 'Image size should be less than 2MB.');
    return false;
  }
  if (!ALLOWED_LOGO_TYPES.has(file.type)) {
    message.warning(
      isZh.value
        ? '仅支持 JPG、PNG、GIF、WebP 格式。'
        : 'Only JPG, PNG, GIF, or WebP images are supported.',
    );
    return false;
  }
  return true;
}

function clearBrandImage() {
  brandImage.value = null;
  logoUrl.value = null;
  if (logoInputRef.value) {
    logoInputRef.value.value = '';
  }
}

async function processLogoFile(file: File) {
  if (!validateLogoFile(file)) return;

  if (!walletConnected.value) {
    message.warning(
      isZh.value
        ? '上传品牌图像需先连接钱包并完成登录。'
        : 'Please connect your wallet before uploading a brand image.',
    );
    return;
  }

  logoUploading.value = true;
  try {
    const localPreview = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          resolve(event.target.result as string);
        } else {
          reject(new Error('Failed to read image file'));
        }
      };
      reader.onerror = () => reject(reader.error ?? new Error('Failed to read image file'));
      reader.readAsDataURL(file);
    });

    brandImage.value = localPreview;

    const result = await uploadLogo(file);
    const url = `${import.meta.env.ENV_API_URL}${result.url}`;
    logoUrl.value = url;
    brandImage.value = url;
    message.success(isZh.value ? '品牌图像上传成功' : 'Brand image uploaded successfully');
  } catch (error: any) {
    clearBrandImage();
    message.error(
      error?.message || (isZh.value ? '品牌图像上传失败' : 'Failed to upload brand image'),
    );
  } finally {
    logoUploading.value = false;
  }
}

function handleLogoUpload(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) void processLogoFile(file);
}

function handleDrop(e: DragEvent) {
  dragActive.value = false;
  const file = e.dataTransfer?.files?.[0];
  if (file) void processLogoFile(file);
}

function triggerLaunchSimulation() {
  if (store.protocolMismatch) {
    message.error(
      store.protocolMismatchReason ||
        (isZh.value
          ? '协议版本与当前前端不兼容，请刷新后重试。'
          : 'Protocol version mismatch. Please refresh and try again.'),
    );
    return;
  }

  if (!form.name || !form.symbol || !form.description) {
    message.warning(
      isZh.value
        ? '请完整填写代币全称、代号缩写和一句话摘要。'
        : 'Please fill out Token Name, Symbol, and Elevator Pitch.',
    );
    return;
  }

  if (!tokenSymbolPattern.test(normalizedTokenSymbol.value)) {
    message.warning(
      isZh.value
        ? '代币短代号需为 1-10 位，首字符为大写字母，后续仅允许大写字母或数字。'
        : 'Token symbol must be 1-10 chars, start with an uppercase letter, and contain only uppercase letters or digits.',
    );
    return;
  }

  if (!walletConnected.value) {
    message.warning(
      isZh.value
        ? '请点击右上角或下方连接钱包，以签名授权发布流程。'
        : 'Please connect your wallet to sign and authorize the deployment process.',
    );
    return;
  }

  if (!selectedTier.value?.scaleTier || !tierNodeCount.value || !tierNodePrice.value) {
    message.error(
      isZh.value
        ? '协议档位或节点默认参数未就绪，请刷新页面后重试。'
        : 'Scale tier defaults are not ready. Please refresh and try again.',
    );
    return;
  }

  if (
    form.nodeCount > 0 &&
    (form.nodeCount < tierMinNodeCount.value || form.nodeCount > tierMaxNodeCount.value)
  ) {
    message.warning(
      isZh.value
        ? `节点数量需在 ${tierMinNodeCount.value}–${tierMaxNodeCount.value} 范围内。`
        : `Node count must be ${tierMinNodeCount.value}-${tierMaxNodeCount.value}.`,
    );
    return;
  }

  if (
    form.nodePrice > 0 &&
    (form.nodePrice < tierMinNodePrice.value || form.nodePrice > tierMaxNodePrice.value)
  ) {
    message.warning(
      isZh.value
        ? `节点价格需在 ${tierMinNodePrice.value}–${tierMaxNodePrice.value} 范围内。`
        : `Node price must be ${tierMinNodePrice.value}-${tierMaxNodePrice.value}.`,
    );
    return;
  }

  if (form.minSingleBuy < 1 || form.maxSingleBuy < form.minSingleBuy) {
    message.warning(
      isZh.value
        ? '单笔买入最小须 ≥ 1 稳定币，且最大不得小于最小。'
        : 'Min single buy must be ≥ 1 stable, and max must be ≥ min.',
    );
    return;
  }

  const buyPpm = pctToPpm(form.buyFeeRatePct);
  const sellPpm = pctToPpm(form.sellFeeRatePct);
  const taxPpm = pctToPpm(form.profitTaxRatePct);
  if (!isValidPpmStep(buyPpm, 100, 50000) || !isValidPpmStep(sellPpm, 100, 50000)) {
    message.warning(
      isZh.value
        ? '买卖手续费须为 0.01%–5.00%，且步长 0.01%。'
        : 'Buy/sell fee must be 0.01%–5.00% in 0.01% steps.',
    );
    return;
  }
  if (taxPpm < 0 || taxPpm > 300000 || taxPpm % 100 !== 0) {
    message.warning(
      isZh.value
        ? '盈利税须为 0%–30.00%，且步长 0.01%。'
        : 'Profit tax must be 0%–30.00% in 0.01% steps.',
    );
    return;
  }

  const feeSplitError = validateSplitBps(
    form.feeFloorBps,
    form.feeNodeBps,
    form.feeIssuerBps,
    form.feePlatformBps,
  );
  const taxSplitError = validateSplitBps(
    form.taxFloorBps,
    form.taxNodeBps,
    form.taxIssuerBps,
    form.taxPlatformBps,
  );
  if (feeSplitError || taxSplitError) {
    message.warning(
      isZh.value
        ? '手续费/盈利税四路分配须合计 10000 bps，地板 ≥ 5000，Issuer+平台 ≤ 2500。'
        : 'Fee/tax splits must total 10000 bps, floor ≥ 5000, issuer+platform ≤ 2500.',
    );
    return;
  }

  // 手续费非地板三项归一化后的 LP creator+platform ≥ 1000 bps
  const nonFloor = form.feeNodeBps + form.feeIssuerBps + form.feePlatformBps;
  if (nonFloor > 0) {
    const lpCreatorPlusPlatform = Math.floor(
      ((form.feeIssuerBps + form.feePlatformBps) * 10000) / nonFloor,
    );
    if (lpCreatorPlusPlatform < 1000) {
      message.warning(
        isZh.value
          ? '手续费非地板分配派生的 LP creator+platform 须至少 1000 bps。'
          : 'Fee-derived LP creator+platform share must be at least 1000 bps.',
      );
      return;
    }
  }

  if (form.altTokenEnabled) {
    const alt = form.altTokenAddress.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(alt) || /^0x0{40}$/i.test(alt)) {
      message.warning(
        isZh.value ? '请填写有效的附带锁仓资产合约地址。' : 'Enter a valid attached asset address.',
      );
      return;
    }
    if (form.altTokenPerNode <= 0) {
      message.warning(
        isZh.value ? '每节点附带资产数量必须大于 0。' : 'Attached asset per node must be > 0.',
      );
      return;
    }
  }

  void submitCreateProject();
}

async function submitCreateProject() {
  loading.value = true;
  loadStatus.value = isZh.value ? '正在校验创世参数...' : 'Validating launch parameters...';

  try {
    const tier = selectedTier.value;
    if (!tier?.scaleTier || !tierNodeCount.value || !tierNodePrice.value) {
      message.error(
        isZh.value ? '公共配置未加载，无法获取 scaleTier。' : 'Public config is missing scaleTier.',
      );
      return;
    }

    const zeroAddress = '0x0000000000000000000000000000000000000000';
    const payload = {
      tokenName: form.name,
      tokenSymbol: normalizedTokenSymbol.value,
      scaleTier: tier.scaleTier,
      nodeCount: form.nodeCount > 0 ? form.nodeCount : 0,
      nodePrice: form.nodePrice > 0 ? String(form.nodePrice) : '0',
      buyFeeRatePpm: pctToPpm(form.buyFeeRatePct),
      sellFeeRatePpm: pctToPpm(form.sellFeeRatePct),
      profitTaxRatePpm: pctToPpm(form.profitTaxRatePct),
      minSingleBuy: String(form.minSingleBuy),
      maxSingleBuy: String(form.maxSingleBuy),
      altTokenAddress: form.altTokenEnabled ? form.altTokenAddress.trim() : zeroAddress,
      altTokenPerNode: form.altTokenEnabled ? String(form.altTokenPerNode) : '0',
      feeFloorBps: form.feeFloorBps,
      feeNodeBps: form.feeNodeBps,
      feeIssuerBps: form.feeIssuerBps,
      feePlatformBps: form.feePlatformBps,
      taxFloorBps: form.taxFloorBps,
      taxNodeBps: form.taxNodeBps,
      taxIssuerBps: form.taxIssuerBps,
      taxPlatformBps: form.taxPlatformBps,
      ...(logoUrl.value ? { logoUrl: logoUrl.value } : {}),
      description: buildProjectDescription(),
    };

    const preview = await store.previewProjectCreate(payload);
    if (!preview.valid || !preview.symbolAvailable) {
      message.error(
        isZh.value ? '参数校验未通过，请检查代币符号与配置。' : 'Preview validation failed.',
      );
      return;
    }

    loadStatus.value = isZh.value
      ? '等待确认建项费与档位版本...'
      : 'Confirm creation fee and tier version...';

    const result = await store.createProject(payload, {
      confirm: (txParams) => confirmCreateGuards(txParams),
    });

    loadStatus.value = isZh.value ? '项目创建成功，索引已同步。' : 'Project created and indexed.';

    message.success(isZh.value ? '代币发布成功！' : 'Token deployed successfully!');
    if (result.projectAddress) {
      router.push(`/project/${result.projectAddress}`);
    } else {
      router.push('/projects');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (error: any) {
    console.error('Create project error', error);
    const msg = String(error?.message || '');
    if (msg.includes('用户取消')) {
      message.info(isZh.value ? '已取消发布' : 'Deployment cancelled');
    } else {
      message.error(error?.message || (isZh.value ? '发布失败' : 'Deployment failed'));
    }
  } finally {
    loading.value = false;
  }
}

function confirmCreateGuards(txParams: CreateProjectTxParams): Promise<boolean> {
  const fee = txParams.maxCreationFee || store.publicConfig?.creationFee || '-';
  const tierVersion =
    txParams.expectedTierVersion ??
    (txParams.scaleTierSnapshot as { version?: number } | undefined)?.version ??
    '-';
  const deadlineText = txParams.deadline
    ? new Date(Number(txParams.deadline) * 1000).toLocaleString()
    : '-';
  const stable = store.stableTokenSymbol || 'USDTTest';
  const cfg = txParams.normalizedConfig;
  const ppmToPct = (ppm?: number) =>
    ppm == null ? '-' : (ppm / 10_000).toFixed(2);
  const alt = cfg?.altToken;
  const altLine = alt?.enabled
    ? `${alt.symbol || 'ALT'} @ ${alt.address} × ${alt.amountPerNode} / node (decimals=${alt.decimals})`
    : isZh.value
      ? '未启用'
      : 'Disabled';

  const rows = cfg
    ? [
        `${isZh.value ? '代币' : 'Token'}: ${cfg.tokenName} (${cfg.tokenSymbol})`,
        `${isZh.value ? '节点' : 'Nodes'}: ${cfg.nodeCount} × ${cfg.nodePrice} ${stable}`,
        `${isZh.value ? '买入/卖出费' : 'Buy/Sell fee'}: ${ppmToPct(cfg.buyFeeRatePpm)}% / ${ppmToPct(cfg.sellFeeRatePpm)}%`,
        `${isZh.value ? '盈利税' : 'Profit tax'}: ${ppmToPct(cfg.profitTaxRatePpm)}%`,
        `${isZh.value ? '单笔买入' : 'Single buy'}: ${cfg.minSingleBuy} – ${cfg.maxSingleBuy} ${stable}`,
        `${isZh.value ? '手续费分配' : 'Fee split'}: F${cfg.feeFloorBps}/N${cfg.feeNodeBps}/I${cfg.feeIssuerBps}/P${cfg.feePlatformBps}`,
        `${isZh.value ? '盈利税分配' : 'Tax split'}: F${cfg.taxFloorBps}/N${cfg.taxNodeBps}/I${cfg.taxIssuerBps}/P${cfg.taxPlatformBps}`,
        `${isZh.value ? '附带资产' : 'Alt token'}: ${altLine}`,
      ]
    : [];

  return new Promise((resolve) => {
    Modal.confirm({
      title: isZh.value ? '最终确认建项参数（normalizedConfig）' : 'Confirm normalized create config',
      width: 560,
      content: h('div', { class: '!mt-4 max-h-[50vh] space-y-2 overflow-y-auto text-sm' }, [
        ...rows.map((text) => h('p', { class: 'm-0' }, text)),
        h(
          'p',
          { class: 'm-0 border-t border-slate-200 pt-2' },
          isZh.value
            ? `最高建项费 maxCreationFee：${fee} ${stable}`
            : `maxCreationFee: ${fee} ${stable}`,
        ),
        h(
          'p',
          { class: 'm-0' },
          isZh.value
            ? `档位版本 expectedTierVersion：${tierVersion}`
            : `expectedTierVersion: ${tierVersion}`,
        ),
        h(
          'p',
          { class: 'm-0' },
          isZh.value ? `交易截止 deadline：${deadlineText}` : `deadline: ${deadlineText}`,
        ),
        !cfg
          ? h(
              'p',
              { class: 'm-0 text-amber-600' },
              isZh.value
                ? '后端未返回 normalizedConfig，请核对接口版本后再提交。'
                : 'normalizedConfig missing from API; verify backend version before submitting.',
            )
          : null,
      ]),
      okText: isZh.value ? '确认并签名' : 'Confirm & sign',
      cancelText: isZh.value ? '取消' : 'Cancel',
      onOk: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });
}
</script>

<style scoped>
:deep(.launchpad-input.ant-input),
:deep(.launchpad-input.ant-input-number),
:deep(.launchpad-input.ant-input-number input),
:deep(.launchpad-input textarea) {
  background: #030712 !important;
  border-color: rgba(255, 255, 255, 0.1) !important;
  color: #e2e8f0 !important;
  border-radius: 0.75rem !important;
}

:deep(.ant-form-item-label > label) {
  color: #94a3b8 !important;
  font-size: 0.75rem;
  font-family: ui-monospace, monospace;
  text-transform: uppercase;
}
</style>
