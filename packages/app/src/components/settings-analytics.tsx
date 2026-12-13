import { For, Show, createMemo, createResource, createSignal, type Component } from "solid-js"
import { Icon } from "@sutradhar/ui/icon"
import { SutradharThreeScene } from "@/components/three/sutradhar-three-scene"
import { useLanguage } from "@/context/language"
import { usePlatform, type GlobalTokenAnalytics } from "@/context/platform"

const EMPTY_ANALYTICS: GlobalTokenAnalytics = {
  scannedDatabases: 0,
  totals: {
    sessions: 0,
    turns: 0,
    input: 0,
    output: 0,
    reasoning: 0,
    cacheRead: 0,
    cacheWrite: 0,
    grandTotal: 0,
    cost: 0,
    cacheHitPct: 0,
  },
  byModel: [],
  daily: [],
  topSessions: [],
}

export const SettingsAnalytics: Component = () => {
  const platform = usePlatform()
  const language = useLanguage()
  const [copied, setCopied] = createSignal(false)

  const [data, { refetch }] = createResource<GlobalTokenAnalytics>(async () => {
    if (!platform.tokenAnalytics) return EMPTY_ANALYTICS
    return platform.tokenAnalytics.global()
  })

  const stats = createMemo(() => data() ?? EMPTY_ANALYTICS)
  const fmt = (n: number) => n.toLocaleString(language.intl())
  const fmtCompact = (n: number) => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
    return String(n)
  }
  const fmtUsd = (n: number) =>
    new Intl.NumberFormat(language.intl(), {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: n > 0 && n < 0.01 ? 4 : 2,
      maximumFractionDigits: 4,
    }).format(n)

  const maxDaily = createMemo(() => Math.max(1, ...stats().daily.map((d) => d.total)))
  const maxModel = createMemo(() => Math.max(1, ...stats().byModel.map((m) => m.total)))
  const ioSplit = createMemo(() => {
    const t = stats().totals
    const sum = t.input + t.output
    const inPct = sum > 0 ? Math.round((t.input / sum) * 100) : 50
    return { inPct, outPct: 100 - inPct }
  })

  const copyReport = async () => {
    const s = stats()
    const report = [
      `Sutradhar Workspace Token & Cost Analytics`,
      `Sessions: ${fmt(s.totals.sessions)} | Assistant Turns: ${fmt(s.totals.turns)}`,
      `Grand Total Tokens: ${fmt(s.totals.grandTotal)}`,
      `Input: ${fmt(s.totals.input)} | Output: ${fmt(s.totals.output)} | Reasoning: ${fmt(s.totals.reasoning)}`,
      `Cache Read / Write: ${fmt(s.totals.cacheRead)} / ${fmt(s.totals.cacheWrite)} (${s.totals.cacheHitPct}% hit rate)`,
      `Estimated Cost: ${fmtUsd(s.totals.cost)}`,
      `Top Models:`,
      ...s.byModel.slice(0, 5).map((m) => `  - ${m.model} (${m.provider}): ${fmt(m.total)} tokens (${fmtUsd(m.cost)})`),
    ].join("\n")
    try {
      await navigator.clipboard.writeText(report)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // ignore
    }
  }

  return (
    <div class="settings-cu-page flex h-full flex-col overflow-y-auto px-4 pb-12 no-scrollbar sm:px-9">
      <div class="mx-auto flex w-full max-w-[940px] flex-col gap-5 pt-6">
        {/* 3D Hand-Drawn Clockwork Loom Header */}
        <header class="relative overflow-hidden rounded-[22px] border border-[#1e4a7a]/14 bg-white/92 p-5 shadow-[0_2px_6px_rgba(15,42,74,0.04),0_14px_34px_-14px_rgba(15,42,74,0.12)] sm:p-6">
          <SutradharThreeScene variant="analytics-loom" cycleSeconds={10} opacity={0.86} />
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(90deg, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.8) 55%, rgba(255,255,255,0.16) 100%)",
            }}
          />
          <div class="relative z-10 flex flex-wrap items-end justify-between gap-4">
            <div class="min-w-0 flex-1">
              <div class="settings-cu-eyebrow">
                <Icon name="sliders" class="size-3" />
                <span>Workspace Intelligence</span>
              </div>
              <h2 class="mt-2 text-[24px] font-semibold tracking-[-0.03em]" style={{ color: "var(--settings-ink)" }}>
                Global Token &amp; Cost Analytics
              </h2>
              <p class="mt-1 max-w-[560px] text-[13px] leading-relaxed" style={{ color: "var(--settings-ink-soft)" }}>
                Aggregated token consumption, prompt-cache efficiency, model mix, and 14-day velocity across all local
                Sutradhar sessions.
              </p>
            </div>
            <div class="flex items-center gap-2">
              <button type="button" onClick={() => void copyReport()} class="settings-cu-btn-neutral">
                <Icon name={copied() ? "check" : "copy"} class="size-3.5" />
                <span>{copied() ? "Copied" : "Copy Report"}</span>
              </button>
              <button type="button" onClick={() => void refetch()} class="settings-cu-btn-neutral">
                <Icon name="reset" class="size-3.5" />
                <span>Refresh</span>
              </button>
            </div>
          </div>
        </header>

        {/* Primary KPI Grid */}
        <section class="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
          <div class="settings-cu-subcard !p-4">
            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--settings-ink-faint)" }}>
              Grand Total Tokens
            </div>
            <div class="mt-1.5 text-[24px] font-semibold tabular-nums tracking-[-0.03em] text-[#0f294a]">
              {fmtCompact(stats().totals.grandTotal)}
            </div>
            <div class="mt-0.5 text-[11px]" style={{ color: "var(--settings-ink-soft)" }}>
              {fmt(stats().totals.sessions)} chats · {fmt(stats().totals.turns)} turns
            </div>
          </div>

          <div class="settings-cu-subcard !p-4">
            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--settings-ink-faint)" }}>
              Input / Output
            </div>
            <div class="mt-1.5 text-[18px] font-semibold tabular-nums tracking-[-0.02em] text-[#1d4ed8]">
              {fmtCompact(stats().totals.input)}{" "}
              <span class="text-[13px] font-normal text-slate-400">/</span>{" "}
              <span class="text-[#0284c7]">{fmtCompact(stats().totals.output)}</span>
            </div>
            <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                class="h-full rounded-full"
                style={{
                  width: `${ioSplit().inPct}%`,
                  background: "linear-gradient(90deg, #1d4ed8, #0ea5e9)",
                }}
              />
            </div>
          </div>

          <div class="settings-cu-subcard !p-4">
            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--settings-ink-faint)" }}>
              Cache Efficiency
            </div>
            <div class="mt-1.5 text-[24px] font-semibold tabular-nums tracking-[-0.03em] text-emerald-700">
              {stats().totals.cacheHitPct}%
            </div>
            <div class="mt-0.5 text-[11px]" style={{ color: "var(--settings-ink-soft)" }}>
              {fmtCompact(stats().totals.cacheRead)} read · {fmtCompact(stats().totals.cacheWrite)} write
            </div>
          </div>

          <div class="settings-cu-subcard !p-4">
            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--settings-ink-faint)" }}>
              Estimated Spend
            </div>
            <div class="mt-1.5 text-[24px] font-semibold tabular-nums tracking-[-0.03em] text-[#b45309]">
              {fmtUsd(stats().totals.cost)}
            </div>
            <div class="mt-0.5 text-[11px]" style={{ color: "var(--settings-ink-soft)" }}>
              {fmtCompact(stats().totals.reasoning)} reasoning tokens
            </div>
          </div>
        </section>

        {/* 14-Day Activity Chart */}
        <section class="settings-cu-protocol-card p-5 sm:p-6">
          <div class="mb-4 flex items-center justify-between gap-2">
            <h3 class="text-[11.5px] font-bold uppercase tracking-[0.12em]" style={{ color: "var(--settings-ink-soft)" }}>
              14-Day Token Velocity
            </h3>
            <span class="text-[11px]" style={{ color: "var(--settings-ink-faint)" }}>
              {stats().scannedDatabases} local database{stats().scannedDatabases === 1 ? "" : "s"} scanned
            </span>
          </div>
          <div class="grid h-40 grid-cols-14 items-end gap-2 pt-3">
            <For each={stats().daily}>
              {(day) => {
                const heightPct = Math.max(4, Math.round((day.total / maxDaily()) * 100))
                return (
                  <div
                    class="group flex h-full flex-col items-center justify-end gap-1.5"
                    title={`${day.label}: ${fmt(day.total)} tokens (${day.turns} turns, ${fmtUsd(day.cost)})`}
                  >
                    <div class="relative flex w-full flex-1 items-end justify-center">
                      <div
                        class="w-full max-w-[26px] rounded-t-lg transition-all duration-200 group-hover:brightness-110"
                        style={{
                          height: `${day.total > 0 ? heightPct : 4}%`,
                          background:
                            day.total > 0
                              ? "linear-gradient(180deg, #2563eb 0%, #38bdf8 100%)"
                              : "rgba(148, 163, 184, 0.22)",
                        }}
                      />
                    </div>
                    <span class="text-[9.5px] font-medium text-slate-400 truncate max-w-full">
                      {day.label.split(" ")[1] ?? day.label}
                    </span>
                  </div>
                )
              }}
            </For>
          </div>
        </section>

        {/* Model Breakdown */}
        <section class="settings-cu-protocol-card p-5 sm:p-6">
          <div class="mb-3.5 flex items-center justify-between gap-2">
            <h3 class="text-[11.5px] font-bold uppercase tracking-[0.12em]" style={{ color: "var(--settings-ink-soft)" }}>
              Usage by Model ({stats().byModel.length})
            </h3>
          </div>
          <Show
            when={stats().byModel.length > 0}
            fallback={
              <div class="rounded-xl bg-slate-50 p-5 text-center text-[12.5px] text-slate-500">
                No model token telemetry recorded yet. Start a conversation to see live breakdown here.
              </div>
            }
          >
            <div class="flex flex-col gap-3">
              <For each={stats().byModel}>
                {(row) => {
                  const pct = Math.max(4, Math.round((row.total / maxModel()) * 100))
                  return (
                    <div class="flex flex-col gap-1.5">
                      <div class="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                        <div class="flex items-center gap-2 min-w-0">
                          <span class="font-semibold text-[#0f294a] truncate">{row.model}</span>
                          <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                            {row.provider}
                          </span>
                          <span class="text-[11px] text-slate-400">{row.turns} turns</span>
                        </div>
                        <div class="flex items-center gap-3 font-mono text-[11.5px] tabular-nums">
                          <span class="text-[#1d4ed8] font-semibold">{fmtCompact(row.total)}</span>
                          <span class="text-slate-500">{fmtUsd(row.cost)}</span>
                        </div>
                      </div>
                      <div class="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          class="h-full rounded-full"
                          style={{
                            width: `${pct}%`,
                            background: "linear-gradient(90deg, #1d4ed8 0%, #0ea5e9 70%, #d97706 100%)",
                          }}
                        />
                      </div>
                    </div>
                  )
                }}
              </For>
            </div>
          </Show>
        </section>

        {/* Top Sessions Table */}
        <section class="settings-cu-protocol-card p-5 sm:p-6">
          <div class="mb-3 flex items-center justify-between gap-2">
            <h3 class="text-[11.5px] font-bold uppercase tracking-[0.12em]" style={{ color: "var(--settings-ink-soft)" }}>
              Top Sessions by Token Volume
            </h3>
          </div>
          <Show
            when={stats().topSessions.length > 0}
            fallback={
              <div class="rounded-xl bg-slate-50 p-5 text-center text-[12.5px] text-slate-500">
                No completed sessions with token counts found yet.
              </div>
            }
          >
            <div class="max-h-64 overflow-y-auto rounded-xl border border-slate-200/75 bg-white">
              <table class="w-full text-left text-[12px]">
                <thead class="sticky top-0 bg-slate-50/95 text-[10.5px] uppercase tracking-[0.08em] text-slate-500">
                  <tr>
                    <th class="px-3.5 py-2.5 font-semibold">Session</th>
                    <th class="px-3 py-2.5 text-right font-semibold">Turns</th>
                    <th class="px-3 py-2.5 text-right font-semibold">In / Out</th>
                    <th class="px-3 py-2.5 text-right font-semibold">Total</th>
                    <th class="px-3.5 py-2.5 text-right font-semibold">Cost</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  <For each={stats().topSessions}>
                    {(s) => (
                      <tr class="hover:bg-sky-50/45 transition-colors">
                        <td class="max-w-[260px] truncate px-3.5 py-2.5 font-medium text-[#0f294a]" title={s.title}>
                          {s.title}
                        </td>
                        <td class="px-3 py-2.5 text-right font-mono text-slate-500 tabular-nums">{s.turns}</td>
                        <td class="px-3 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                          {fmtCompact(s.input)} / {fmtCompact(s.output)}
                        </td>
                        <td class="px-3 py-2.5 text-right font-mono font-semibold text-[#1d4ed8] tabular-nums">
                          {fmtCompact(s.total)}
                        </td>
                        <td class="px-3.5 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                          {fmtUsd(s.cost)}
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
          </Show>
        </section>
      </div>
    </div>
  )
}
