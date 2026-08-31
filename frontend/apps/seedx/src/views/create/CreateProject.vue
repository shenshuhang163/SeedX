<template>
  <div class="animate-fade-in space-y-8 py-2 text-white">
    <header class="text-left">
      <div class="seedx-page-kicker">{{ t('launchpad.create.kicker') }}</div>
      <h1 class="seedx-page-title">
        {{ t('launchpad.nav.launch') }}
      </h1>
      <!-- <p class="seedx-page-description">
        {{ t('launchpad.create.desc') }}
      </p> -->
      <div class="seedx-page-rule" />
    </header>

    <div class="seedx-panel !hidden flex flex-wrap items-center justify-between gap-4 px-5 py-4">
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

    <div
      class="relative space-y-8 overflow-hidden rounded-[2px] border border-[#1b291e] bg-[#0b110d]/90 p-6 text-left sm:p-8"
    >
      <a-form layout="vertical" :model="form" class="space-y-8">
        <div class="space-y-4 border-b border-white/5 pb-6">
          <div class="flex items-center gap-2">
            <span
              class="flex h-6 w-6 items-center justify-center rounded-full bg-sky-400/20 font-mono text-xs font-bold text-sky-400"
            >
              1
            </span>
            <h3 class="!mb-0 text-lg font-medium text-white">
              {{ t('launchpad.create.section1') }}
            </h3>
          </div>

          <div class="grid grid-cols-1 gap-4 font-sans md:grid-cols-3">
            <a-form-item class="mb-0 md:col-span-2" :label="t('launchpad.create.form.name')">
              <a-input
                v-model:value="form.name"
                :placeholder="t('launchpad.create.form.namePlaceholder')"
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
                :placeholder="t('launchpad.create.form.symbolPlaceholder')"
                class="launchpad-input font-mono uppercase"
              />
            </a-form-item>
          </div>

          <a-form-item class="mb-0" :label="t('launchpad.create.form.pitch')">
            <a-input
              v-model:value="form.description"
              :maxlength="160"
              :placeholder="t('launchpad.create.form.pitchPlaceholder')"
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

          <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            <a-form-item class="mb-0" :label="t('launchpad.create.form.twitter')">
              <a-input
                v-model:value="form.twitter"
                :maxlength="500"
                :placeholder="t('launchpad.create.form.twitterPlaceholder')"
                class="launchpad-input"
              />
            </a-form-item>
            <a-form-item class="mb-0" :label="t('launchpad.create.form.telegram')">
              <a-input
                v-model:value="form.telegram"
                :maxlength="500"
                :placeholder="t('launchpad.create.form.telegramPlaceholder')"
                class="launchpad-input"
              />
            </a-form-item>
          </div>
        </div>

        <div class="space-y-4 border-b border-white/5 pb-6 font-sans">
          <div class="flex items-center gap-2">
            <span
              class="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/20 font-mono text-xs font-bold text-emerald-300"
            >
              2
            </span>
            <h3 class="!mb-0 text-lg font-medium text-white">
              {{ t('launchpad.create.section2') }}
            </h3>
          </div>
          <!-- <p class="text-xs text-slate-400">
              {{ t('launchpad.create.section2Desc') }}
            </p> -->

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
              <p class="font-mono text-[12px] text-slate-500">
                {{ t('launchpad.create.imageFormats') }}
              </p>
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
            <h3 class="!mb-0 text-lg font-medium text-white">
              {{ t('launchpad.create.section3Nodes') }}
            </h3>
          </div>

          <div
            v-if="enabledTiers.length"
            class="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-3 font-sans text-xs text-slate-400"
          >
            <a-form-item class="mb-0" :label="t('launchpad.create.scaleTier')">
              <a-select
                v-model:value="selectedScaleTier"
                class="w-full"
                :options="tierSelectOptions"
                disabled
              />
            </a-form-item>
            <div class="font-mono text-[12px] leading-relaxed text-slate-500">
              {{
                t('launchpad.create.tierFrozenParams', {
                  saleHours: tierNodeSaleDurationHours,
                  cliff: formatDurationSeconds(tierNodeVestingCliffSeconds),
                  total: formatDurationSeconds(tierNodeVestingTotalSeconds),
                })
              }}
            </div>
          </div>
          <div
            v-else
            class="rounded-xl border border-red-500/20 bg-red-500/10 p-3 font-sans text-xs text-red-300"
          >
            {{ t('launchpad.create.curveNotReady') }}
          </div>

          <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            <a-form-item
              class="mb-0"
              :label="t('launchpad.create.form.node.price', { symbol: store.stableTokenSymbol })"
            >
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
          </div>

          <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            <a-form-item class="mb-0" :label="t('launchpad.create.maxNodesPerAddress')">
              <a-input-number
                v-model:value="form.maxNodesPerAddress"
                :min="1"
                :max="Math.max(1, tierNodeCount)"
                :step="1"
                class="launchpad-input w-full"
              />
              <div class="mt-1 font-mono text-[12px] text-slate-500">
                {{
                  t('launchpad.create.maxNodesPerAddressRange', {
                    max: Math.max(1, tierNodeCount),
                  })
                }}
              </div>
            </a-form-item>
            <div
              class="rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2 font-sans text-[12px] text-slate-400"
            >
              <div class="font-medium text-slate-200">
                {{ t('launchpad.create.derivedRaise') }}
              </div>
              <div class="mt-2 font-mono text-amber-300">
                {{ nodeRaiseTargetLabel }} {{ store.stableTokenSymbol }}
              </div>
              <!-- <div class="mt-1 text-slate-500">
                {{ t('launchpad.create.nodeRaiseExactHint') }}
              </div> -->
              <div v-if="!nodeRaiseExact" class="mt-1 text-red-300">
                {{
                  t('launchpad.create.messages.nodeRaiseMismatch', {
                    product: tierNodeFund,
                    target: nodeRaiseTargetLabel,
                    symbol: store.stableTokenSymbol,
                  })
                }}
              </div>
            </div>
          </div>

          <div
            class="flex hidden gap-3 rounded-xl border border-amber-400/10 bg-amber-500/5 p-4 font-sans text-xs leading-relaxed text-slate-300"
          >
            <Cpu class="h-5 w-5 shrink-0 text-amber-400" />
            <div>
              <span class="font-semibold text-white">
                {{ t('launchpad.create.nodeBacking') }}
              </span>
              {{ t('launchpad.create.nodeBackingDesc1') }}
              <span class="font-bold text-amber-300">${{ tierNodeFund.toLocaleString() }} USD</span>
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
            <h3 class="!mb-0 text-lg font-medium text-white">
              {{ t('launchpad.create.advancedTitle') }}
            </h3>
          </div>
          <p class="font-mono text-[13px] text-slate-400">
            {{ t('launchpad.create.feeRangeHint') }}
          </p>

          <div class="grid grid-cols-1 gap-4 md:grid-cols-3">
            <a-form-item class="mb-0" :label="t('launchpad.create.buyFee')">
              <a-input-number
                :value="tierBuyFeePct"
                :precision="2"
                disabled
                class="launchpad-input w-full"
              />
            </a-form-item>
            <a-form-item class="mb-0" :label="t('launchpad.create.sellFee')">
              <a-input-number
                :value="tierSellFeePct"
                :precision="2"
                disabled
                class="launchpad-input w-full"
              />
            </a-form-item>
            <a-form-item class="mb-0" :label="t('launchpad.create.profitTax')">
              <a-input-number
                :value="tierProfitTaxPct"
                :precision="2"
                disabled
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
          </div>

          <div class="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <div class="font-sans text-sm text-slate-200">
              {{ t('launchpad.create.feeSplitTitle') }}
            </div>
            <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
              <a-form-item class="mb-0" :label="t('launchpad.create.floorPct')">
                <a-input-number
                  :value="tierFeeFloorPct"
                  :precision="2"
                  disabled
                  class="launchpad-input w-full"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.nodePct')">
                <a-input-number
                  v-model:value="form.feeNodePct"
                  :min="0"
                  :max="feeFlexiblePct"
                  :step="0.01"
                  :precision="2"
                  class="launchpad-input w-full"
                  @change="onFeeNodeChange"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.issuerPct')">
                <a-input-number
                  v-model:value="form.feeIssuerPct"
                  :min="0"
                  :max="feeFlexiblePct"
                  :step="0.01"
                  :precision="2"
                  class="launchpad-input w-full"
                  @change="onFeeIssuerChange"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.platformPct')">
                <a-input-number
                  :value="tierFeePlatformPct"
                  :precision="2"
                  disabled
                  class="launchpad-input w-full"
                />
              </a-form-item>
            </div>
            <div
              class="font-mono text-[12px]"
              :class="feeSplitExact ? 'text-emerald-400' : 'text-amber-400'"
            >
              {{ t('launchpad.create.feeTotal') }}: {{ feeSplitTotalPct.toFixed(2) }}% / 100.00%
            </div>
          </div>

          <div class="space-y-3 rounded-xl border border-white/10 bg-white/[0.02] p-4">
            <div class="font-sans text-sm text-slate-200">
              {{ t('launchpad.create.taxSplitTitle') }}
            </div>
            <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
              <a-form-item class="mb-0" :label="t('launchpad.create.floorPct')">
                <a-input-number
                  :value="tierTaxFloorPct"
                  :precision="2"
                  disabled
                  class="launchpad-input w-full"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.nodePct')">
                <a-input-number
                  v-model:value="form.taxNodePct"
                  :min="0"
                  :max="taxFlexiblePct"
                  :step="0.01"
                  :precision="2"
                  class="launchpad-input w-full"
                  @change="onTaxNodeChange"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.issuerPct')">
                <a-input-number
                  v-model:value="form.taxIssuerPct"
                  :min="0"
                  :max="taxFlexiblePct"
                  :step="0.01"
                  :precision="2"
                  class="launchpad-input w-full"
                  @change="onTaxIssuerChange"
                />
              </a-form-item>
              <a-form-item class="mb-0" :label="t('launchpad.create.platformPct')">
                <a-input-number
                  :value="tierTaxPlatformPct"
                  :precision="2"
                  disabled
                  class="launchpad-input w-full"
                />
              </a-form-item>
            </div>
            <div
              class="font-mono text-[12px]"
              :class="taxSplitExact ? 'text-emerald-400' : 'text-amber-400'"
            >
              {{ t('launchpad.create.taxTotal') }}: {{ taxSplitTotalPct.toFixed(2) }}% / 100.00%
            </div>
            <!-- <p class="font-mono text-[12px] text-slate-500">
              {{ t('launchpad.create.splitRulesHint') }}
            </p> -->
          </div>

          <!-- <div
            class="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3"
          >
            <div class="font-sans text-sm text-slate-300">
              {{ t('launchpad.create.altTokenTitle') }}
            </div>
            <a-switch v-model:checked="form.altTokenEnabled" />
          </div> -->
          <div v-if="form.altTokenEnabled" class="grid grid-cols-1 gap-4 md:grid-cols-2">
            <a-form-item class="mb-0 md:col-span-2" :label="t('launchpad.create.altAddress')">
              <a-input
                v-model:value="form.altTokenAddress"
                :placeholder="t('launchpad.create.form.altAddressPlaceholder')"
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

        <!-- <div class="space-y-4">
            <div class="flex items-center gap-2">
              <span
                class="bg-sky-450/20 flex h-6 w-6 items-center justify-center rounded-full font-mono text-xs font-bold text-sky-300"
              >
                5
              </span>
              <h3 class="text-lg font-medium text-white !mb-0">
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
                <div class="font-mono text-[12px] text-slate-500 pb-2">
                  {{ t('launchpad.create.derivedRaiseDesc') }}
                </div>
              </div>

              <div class="space-y-2 hidden">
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
          </div> -->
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
        <!-- <div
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
          </div> -->

        <button
          type="button"
          :disabled="loading || !canSubmitCreate"
          class="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl py-4 text-sm font-bold tracking-wide transition-all"
          :class="
            loading || !canSubmitCreate
              ? 'text-slate-450 cursor-not-allowed bg-slate-700 opacity-50'
              : 'shadow-sky-450/10 bg-gradient-to-r from-sky-300 via-emerald-300 to-amber-300 text-slate-900 shadow-lg hover:opacity-95 active:scale-98'
          "
          @click="triggerLaunchSimulation"
        >
          <span class="flex items-center justify-center gap-1.5">
            <Loader2 v-if="loading" class="h-4 w-4 shrink-0 animate-spin" />
            <Sparkles v-else class="h-4 w-4 shrink-0" />
            {{ loading ? loadStatus : t('launchpad.create.deployBtn') }}
          </span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { FIXED_NODE_RAISE_TARGET } from '@packages/web3';
import { message, Modal } from 'ant-design-vue';
import { AlertOctagon, Cpu, Loader2, Lock, Sparkles, Trash2, Upload } from 'lucide-vue-next';
import { storeToRefs } from 'pinia';
import { computed, h, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { uploadLogo } from '@/api';
import { useLaunchpadStore } from '@/stores/launchpad';
import type { CreateProjectTxParams, ProjectionSummary } from '@/types/api';
import { isProductionCurveReady } from '@/utils/curve';
import { getLogoFileRejectReason } from '@/utils/logoFile';
import { captureReferralFromLocation } from '@/utils/referral';

/** 将人类可读稳定币数量转为最小单位 BigInt，避免浮点比较 */
function toStableMinUnits(value: string | number, decimals: number): bigint {
  const raw = String(value).trim();
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    throw new Error(`invalid stable amount: ${value}`);
  }
  const [whole, frac = ''] = raw.split('.');
  const fracPadded = `${frac}${'0'.repeat(decimals)}`.slice(0, decimals);
  return BigInt(whole || '0') * 10n ** BigInt(decimals) + BigInt(fracPadded || '0');
}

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

const BPS_DENOMINATOR = 10_000;
const LP_CREATOR_PLATFORM_MIN_BPS = 1_000;

function bpsToPct(bps: number) {
  return Number((bps / 100).toFixed(2));
}

function pctToBps(pct: number) {
  return Math.round(Number(pct || 0) * 100);
}

function ppmToPct(ppm: number) {
  return Number((ppm / 10_000).toFixed(2));
}

function fallbackBps(value: number | undefined, fallback: number) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

const DEFAULT_BUY_FEE_PPM = 30_000;
const DEFAULT_SELL_FEE_PPM = 50_000;
const DEFAULT_PROFIT_TAX_PPM = 200_000;
const DEFAULT_FLOOR_BPS = 6_000;
const DEFAULT_NODE_BPS = 2_000;
const DEFAULT_ISSUER_BPS = 1_000;
const DEFAULT_PLATFORM_BPS = 1_000;

const enabledTiers = computed(() => {
  const tiers = store.publicConfig?.scaleTiers || [];
  const enabled = tiers.filter((tier) => tier.enabled && isProductionCurveReady(tier));
  return enabled;
});

const selectedScaleTier = ref('');
const selectedTier = computed(
  () =>
    enabledTiers.value.find((tier) => tier.scaleTier === selectedScaleTier.value) ||
    enabledTiers.value[0],
);

const tierBuyFeePct = computed(() =>
  ppmToPct(fallbackBps(selectedTier.value?.buyFeeRatePpm, DEFAULT_BUY_FEE_PPM)),
);
const tierSellFeePct = computed(() =>
  ppmToPct(fallbackBps(selectedTier.value?.sellFeeRatePpm, DEFAULT_SELL_FEE_PPM)),
);
const tierProfitTaxPct = computed(() =>
  ppmToPct(fallbackBps(selectedTier.value?.profitTaxRatePpm, DEFAULT_PROFIT_TAX_PPM)),
);
const tierFeeFloorPct = computed(() =>
  bpsToPct(fallbackBps(selectedTier.value?.feeFloorBps, DEFAULT_FLOOR_BPS)),
);
const tierFeeNodePct = computed(() =>
  bpsToPct(fallbackBps(selectedTier.value?.feeNodeBps, DEFAULT_NODE_BPS)),
);
const tierFeeIssuerPct = computed(() =>
  bpsToPct(fallbackBps(selectedTier.value?.feeIssuerBps, DEFAULT_ISSUER_BPS)),
);
const tierFeePlatformPct = computed(() =>
  bpsToPct(fallbackBps(selectedTier.value?.feePlatformBps, DEFAULT_PLATFORM_BPS)),
);
const tierTaxFloorPct = computed(() =>
  bpsToPct(fallbackBps(selectedTier.value?.taxFloorBps, DEFAULT_FLOOR_BPS)),
);
const tierTaxNodePct = computed(() =>
  bpsToPct(fallbackBps(selectedTier.value?.taxNodeBps, DEFAULT_NODE_BPS)),
);
const tierTaxIssuerPct = computed(() =>
  bpsToPct(fallbackBps(selectedTier.value?.taxIssuerBps, DEFAULT_ISSUER_BPS)),
);
const tierTaxPlatformPct = computed(() =>
  bpsToPct(fallbackBps(selectedTier.value?.taxPlatformBps, DEFAULT_PLATFORM_BPS)),
);

const feeFlexibleBps = computed(() =>
  Math.max(
    0,
    BPS_DENOMINATOR - pctToBps(tierFeeFloorPct.value) - pctToBps(tierFeePlatformPct.value),
  ),
);
const taxFlexibleBps = computed(() =>
  Math.max(
    0,
    BPS_DENOMINATOR - pctToBps(tierTaxFloorPct.value) - pctToBps(tierTaxPlatformPct.value),
  ),
);
const feeFlexiblePct = computed(() => bpsToPct(feeFlexibleBps.value));
const taxFlexiblePct = computed(() => bpsToPct(taxFlexibleBps.value));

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
const nodeRaiseTargetHuman = computed(() => {
  const raw = store.publicConfig?.nodeRaiseTarget;
  if (raw != null && String(raw).trim() !== '') {
    const asNumber = Number(raw);
    // 后端可能返回人类可读 30000，或最小单位（如 6 位小数的 30000000000）
    if (Number.isFinite(asNumber) && asNumber > 0) {
      const decimals = store.publicConfig?.stableTokenDecimals ?? 6;
      const threshold = 10 ** decimals;
      if (asNumber >= threshold * 1000) {
        return asNumber / threshold;
      }
      return asNumber;
    }
  }
  return FIXED_NODE_RAISE_TARGET;
});
const nodeRaiseTargetLabel = computed(() => String(nodeRaiseTargetHuman.value));
const nodeRaiseExact = computed(() => {
  try {
    const decimals = store.publicConfig?.stableTokenDecimals ?? 6;
    const product =
      BigInt(Math.trunc(tierNodeCount.value)) * toStableMinUnits(tierNodePrice.value, decimals);
    const target = toStableMinUnits(nodeRaiseTargetHuman.value, decimals);
    return product === target;
  } catch {
    return false;
  }
});
const tierNodeVestingCliffSeconds = computed(() =>
  Number(selectedTier.value?.nodeVestingCliffDuration || 0),
);
const tierNodeVestingTotalSeconds = computed(() =>
  Number(selectedTier.value?.nodeVestingTotalDuration || 0),
);

function formatDurationSeconds(seconds: number): string {
  if (!(seconds > 0) || !Number.isFinite(seconds)) return '-';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(seconds % 3600 === 0 ? 0 : 1)}h`;
  return `${(seconds / 86400).toFixed(seconds % 86400 === 0 ? 0 : 1)}d`;
}

const tokenSymbolPattern = /^[A-Z][A-Z0-9]{0,9}$/;

const form = reactive({
  name: '',
  symbol: '',
  description: '',
  details: '',
  twitter: '',
  telegram: '',
  nodeCount: 0,
  nodePrice: 0,
  maxNodesPerAddress: 0,
  maxSupply: 5000000,
  minSingleBuy: 1,
  feeNodePct: bpsToPct(DEFAULT_NODE_BPS),
  feeIssuerPct: bpsToPct(DEFAULT_ISSUER_BPS),
  taxNodePct: bpsToPct(DEFAULT_NODE_BPS),
  taxIssuerPct: bpsToPct(DEFAULT_ISSUER_BPS),
  altTokenEnabled: false,
  altTokenAddress: '',
  altTokenPerNode: 0,
});

const feeSplitTotalPct = computed(() =>
  Number(
    (
      tierFeeFloorPct.value +
      Number(form.feeNodePct || 0) +
      Number(form.feeIssuerPct || 0) +
      tierFeePlatformPct.value
    ).toFixed(2),
  ),
);
const taxSplitTotalPct = computed(() =>
  Number(
    (
      tierTaxFloorPct.value +
      Number(form.taxNodePct || 0) +
      Number(form.taxIssuerPct || 0) +
      tierTaxPlatformPct.value
    ).toFixed(2),
  ),
);
const feeSplitExact = computed(() => feeSplitTotalPct.value === 100);
const taxSplitExact = computed(() => taxSplitTotalPct.value === 100);

function clampBps(value: number, max: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, Math.round(value)));
}

function onFlexibleSplitChange(
  kind: 'fee' | 'tax',
  field: 'node' | 'issuer',
  raw: number | string | null,
) {
  const budget = kind === 'fee' ? feeFlexibleBps.value : taxFlexibleBps.value;
  const next = clampBps(pctToBps(Number(raw ?? 0)), budget);
  const remainder = budget - next;
  if (kind === 'fee') {
    if (field === 'node') {
      form.feeNodePct = bpsToPct(next);
      form.feeIssuerPct = bpsToPct(remainder);
    } else {
      form.feeIssuerPct = bpsToPct(next);
      form.feeNodePct = bpsToPct(remainder);
    }
    return;
  }
  if (field === 'node') {
    form.taxNodePct = bpsToPct(next);
    form.taxIssuerPct = bpsToPct(remainder);
  } else {
    form.taxIssuerPct = bpsToPct(next);
    form.taxNodePct = bpsToPct(remainder);
  }
}

function onFeeNodeChange(val: number | string | null) {
  onFlexibleSplitChange('fee', 'node', val);
}
function onFeeIssuerChange(val: number | string | null) {
  onFlexibleSplitChange('fee', 'issuer', val);
}
function onTaxNodeChange(val: number | string | null) {
  onFlexibleSplitChange('tax', 'node', val);
}
function onTaxIssuerChange(val: number | string | null) {
  onFlexibleSplitChange('tax', 'issuer', val);
}

function isValidCreateSplit(
  floorBps: number,
  nodeBps: number,
  issuerBps: number,
  platformBps: number,
  requireLp: boolean,
) {
  if (floorBps + nodeBps + issuerBps + platformBps !== BPS_DENOMINATOR) return false;
  if (!requireLp) return true;
  const nonFloor = nodeBps + issuerBps + platformBps;
  if (nonFloor <= 0) return false;
  const lpCreator = Math.floor((issuerBps * BPS_DENOMINATOR) / nonFloor);
  const lpNode = Math.floor((nodeBps * BPS_DENOMINATOR) / nonFloor);
  const lpPlatform = BPS_DENOMINATOR - lpNode - lpCreator;
  return lpCreator + lpPlatform >= LP_CREATOR_PLATFORM_MIN_BPS;
}

watch(
  selectedScaleTier,
  () => {
    onFlexibleSplitChange('fee', 'node', tierFeeNodePct.value);
    onFlexibleSplitChange('tax', 'node', tierTaxNodePct.value);
  },
  { immediate: true },
);

watch(
  [tierDefaultNodeCount, tierDefaultNodePrice, selectedScaleTier],
  ([defaultNodeCount, defaultNodePrice]) => {
    if (defaultNodeCount > 0) {
      form.nodeCount = defaultNodeCount;
    }
    if (defaultNodePrice > 0) {
      form.nodePrice = defaultNodePrice;
    }
    const cap = Math.max(1, defaultNodeCount || 1);
    form.maxNodesPerAddress = cap;
  },
  { immediate: true },
);

watch(
  () => form.nodeCount,
  (count) => {
    const cap = Math.max(1, count || 1);
    if (!(form.maxNodesPerAddress >= 1) || form.maxNodesPerAddress > cap) {
      form.maxNodesPerAddress = cap;
    }
  },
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

const canSubmitCreate = computed(
  () =>
    walletConnected.value &&
    enabledTiers.value.length > 0 &&
    isProductionCurveReady(selectedTier.value),
);

function buildProjectDescription() {
  const pitch = form.description.trim();
  const details = form.details.trim();
  if (pitch && details) return `${pitch}\n\n${details}`;
  return details || pitch;
}

/** 可选社区链接：空则不提交；非空须为 http/https 且 ≤500 字符（与后端校验一致） */
function normalizeOptionalHttpUrl(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed || undefined;
}

function isValidHttpUrl(value: string): boolean {
  if (value.length > 500) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function validateLogoFile(file: File) {
  const reason = getLogoFileRejectReason(file);
  if (reason === 'size') {
    message.warning(t('launchpad.create.imageTooLarge'));
    return false;
  }
  if (reason === 'format') {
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
    message.error(store.protocolMismatchReason || t('launchpad.create.messages.protocolMismatch'));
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

  const twitterUrl = normalizeOptionalHttpUrl(form.twitter);
  const telegramUrl = normalizeOptionalHttpUrl(form.telegram);
  if (twitterUrl && !isValidHttpUrl(twitterUrl)) {
    message.warning(t('launchpad.create.messages.twitterInvalid'));
    return;
  }
  if (telegramUrl && !isValidHttpUrl(telegramUrl)) {
    message.warning(t('launchpad.create.messages.telegramInvalid'));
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

  if (!nodeRaiseExact.value) {
    message.warning(
      t('launchpad.create.messages.nodeRaiseMismatch', {
        product: tierNodeFund.value,
        target: nodeRaiseTargetLabel.value,
        symbol: store.stableTokenSymbol,
      }),
    );
    return;
  }

  const nodeCap = Math.max(1, tierNodeCount.value);
  if (
    !Number.isInteger(form.maxNodesPerAddress) ||
    form.maxNodesPerAddress < 1 ||
    form.maxNodesPerAddress > nodeCap
  ) {
    message.warning(
      t('launchpad.create.messages.maxNodesPerAddressInvalid', {
        max: nodeCap,
      }),
    );
    return;
  }

  if (form.minSingleBuy < 1) {
    message.warning(t('launchpad.create.messages.buyRangeInvalid'));
    return;
  }

  const feeFloorBps = pctToBps(tierFeeFloorPct.value);
  const feeNodeBps = pctToBps(form.feeNodePct);
  const feeIssuerBps = pctToBps(form.feeIssuerPct);
  const feePlatformBps = pctToBps(tierFeePlatformPct.value);
  const taxFloorBps = pctToBps(tierTaxFloorPct.value);
  const taxNodeBps = pctToBps(form.taxNodePct);
  const taxIssuerBps = pctToBps(form.taxIssuerPct);
  const taxPlatformBps = pctToBps(tierTaxPlatformPct.value);

  if (
    !isValidCreateSplit(feeFloorBps, feeNodeBps, feeIssuerBps, feePlatformBps, false) ||
    !isValidCreateSplit(taxFloorBps, taxNodeBps, taxIssuerBps, taxPlatformBps, false)
  ) {
    message.warning(t('launchpad.create.messages.splitInvalid'));
    return;
  }
  if (!isValidCreateSplit(feeFloorBps, feeNodeBps, feeIssuerBps, feePlatformBps, true)) {
    message.warning(t('launchpad.create.messages.lpSplitInvalid'));
    return;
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
    if (!isProductionCurveReady(tier)) {
      message.error(t('launchpad.create.curveNotReady'));
      return;
    }

    const zeroAddress = '0x0000000000000000000000000000000000000000';
    const twitter = normalizeOptionalHttpUrl(form.twitter);
    const telegram = normalizeOptionalHttpUrl(form.telegram);
    const payload = {
      tokenName: form.name,
      tokenSymbol: normalizedTokenSymbol.value,
      scaleTier: tier.scaleTier,
      nodeCount: form.nodeCount > 0 ? form.nodeCount : 0,
      nodePrice: form.nodePrice > 0 ? String(form.nodePrice) : '0',
      maxNodesPerAddress: form.maxNodesPerAddress,
      minSingleBuy: String(form.minSingleBuy),
      feeNodeBps: pctToBps(form.feeNodePct),
      feeIssuerBps: pctToBps(form.feeIssuerPct),
      taxNodeBps: pctToBps(form.taxNodePct),
      taxIssuerBps: pctToBps(form.taxIssuerPct),
      altTokenAddress: form.altTokenEnabled ? form.altTokenAddress.trim() : zeroAddress,
      altTokenPerNode: form.altTokenEnabled ? String(form.altTokenPerNode) : '0',
      ...(logoUrl.value ? { logoUrl: logoUrl.value } : {}),
      ...(twitter ? { twitter } : {}),
      ...(telegram ? { telegram } : {}),
      description: buildProjectDescription(),
    };

    const preview = await store.previewProjectCreate(payload);
    if (!preview.valid || !preview.symbolAvailable) {
      message.error(t('launchpad.create.messages.previewFailed'));
      return;
    }

    loadStatus.value = t('launchpad.create.messages.confirmingFee');

    const result = await store.createProject(payload, {
      confirm: (txParams) => confirmCreateGuards(txParams, preview.projection),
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

function confirmCreateGuards(
  txParams: CreateProjectTxParams,
  projection?: ProjectionSummary,
): Promise<boolean> {
  const fee = txParams.maxCreationFee || store.publicConfig?.creationFee || '-';
  const tierVersion =
    txParams.expectedTierVersion ??
    (txParams.scaleTierSnapshot as { version?: number } | undefined)?.version ??
    '-';
  const deadlineText = txParams.deadline
    ? new Date(Number(txParams.deadline) * 1000).toLocaleString()
    : '-';
  const stable = store.stableTokenSymbol;
  const cfg = txParams.normalizedConfig;
  const ppmToPct = (ppm?: number) => (ppm == null ? '-' : (ppm / 10_000).toFixed(2));
  const alt = cfg?.altToken;
  const altLine = alt?.enabled
    ? `${alt.symbol || 'ALT'} @ ${alt.address} × ${alt.amountPerNode} / node (decimals=${alt.decimals})`
    : t('launchpad.create.confirm.altDisabled');

  const tierSnap = txParams.scaleTierSnapshot as
    | {
        nodeVestingCliffDuration?: number;
        nodeVestingTotalDuration?: number;
      }
    | undefined;
  const cliffSec =
    tierSnap?.nodeVestingCliffDuration != null
      ? Number(tierSnap.nodeVestingCliffDuration)
      : tierNodeVestingCliffSeconds.value;
  const totalSec =
    tierSnap?.nodeVestingTotalDuration != null
      ? Number(tierSnap.nodeVestingTotalDuration)
      : tierNodeVestingTotalSeconds.value;

  const rows = cfg
    ? [
        `${t('launchpad.create.confirm.token')}: ${cfg.tokenName} (${cfg.tokenSymbol})`,
        `${t('launchpad.create.confirm.nodes')}: ${cfg.nodeCount} × ${cfg.nodePrice} ${stable}`,
        `${t('launchpad.create.confirm.maxNodesPerAddress')}: ${cfg.maxNodesPerAddress}`,
        `${t('launchpad.create.confirm.buySellFee')}: ${ppmToPct(cfg.buyFeeRatePpm)}% / ${ppmToPct(cfg.sellFeeRatePpm)}%`,
        `${t('launchpad.create.confirm.profitTax')}: ${ppmToPct(cfg.profitTaxRatePpm)}%`,
        `${t('launchpad.create.confirm.singleBuy')}: ≥ ${cfg.minSingleBuy} ${stable}`,
        `${t('launchpad.create.confirm.nodeVesting')}: cliff ${formatDurationSeconds(cliffSec)} / total ${formatDurationSeconds(totalSec)}`,
        `${t('launchpad.create.confirm.feeSplit')}: F${bpsToPct(cfg.feeFloorBps)}%/N${bpsToPct(cfg.feeNodeBps)}%/I${bpsToPct(cfg.feeIssuerBps)}%/P${bpsToPct(cfg.feePlatformBps)}%`,
        `${t('launchpad.create.confirm.taxSplit')}: F${bpsToPct(cfg.taxFloorBps)}%/N${bpsToPct(cfg.taxNodeBps)}%/I${bpsToPct(cfg.taxIssuerBps)}%/P${bpsToPct(cfg.taxPlatformBps)}%`,
        `${t('launchpad.create.confirm.altToken')}: ${altLine}`,
        projection?.openingTotalSupply
          ? `${t('launchpad.create.confirm.openingSupply')}: ${projection.openingTotalSupply}`
          : '',
        // projection?.shoulderTotalSupply || projection?.twoXTotalSupply
        //   ? `${t('launchpad.create.confirm.shoulderAnchor')}: ${
        //       projection.shoulderTotalSupply || projection.twoXTotalSupply
        //     } / +${projection.shoulderAdditionalStable || projection.twoXAdditionalStable || '0'} ${stable}`
        //   : '',
        // projection?.referenceTotalSupply || projection?.tenXTotalSupply
        //   ? `${t('launchpad.create.confirm.referenceAnchor')}: ${
        //       projection.referenceTotalSupply || projection.tenXTotalSupply
        //     } / +${projection.referenceAdditionalStable || projection.tenXAdditionalStable || '0'} ${stable}`
        //   : '',
      ].filter(Boolean)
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
          ? h('p', { class: 'm-0 text-amber-600' }, t('launchpad.create.confirm.configMissing'))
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
  background: #070a08 !important;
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
