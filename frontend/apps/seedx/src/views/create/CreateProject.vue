<template>
  <div class="animate-fade-in space-y-8 py-2 text-white">
    <header class="text-left">
      <div class="seedx-page-kicker">{{ t('launchpad.create.kicker') }}</div>
      <h1 class="seedx-page-title">
        {{ t('launchpad.create.stepProgress', { step: 1 }) }}
      </h1>
      <p class="seedx-page-description">
        {{ t('launchpad.create.desc') }}
      </p>
      <div class="seedx-page-rule" />
    </header>

    <div class="seedx-panel flex flex-wrap items-center justify-between gap-4 px-5 py-4">
      <div
        v-for="(step, index) in createSteps"
        :key="step"
        class="flex min-w-[150px] flex-1 items-center gap-3 font-mono text-[12px]"
        :class="index === 0 ? 'text-[#b8ff47]' : 'text-[#667066]'"
      >
        <span
          class="flex h-5 w-5 items-center justify-center rounded-full border"
          :class="index === 0 ? 'border-[#b8ff47] bg-[#b8ff47] text-[#070a08]' : 'border-[#2a3b2d]'"
        >
          0{{ index + 1 }}
        </span>
        <span>{{ step }}</span>
        <span v-if="index < 3" class="ml-auto h-px flex-1 bg-[#1b291e]" />
      </div>
    </div>

    <div class="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
      <div
        class="relative space-y-8 overflow-hidden rounded-[2px] border border-[#1b291e] bg-[#0b110d]/90 p-6 text-left sm:p-8 lg:col-span-8"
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
                {{ t('launchpad.create.section1') }}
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
                :placeholder="t('launchpad.create.form.detailsPlaceholder')"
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
                {{ t('launchpad.create.section2') }}
              </h3>
            </div>
            <p class="text-xs text-slate-400">
              {{ t('launchpad.create.section2Desc') }}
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
                  {{ t('launchpad.create.uploadingImage') }}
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
                  {{ t('launchpad.create.brandLoaded') }}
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
                    {{ t('launchpad.create.clickUpload') }}
                  </span>
                  {{ t('launchpad.create.dragDrop') }}
                </div>
                <p class="font-mono text-[12px] text-slate-500">{{ t('launchpad.create.imageFormats') }}</p>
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
                {{ t('launchpad.create.section3Nodes') }}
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
                    t('launchpad.create.tierHint', { hours: tierNodeSaleDurationHours })
                  }}
                </div>
              </div>
              <a-form-item class="mb-0" :label="t('launchpad.create.scaleTier')">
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
              {{ t('launchpad.create.tierNotLoaded') }}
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
                    t('launchpad.create.nodePriceRange', {
                      min: tierMinNodePrice,
                      max: tierMaxNodePrice,
                      default: tierDefaultNodePrice,
                      symbol: store.stableTokenSymbol,
                    })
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
                    t('launchpad.create.nodeCountRange', {
                      min: tierMinNodeCount,
                      max: tierMaxNodeCount,
                      default: tierDefaultNodeCount,
                    })
                  }}
                </div>
              </a-form-item>
              <div
                class="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 font-sans text-[11px] text-slate-400 md:col-span-2"
              >
                {{ t('launchpad.create.pledgeNote') }}
              </div>
            </div>

            <div
              class="flex gap-3 rounded-xl border border-amber-400/10 bg-amber-500/5 p-4 font-sans text-xs leading-relaxed text-slate-300"
            >
              <Cpu class="h-5 w-5 shrink-0 text-amber-400" />
              <div>
                <span class="font-semibold text-white">
                  {{ t('launchpad.create.nodeBacking') }}
                </span>
                {{ t('launchpad.create.nodeBackingDesc1') }}
                <span class="font-bold text-amber-300">
                  ${{ tierNodeFund.toLocaleString() }} USD
                </span>
                {{ t('launchpad.create.nodeBackingDesc2') }}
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
                {{ t('launchpad.create.advancedTitle') }}
              </h3>
            </div>
            <p class="font-sans text-xs text-slate-400">
              {{ t('launchpad.create.advancedDesc') }}
            </p>

            <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
              <a-form-item class="mb-0" :label="t('launchpad.create.buyFee')">
                <a-input-number
                  v-model:value="form.buyFeeRatePct"
                  :min="0.01"
                  :max="5"
                  :step="0.01"
                  :precision="2"
                  class="launchpad-input w-full"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.sellFee')">
                <a-input-number
                  v-model:value="form.sellFeeRatePct"
                  :min="0.01"
                  :max="5"
                  :step="0.01"
                  :precision="2"
                  class="launchpad-input w-full"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.profitTax')">
                <a-input-number
                  v-model:value="form.profitTaxRatePct"
                  :min="0"
                  :max="30"
                  :step="0.01"
                  :precision="2"
                  class="launchpad-input w-full"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.minBuy')">
                <a-input-number
                  v-model:value="form.minSingleBuy"
                  :min="1"
                  :step="1"
                  class="launchpad-input w-full"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.maxBuy')">
                <a-input-number
                  v-model:value="form.maxSingleBuy"
                  :min="1"
                  :step="1"
                  class="launchpad-input w-full"
                />
              </a-form-item>
            </div>
            <p class="font-mono text-[11px] text-slate-500">
              {{ t('launchpad.create.feeRangeHint') }}
            </p>

            <div class="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
              <div class="font-sans text-sm text-slate-200">
                {{ t('launchpad.create.feeSplitTitle') }}
              </div>
              <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
                <a-form-item class="mb-0" :label="t('launchpad.create.floorBps')">
                  <a-input-number
                    v-model:value="form.feeFloorBps"
                    :min="5000"
                    :max="10000"
                    :step="1"
                    class="launchpad-input w-full"
                  />
                </a-form-item>
                <a-form-item class="mb-0" :label="t('launchpad.create.nodeBps')">
                  <a-input-number
                    v-model:value="form.feeNodeBps"
                    :min="0"
                    :max="5000"
                    :step="1"
                    class="launchpad-input w-full"
                  />
                </a-form-item>
                <a-form-item class="mb-0" :label="t('launchpad.create.issuerBps')">
                  <a-input-number
                    v-model:value="form.feeIssuerBps"
                    :min="0"
                    :max="2500"
                    :step="1"
                    class="launchpad-input w-full"
                  />
                </a-form-item>
                <a-form-item class="mb-0" :label="t('launchpad.create.platformBps')">
                  <a-input-number
                    v-model:value="form.feePlatformBps"
                    :min="0"
                    :max="2500"
                    :step="1"
                    class="launchpad-input w-full"
                  />
                </a-form-item>
              </div>
              <div
                class="font-mono text-[11px]"
                :class="feeSplitValid ? 'text-emerald-400' : 'text-rose-400'"
              >
                {{ t('launchpad.create.feeTotal') }}: {{ feeSplitTotal }} / 10000
              </div>
            </div>

            <div class="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
              <div class="font-sans text-sm text-slate-200">
                {{ t('launchpad.create.taxSplitTitle') }}
              </div>
              <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
                <a-form-item class="mb-0" :label="t('launchpad.create.floorBps')">
                  <a-input-number
                    v-model:value="form.taxFloorBps"
                    :min="5000"
                    :max="10000"
                    :step="1"
                    class="launchpad-input w-full"
                  />
                </a-form-item>
                <a-form-item class="mb-0" :label="t('launchpad.create.nodeBps')">
                  <a-input-number
                    v-model:value="form.taxNodeBps"
                    :min="0"
                    :max="5000"
                    :step="1"
                    class="launchpad-input w-full"
                  />
                </a-form-item>
                <a-form-item class="mb-0" :label="t('launchpad.create.issuerBps')">
                  <a-input-number
                    v-model:value="form.taxIssuerBps"
                    :min="0"
                    :max="2500"
                    :step="1"
                    class="launchpad-input w-full"
                  />
                </a-form-item>
                <a-form-item class="mb-0" :label="t('launchpad.create.platformBps')">
                  <a-input-number
                    v-model:value="form.taxPlatformBps"
                    :min="0"
                    :max="2500"
                    :step="1"
                    class="launchpad-input w-full"
                  />
                </a-form-item>
              </div>
              <div
                class="font-mono text-[11px]"
                :class="taxSplitValid ? 'text-emerald-400' : 'text-rose-400'"
              >
                {{ t('launchpad.create.taxTotal') }}: {{ taxSplitTotal }} / 10000
              </div>
              <p class="font-mono text-[11px] text-slate-500">
                {{ t('launchpad.create.splitRulesHint') }}
              </p>
            </div>

            <div
              class="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3"
            >
              <div class="font-sans text-sm text-slate-300">
                {{ t('launchpad.create.altTokenTitle') }}
              </div>
              <a-switch v-model:checked="form.altTokenEnabled" />
            </div>
            <div v-if="form.altTokenEnabled" class="grid grid-cols-1 gap-4 md:grid-cols-2">
              <a-form-item
                class="mb-0 md:col-span-2"
                :label="t('launchpad.create.altAddress')"
              >
                <a-input
                  v-model:value="form.altTokenAddress"
                  placeholder="0x..."
                  class="launchpad-input font-mono"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.altPerNode')">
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
                {{ t('launchpad.create.derivedRaise') }}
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
                  {{ t('launchpad.create.derivedRaiseDesc') }}
                </div>
              </div>

              <div class="space-y-2">
                <div class="flex items-center justify-between font-mono text-xs">
                  <span class="text-slate-450">
                    {{ t('launchpad.create.displaySupply') }}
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
                  <span>20,000,000 {{ t('launchpad.create.supplyLimit') }}</span>
                </div>
              </div>
            </div>

            <div
              class="flex gap-3 rounded-xl border border-sky-400/10 bg-sky-500/5 p-4 font-sans text-xs leading-relaxed text-slate-300"
            >
              <Info class="h-5 w-5 shrink-0 text-sky-400" />
              <div>
                <span class="font-semibold text-white">
                  {{ t('launchpad.create.floorConcept') }}
                </span>
                {{ t('launchpad.create.floorConceptDesc1') }}
                <span class="font-bold text-emerald-400">${{ floorPrice.toFixed(3) }}</span>
                {{ t('launchpad.create.floorConceptDesc2') }}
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
                  {{ t('launchpad.create.walletDisconnected') }}
                </span>
                {{ t('launchpad.create.form.dis._self') }}
              </div>
            </div>
            <button
              type="button"
              :disabled="walletConnecting"
              class="cursor-pointer rounded-[1px] border border-[#b8ff47] bg-[#b8ff47] px-4 py-2 font-mono text-xs font-bold whitespace-nowrap text-[#070a08] transition-all hover:bg-[#d3ff8f] disabled:cursor-not-allowed disabled:opacity-50"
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
                {{ t('launchpad.create.walletLinked') }}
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
                  : t('launchpad.create.deployBtn')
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
                {{ t('launchpad.create.nodeOffering') }}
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
                  {{ form.name || t('launchpad.create.tokenNamePlaceholder') }}
                </h4>
                <div class="font-mono text-xs font-bold text-sky-300">
                  {{ form.symbol ? form.symbol.toUpperCase() : 'SYMBOL' }}
                </div>
              </div>
            </div>

            <p class="min-h-[48px] text-left text-xs leading-relaxed text-slate-400">
              {{
                form.description || t('launchpad.create.pitchPlaceholder')
              }}
            </p>

            <div
              class="grid grid-cols-2 gap-4 border-t border-white/5 pt-4 text-left font-mono text-[12px] leading-tight"
            >
              <div>
                <div class="text-slate-500">{{ t('launchpad.create.raiseTarget') }}</div>
                <div class="text-xs font-bold text-white">${{ tierNodeFund.toLocaleString() }}</div>
              </div>
              <div>
                <div class="text-slate-500">{{ t('launchpad.create.maxSupply') }}</div>
                <div class="text-xs font-bold text-white">
                  {{ form.maxSupply.toLocaleString() }}
                </div>
              </div>
              <div>
                <div class="text-slate-500">{{ t('launchpad.create.nodeOfferingPreview') }}</div>
                <div class="text-xs font-bold text-white">
                  {{ tierNodeCount }} {{ t('launchpad.create.licenseKeys') }}
                </div>
              </div>
              <div>
                <div class="font-mono text-slate-500">
                  {{ t('launchpad.create.buyFeeLabel') }}
                </div>
                <div class="text-xs font-bold text-amber-300">{{ form.buyFeeRatePct }}%</div>
              </div>
            </div>
          </div>
        </div>

        <div class="space-y-3 rounded-2xl border border-white/5 bg-white/[0.01] p-5 text-left">
          <h5 class="flex items-center gap-1.5 font-sans text-xs font-semibold text-slate-300">
            <Info class="h-4 w-4 text-sky-400" />
            <span>{{ t('launchpad.create.economicsInfo') }}</span>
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
import { useLaunchpadStore } from '@/stores/launchpad';
import type { CreateProjectTxParams } from '@/types/api';
import { captureReferralFromLocation } from '@/utils/referral';

const { t } = useI18n();
const router = useRouter();
const store = useLaunchpadStore();
const { walletConnected, walletConnecting } = storeToRefs(store);

const createSteps = computed(() => [
  t('launchpad.create.steps.identity'),
  t('launchpad.create.steps.nodes'),
  t('launchpad.create.steps.market'),
  t('launchpad.create.steps.review'),
]);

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
const tierDefaultNodePrice = computed(() =>
  parseStableAmount(selectedTier.value?.defaultNodePrice),
);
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
  return t('launchpad.create.symbolValidation');
});
const symbolValidationStatus = computed(() => (symbolValidationHelp.value ? 'error' : undefined));

const feeSplitTotal = computed(
  () => form.feeFloorBps + form.feeNodeBps + form.feeIssuerBps + form.feePlatformBps,
);
const taxSplitTotal = computed(
  () => form.taxFloorBps + form.taxNodeBps + form.taxIssuerBps + form.taxPlatformBps,
);
const feeSplitValid = computed(
  () =>
    validateSplitBps(form.feeFloorBps, form.feeNodeBps, form.feeIssuerBps, form.feePlatformBps) ==
    null,
);
const taxSplitValid = computed(
  () =>
    validateSplitBps(form.taxFloorBps, form.taxNodeBps, form.taxIssuerBps, form.taxPlatformBps) ==
    null,
);

const ALLOWED_LOGO_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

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
    message.warning(t('launchpad.create.imageTooLarge'));
    return false;
  }
  if (!ALLOWED_LOGO_TYPES.has(file.type)) {
    message.warning(t('launchpad.create.messages.imageFormat'));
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
    message.warning(t('launchpad.create.messages.uploadNeedWallet'));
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
    message.success(t('launchpad.create.messages.uploadSuccess'));
  } catch (error: any) {
    clearBrandImage();
    message.error(error?.message || t('launchpad.create.messages.uploadFailed'));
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
      store.protocolMismatchReason || t('launchpad.create.messages.protocolMismatch'),
    );
    return;
  }

  if (!form.name || !form.symbol || !form.description) {
    message.warning(t('launchpad.create.fillRequired'));
    return;
  }

  if (!tokenSymbolPattern.test(normalizedTokenSymbol.value)) {
    message.warning(t('launchpad.create.messages.symbolInvalid'));
    return;
  }

  if (!walletConnected.value) {
    message.warning(t('launchpad.create.connectWallet'));
    return;
  }

  if (!selectedTier.value?.scaleTier || !tierNodeCount.value || !tierNodePrice.value) {
    message.error(t('launchpad.create.messages.tierNotReady'));
    return;
  }

  if (
    form.nodeCount > 0 &&
    (form.nodeCount < tierMinNodeCount.value || form.nodeCount > tierMaxNodeCount.value)
  ) {
    message.warning(
      t('launchpad.create.messages.nodeCountOutOfRange', {
        min: tierMinNodeCount.value,
        max: tierMaxNodeCount.value,
      }),
    );
    return;
  }

  if (
    form.nodePrice > 0 &&
    (form.nodePrice < tierMinNodePrice.value || form.nodePrice > tierMaxNodePrice.value)
  ) {
    message.warning(
      t('launchpad.create.messages.nodePriceOutOfRange', {
        min: tierMinNodePrice.value,
        max: tierMaxNodePrice.value,
      }),
    );
    return;
  }

  if (form.minSingleBuy < 1 || form.maxSingleBuy < form.minSingleBuy) {
    message.warning(t('launchpad.create.messages.buyRangeInvalid'));
    return;
  }

  const buyPpm = pctToPpm(form.buyFeeRatePct);
  const sellPpm = pctToPpm(form.sellFeeRatePct);
  const taxPpm = pctToPpm(form.profitTaxRatePct);
  if (!isValidPpmStep(buyPpm, 100, 50000) || !isValidPpmStep(sellPpm, 100, 50000)) {
    message.warning(t('launchpad.create.messages.feeRangeInvalid'));
    return;
  }
  if (taxPpm < 0 || taxPpm > 300000 || taxPpm % 100 !== 0) {
    message.warning(t('launchpad.create.messages.taxRangeInvalid'));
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
    message.warning(t('launchpad.create.messages.splitInvalid'));
    return;
  }

  // 手续费非地板三项归一化后的 LP creator+platform ≥ 1000 bps
  const nonFloor = form.feeNodeBps + form.feeIssuerBps + form.feePlatformBps;
  if (nonFloor > 0) {
    const lpCreatorPlusPlatform = Math.floor(
      ((form.feeIssuerBps + form.feePlatformBps) * 10000) / nonFloor,
    );
    if (lpCreatorPlusPlatform < 1000) {
      message.warning(t('launchpad.create.messages.lpSplitInvalid'));
      return;
    }
  }

  if (form.altTokenEnabled) {
    const alt = form.altTokenAddress.trim();
    if (!/^0x[a-fA-F0-9]{40}$/.test(alt) || /^0x0{40}$/i.test(alt)) {
      message.warning(t('launchpad.create.messages.altAddressInvalid'));
      return;
    }
    if (form.altTokenPerNode <= 0) {
      message.warning(t('launchpad.create.messages.altAmountInvalid'));
      return;
    }
  }

  void submitCreateProject();
}

async function submitCreateProject() {
  loading.value = true;
  loadStatus.value = t('launchpad.create.messages.validating');

  try {
    const tier = selectedTier.value;
    if (!tier?.scaleTier || !tierNodeCount.value || !tierNodePrice.value) {
      message.error(t('launchpad.create.messages.configMissing'));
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
      message.error(t('launchpad.create.messages.previewFailed'));
      return;
    }

    loadStatus.value = t('launchpad.create.messages.confirmingFee');

    const result = await store.createProject(payload, {
      confirm: (txParams) => confirmCreateGuards(txParams),
    });

    loadStatus.value = t('launchpad.create.messages.created');

    message.success(t('launchpad.create.messages.deploySuccess'));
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
      message.info(t('launchpad.create.messages.cancelled'));
    } else {
      message.error(error?.message || t('launchpad.create.messages.deployFailed'));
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
  const ppmToPct = (ppm?: number) => (ppm == null ? '-' : (ppm / 10_000).toFixed(2));
  const alt = cfg?.altToken;
  const altLine = alt?.enabled
    ? `${alt.symbol || 'ALT'} @ ${alt.address} × ${alt.amountPerNode} / node (decimals=${alt.decimals})`
    : t('launchpad.create.confirm.altDisabled');

  const rows = cfg
    ? [
        `${t('launchpad.create.confirm.token')}: ${cfg.tokenName} (${cfg.tokenSymbol})`,
        `${t('launchpad.create.confirm.nodes')}: ${cfg.nodeCount} × ${cfg.nodePrice} ${stable}`,
        `${t('launchpad.create.confirm.buySellFee')}: ${ppmToPct(cfg.buyFeeRatePpm)}% / ${ppmToPct(cfg.sellFeeRatePpm)}%`,
        `${t('launchpad.create.confirm.profitTax')}: ${ppmToPct(cfg.profitTaxRatePpm)}%`,
        `${t('launchpad.create.confirm.singleBuy')}: ${cfg.minSingleBuy} – ${cfg.maxSingleBuy} ${stable}`,
        `${t('launchpad.create.confirm.feeSplit')}: F${cfg.feeFloorBps}/N${cfg.feeNodeBps}/I${cfg.feeIssuerBps}/P${cfg.feePlatformBps}`,
        `${t('launchpad.create.confirm.taxSplit')}: F${cfg.taxFloorBps}/N${cfg.taxNodeBps}/I${cfg.taxIssuerBps}/P${cfg.taxPlatformBps}`,
        `${t('launchpad.create.confirm.altToken')}: ${altLine}`,
      ]
    : [];

  return new Promise((resolve) => {
    Modal.confirm({
      title: t('launchpad.create.confirm.title'),
      width: 560,
      content: h('div', { class: '!mt-4 max-h-[50vh] space-y-2 overflow-y-auto text-sm' }, [
        ...rows.map((text) => h('p', { class: 'm-0' }, text)),
        h(
          'p',
          { class: 'm-0 border-t border-slate-200 pt-2' },
          t('launchpad.create.confirm.maxCreationFee', { fee, stable }),
        ),
        h(
          'p',
          { class: 'm-0' },
          t('launchpad.create.confirm.tierVersion', { version: tierVersion }),
        ),
        h(
          'p',
          { class: 'm-0' },
          t('launchpad.create.confirm.deadline', { deadline: deadlineText }),
        ),
        !cfg
          ? h(
              'p',
              { class: 'm-0 text-amber-600' },
              t('launchpad.create.confirm.configMissing'),
            )
          : null,
      ]),
      okText: t('launchpad.create.confirm.ok'),
      cancelText: t('launchpad.create.confirm.cancel'),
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
  background: #070A08 !important;
  border-color: rgba(255, 255, 255, 0.1) !important;
  color: #e2e8f0 !important;
  border-radius: 2px !important;
}

:deep(.ant-form-item-label > label) {
  color: #94a3b8 !important;
  font-size: 0.75rem;
  font-family: ui-monospace, monospace;
  text-transform: uppercase;
}
</style>
