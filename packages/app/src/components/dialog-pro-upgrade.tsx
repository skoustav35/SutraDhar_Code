import { createEffect, createMemo, createSignal, Show, type Component } from "solid-js"
import { DialogV2 } from "@sutradhar/ui/v2/dialog-v2"
import { useDialog } from "@sutradhar/ui/context/dialog"
import { useSutradharEntitlement } from "@/context/entitlement"
import { usePlatform } from "@/context/platform"
import { openAdExternal } from "@/services/adviverse/client"

export interface ProUpgradeDialogOptions {
  modelName: string
  reason?: string
  freeModelName?: string
  onSwitchToFree?: () => void
}

export function openProUpgradeDialog(dialog: ReturnType<typeof useDialog>, opts: ProUpgradeDialogOptions) {
  dialog.show(() => (
    <DialogProUpgrade
      modelName={opts.modelName}
      reason={opts.reason}
      freeModelName={opts.freeModelName}
      onSwitchToFree={opts.onSwitchToFree}
    />
  ))
}

export const DialogProUpgrade: Component<ProUpgradeDialogOptions> = (props) => {
  const dialog = useDialog()
  const entitlement = useSutradharEntitlement()
  const platform = usePlatform()
  const [refreshing, setRefreshing] = createSignal(false)

  createEffect(() => {
    if (entitlement.canUsePro()) {
      dialog.close()
    }
  })

  const pricing = createMemo(() => entitlement.state().pricing)
  const upgradeUrl = createMemo(() => entitlement.state().upgradeUrl)
  const errorText = createMemo(
    () =>
      props.reason?.trim() ||
      `${props.modelName} is a Pro model. Upgrade to Sutradhar Pro to use this model.`,
  )

  const handleUpgrade = () => {
    openAdExternal(upgradeUrl(), platform.openExternalDirect ?? platform.openExternal)
  }

  const handleRefresh = async () => {
    if (refreshing()) return
    setRefreshing(true)
    try {
      await entitlement.refresh({ force: true })
    } finally {
      setRefreshing(false)
    }
  }

  const handleSwitchFree = () => {
    props.onSwitchToFree?.()
    dialog.close()
  }

  return (
    <DialogV2
      fit
      containerClass="!h-auto !w-[min(calc(100vw_-_32px),480px)] !rounded-[26px] !border !border-amber-300/80 !bg-transparent !p-0 !shadow-[0_24px_70px_-12px_rgba(180,83,9,0.22),0_8px_24px_-6px_rgba(245,158,11,0.16)] overflow-hidden"
      class="!p-0 [font-family:var(--v2-font-family-sans)]"
    >
      <div
        class="relative overflow-hidden p-6 sm:p-7 text-[#0f172a]"
        style={{
          background:
            "radial-gradient(circle at 8% 0%, rgba(251, 191, 36, 0.24), transparent 18rem), radial-gradient(circle at 92% 100%, rgba(217, 119, 6, 0.14), transparent 18rem), linear-gradient(160deg, #fffdf7 0%, #fffbeb 52%, #fef3c7 100%)",
        }}
      >
        <div class="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent" />

        <div class="space-y-4">
          <div class="flex items-center justify-between gap-2">
            <span class="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-100/90 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-amber-800 shadow-sm">
              <span>✦</span> Sutradhar Pro Required
            </span>
            <button
              type="button"
              onClick={() => dialog.close()}
              class="grid size-6 place-items-center rounded-full border border-amber-200 bg-white/85 text-[#475569] transition hover:bg-white hover:text-[#0f172a]"
              aria-label="Close"
            >
              ✕
            </button>
          </div>

          <div>
            <h2 class="text-[20px] font-semibold tracking-[-0.02em] text-[#0f172a]">
              Upgrade to Pro to use {props.modelName}
            </h2>
            <p class="mt-1 text-[12.5px] leading-relaxed text-[#475569]">
              You are currently on the <strong>Free Tier</strong>. Pro models and the ad-free experience require an active Sutradhar Pro subscription.
            </p>
          </div>

          <div
            role="alert"
            class="rounded-2xl border border-rose-200 bg-rose-50/90 px-4 py-3 text-[12.5px] font-medium leading-snug text-rose-800 shadow-sm"
          >
            {errorText()}
          </div>

          <div class="grid grid-cols-2 gap-2.5 text-left">
            <div class="rounded-2xl border border-amber-200/90 bg-white/85 p-3 shadow-sm">
              <div class="text-[11px] font-bold uppercase tracking-[0.08em] text-amber-700">Pro Plan</div>
              <div class="mt-1 text-[15px] font-bold text-[#0f172a]">
                ${pricing().monthlyUsd}/mo <span class="text-[11px] font-medium text-[#64748b]">· ₹{pricing().monthlyInr}/mo</span>
              </div>
              <div class="mt-0.5 text-[10.5px] text-[#64748b]">Unlock all Pro models &amp; Pro Harness</div>
            </div>
            <div class="rounded-2xl border border-amber-200/90 bg-white/85 p-3 shadow-sm">
              <div class="text-[11px] font-bold uppercase tracking-[0.08em] text-emerald-700">100% Ad-Free</div>
              <div class="mt-1 text-[15px] font-bold text-[#0f172a]">Zero Ads</div>
              <div class="mt-0.5 text-[10.5px] text-[#64748b]">Sidebar, thinking &amp; chat ads removed</div>
            </div>
          </div>

          <div class="flex flex-col gap-2 pt-1">
            <button
              type="button"
              onClick={handleUpgrade}
              class="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 px-4 py-3 text-[13.5px] font-semibold text-white shadow-[0_6px_20px_-4px_rgba(217,119,6,0.45)] transition hover:brightness-105 active:scale-[0.99]"
            >
              <span>Upgrade to Sutradhar Pro</span>
              <span>↗</span>
            </button>

            <Show when={props.onSwitchToFree}>
              <button
                type="button"
                onClick={handleSwitchFree}
                class="flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300 bg-emerald-50/90 px-4 py-2.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
              >
                <span>
                  {props.freeModelName
                    ? `Switch to Free Model (${props.freeModelName})`
                    : "Switch to a Free Model"}
                </span>
              </button>
            </Show>

            <button
              type="button"
              disabled={refreshing()}
              onClick={() => void handleRefresh()}
              class="w-full rounded-xl py-1.5 text-[11.5px] font-semibold text-[#64748b] transition hover:text-[#0f172a] disabled:opacity-50"
            >
              {refreshing() ? "Checking subscription…" : "Already upgraded? Refresh Plan ↺"}
            </button>
          </div>
        </div>
      </div>
    </DialogV2>
  )
}
