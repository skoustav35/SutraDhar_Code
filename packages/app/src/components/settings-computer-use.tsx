import { For, Show, createEffect, createMemo, createResource, createSignal, onCleanup, type Component } from "solid-js"
import { Icon } from "@sutradhar/ui/icon"
import { SutradharThreeScene } from "@/components/three/sutradhar-three-scene"
import { useLanguage } from "@/context/language"
import { usePlatform, type ComputerUseAuditEntry, type ComputerUseStatus } from "@/context/platform"
import { showToast } from "@/utils/toast"

type AuditFilter = "all" | "desktop" | "browser" | "visual"

export const SettingsComputerUse: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()
  const [busy, setBusy] = createSignal<"start" | "stop" | "refresh" | "pause" | "resume" | "capture" | "clear" | null>(
    null,
  )
  const [copied, setCopied] = createSignal(false)
  const [copiedAudit, setCopiedAudit] = createSignal(false)
  const [auditFilter, setAuditFilter] = createSignal<AuditFilter>("all")
  const [livePoll, setLivePoll] = createSignal(false)
  const [selectedFrameId, setSelectedFrameId] = createSignal<string | null>(null)

  const [status, { refetch }] = createResource<ComputerUseStatus>(
    () => platform.computerUse?.status() ?? Promise.resolve({ ready: false }),
  )

  createEffect(() => {
    if (!livePoll()) return
    const timer = window.setInterval(() => {
      void refetch()
    }, 2500)
    onCleanup(() => window.clearInterval(timer))
  })

  const run = async (action: "start" | "stop" | "refresh" | "pause" | "resume" | "capture" | "clear") => {
    if (busy()) return
    setBusy(action)
    try {
      if (action === "start" && platform.computerUse) {
        await platform.computerUse.start()
      } else if (action === "stop" && platform.computerUse) {
        await platform.computerUse.stop()
      } else if (action === "pause" && platform.computerUse?.pause) {
        await platform.computerUse.pause("Paused from Settings -> Computer Use")
      } else if (action === "resume" && platform.computerUse?.resume) {
        await platform.computerUse.resume()
      } else if (action === "capture" && platform.computerUse?.capturePreview) {
        await platform.computerUse.capturePreview()
        setSelectedFrameId(null)
      } else if (action === "clear" && platform.computerUse?.clearAudit) {
        await platform.computerUse.clearAudit()
        setSelectedFrameId(null)
      }
      await refetch()
    } catch (error) {
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setBusy(null)
    }
  }

  const copyEndpoint = async () => {
    const endpoint = status()?.endpoint
    if (!endpoint) return
    try {
      await navigator.clipboard.writeText(endpoint)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Ignore clipboard failures in restricted contexts.
    }
  }

  const copyAuditJson = async () => {
    const entries = auditLog().map(({ screenshotDataUrl: _omit, ...rest }) => rest)
    try {
      await navigator.clipboard.writeText(JSON.stringify(entries, null, 2))
      setCopiedAudit(true)
      window.setTimeout(() => setCopiedAudit(false), 1600)
    } catch {
      // Ignore clipboard failures
    }
  }

  const ready = () => status()?.ready === true
  const paused = () => status()?.paused === true
  const browserReady = () => status()?.browser?.ready === true
  const desktopReady = () => status()?.desktop?.ready === true
  const features = () => status()?.desktop?.features ?? []
  const auditLog = createMemo<ComputerUseAuditEntry[]>(() => status()?.auditLog ?? [])

  const filteredAudit = createMemo(() => {
    const mode = auditFilter()
    const list = auditLog()
    if (mode === "all") return list
    if (mode === "visual") return list.filter((e) => Boolean(e.screenshotDataUrl))
    return list.filter((e) => (e.source ?? "desktop") === mode)
  })

  const visualFrames = createMemo(() => auditLog().filter((e) => Boolean(e.screenshotDataUrl)))
  const activeFrame = createMemo(() => {
    const frames = visualFrames()
    if (frames.length === 0) return undefined
    const id = selectedFrameId()
    return (id ? frames.find((f) => f.id === id) : undefined) ?? frames[0]
  })

  const stepFrame = (delta: number) => {
    const frames = visualFrames()
    if (frames.length <= 1) return
    const current = activeFrame()
    const idx = current ? frames.findIndex((f) => f.id === current.id) : 0
    const nextIdx = (idx + delta + frames.length) % frames.length
    setSelectedFrameId(frames[nextIdx]!.id)
  }

  return (
    <div class="settings-cu-page flex h-full flex-col overflow-y-auto px-4 pb-12 no-scrollbar sm:px-9">
      <div class="mx-auto flex w-full max-w-[940px] flex-col gap-6 pt-6">
        {/* 3D Hand-Drawn Paper Voyage & Lighthouse Header */}
        <header class="relative overflow-hidden rounded-[22px] border border-[#1e4a7a]/14 bg-white/92 p-5 shadow-[0_2px_6px_rgba(15,42,74,0.04),0_14px_34px_-14px_rgba(15,42,74,0.12)] sm:p-6">
          <SutradharThreeScene variant="agentos-horizon" cycleSeconds={10} opacity={0.84} />
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(90deg, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.82) 56%, rgba(255,255,255,0.16) 100%)",
            }}
          />
          <div class="relative z-10 flex flex-wrap items-end justify-between gap-4">
            <div class="min-w-0 flex-1">
              <div class="settings-cu-eyebrow">
                <Icon name="window-cursor" class="size-3" />
                <span>{language.t("settings.section.desktop")}</span>
              </div>
              <h2 class="mt-2.5 text-[24px] font-semibold tracking-[-0.03em]" style={{ color: "var(--settings-ink)" }}>
                {language.t("settings.computerUse.title")}
              </h2>
              <p class="mt-1 max-w-[560px] text-[13px] leading-relaxed" style={{ color: "var(--settings-ink-soft)" }}>
                {language.t("settings.computerUse.intro")}
              </p>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLivePoll((v) => !v)}
                class="settings-cu-btn-neutral"
                style={
                  livePoll()
                    ? {
                        border: "1px solid rgba(37, 99, 235, 0.35)",
                        background: "rgba(239, 246, 255, 0.95)",
                        color: "#1d4ed8",
                      }
                    : undefined
                }
              >
                <span
                  class="size-2 rounded-full"
                  style={{ background: livePoll() ? "#22c55e" : "#94a3b8" }}
                  classList={{ "animate-pulse": livePoll() }}
                />
                <span>{livePoll() ? "Live Watch On" : "Live Watch"}</span>
              </button>
              <button
                type="button"
                disabled={busy() !== null}
                onClick={() => void run("refresh")}
                class="settings-cu-btn-neutral"
              >
                <Icon name="reset" class={`size-3.5 ${busy() === "refresh" ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>
          </div>
        </header>

        {/* Runtime Command Center */}
        <section class="settings-cu-hero-card">
          <div class="settings-cu-hero-head">
            <div class="flex min-w-0 items-center gap-3.5">
              <div class="settings-cu-icon-badge" data-ready={ready() ? "true" : "false"}>
                <Icon name="window-cursor" class="size-5" />
                <span
                  class="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-white"
                  style={{ background: ready() ? "#22c55e" : "#f59e0b" }}
                />
              </div>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-2.5">
                  <h3 class="text-[15px] font-semibold tracking-[-0.015em]" style={{ color: "var(--settings-ink)" }}>
                    {language.t("settings.computerUse.runtime")}
                  </h3>
                  <span class={ready() ? "settings-pill-ok" : "settings-pill-warn"}>
                    <span class="size-1.5 rounded-full bg-current" classList={{ "animate-pulse": ready() }} />
                    {ready()
                      ? language.t("settings.computerUse.ready")
                      : language.t("settings.computerUse.unavailable")}
                  </span>
                </div>
                <p class="mt-0.5 text-[12px]" style={{ color: "var(--settings-ink-soft)" }}>
                  {language.t("settings.computerUse.runtimeHint")}
                </p>
              </div>
            </div>

            <div class="flex shrink-0 flex-wrap items-center gap-2">
              <Show when={ready()}>
                <button
                  type="button"
                  disabled={busy() !== null}
                  onClick={() => void run(paused() ? "resume" : "pause")}
                  class="settings-cu-btn-neutral"
                >
                  <Icon name={paused() ? "circle-check" : "shield"} class="size-3.5" />
                  <span>{paused() ? "Resume Agent" : "Pause Agent"}</span>
                </button>
              </Show>
              <button
                type="button"
                disabled={busy() !== null || !platform.computerUse || ready()}
                onClick={() => void run("start")}
                class="settings-agents-primary-button inline-flex h-8.5 items-center gap-1.5 rounded-xl px-3.5 text-[12px] font-semibold text-white disabled:cursor-default disabled:opacity-45"
              >
                <Icon name="circle-check" class="size-3.5" />
                <span>{busy() === "start" ? "Starting..." : language.t("settings.computerUse.start")}</span>
              </button>
              <button
                type="button"
                disabled={busy() !== null || !platform.computerUse || !ready()}
                onClick={() => void run("stop")}
                class="settings-cu-btn-danger"
              >
                <span>{busy() === "stop" ? "Stopping..." : language.t("settings.computerUse.stop")}</span>
              </button>
            </div>
          </div>

          <div class="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <div class="settings-cu-subcard">
              <div class="flex items-start justify-between gap-3">
                <div class="flex items-center gap-2.5">
                  <span
                    class="flex size-8.5 shrink-0 items-center justify-center rounded-xl"
                    style={{ background: "rgba(14, 165, 233, 0.14)", color: "#0284c7" }}
                  >
                    <Icon name="magnifying-glass" class="size-4" />
                  </span>
                  <div>
                    <div
                      class="text-[10.5px] font-bold uppercase tracking-[0.11em]"
                      style={{ color: "var(--settings-ink-faint)" }}
                    >
                      {language.t("settings.computerUse.browser")}
                    </div>
                    <div class="mt-0.5 text-[13.5px] font-semibold" style={{ color: "var(--settings-ink)" }}>
                      {status()?.browser?.backend ?? language.t("settings.computerUse.notConnected")}
                    </div>
                  </div>
                </div>
                <span class={browserReady() ? "settings-pill-ok" : "settings-pill-idle"}>
                  <span class="size-1.5 rounded-full bg-current" />
                  {browserReady() ? "Active" : "Idle"}
                </span>
              </div>
              <p class="text-[12px] leading-relaxed" style={{ color: "var(--settings-ink-soft)" }}>
                Semantic DOM inspection, accessibility roles, persistent cookies, live agent cursor HUD, and always-light
                right-pane sessions.
              </p>
            </div>

            <div class="settings-cu-subcard">
              <div class="flex items-start justify-between gap-3">
                <div class="flex items-center gap-2.5">
                  <span
                    class="flex size-8.5 shrink-0 items-center justify-center rounded-xl"
                    style={{ background: "rgba(99, 102, 241, 0.14)", color: "#4f46e5" }}
                  >
                    <Icon name="window-cursor" class="size-4" />
                  </span>
                  <div>
                    <div
                      class="text-[10.5px] font-bold uppercase tracking-[0.11em]"
                      style={{ color: "var(--settings-ink-faint)" }}
                    >
                      {language.t("settings.computerUse.desktop")}
                    </div>
                    <div class="mt-0.5 text-[13.5px] font-semibold" style={{ color: "var(--settings-ink)" }}>
                      {status()?.desktop?.backend ?? language.t("settings.computerUse.platformUnavailable")}
                    </div>
                  </div>
                </div>
                <span class={desktopReady() ? "settings-pill-ok" : "settings-pill-warn"}>
                  <span class="size-1.5 rounded-full bg-current" />
                  {desktopReady() ? "Active" : status()?.desktop?.platform ?? "Standby"}
                </span>
              </div>
              <p class="text-[12px] leading-relaxed" style={{ color: "var(--settings-ink-soft)" }}>
                Native Windows UIA + offline WinRT OCR, Set-of-Mark grounding, simultaneous dual-window orchestration,
                atomic cross-window copy/paste, named clipboard vault, and global Ctrl+Alt+Esc kill-switch.
              </p>
              <Show when={features().length > 0}>
                <div class="mt-2.5 flex flex-wrap gap-1.5">
                  <For each={features()}>
                    {(feat) => (
                      <span
                        class="rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                        style={{
                          background: "rgba(2, 132, 199, 0.09)",
                          color: "#0369a1",
                          border: "1px solid rgba(2, 132, 199, 0.16)",
                        }}
                      >
                        {feat}
                      </span>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </div>

          <Show when={paused()}>
            <div
              class="mx-5 mb-4 flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-[12px] sm:mx-6"
              style={{
                background: "rgba(254, 243, 199, 0.85)",
                border: "1px solid rgba(217, 119, 6, 0.28)",
                color: "#92400e",
              }}
            >
              <span>
                <strong>Paused:</strong> {status()?.pauseReason || "Paused by user (Ctrl+Alt+Escape)"}
              </span>
              <button type="button" onClick={() => void run("resume")} class="settings-cu-btn-neutral !h-7 !px-2.5">
                Resume
              </button>
            </div>
          </Show>

          <Show when={status()?.endpoint}>
            <div class="settings-cu-endpoint-bar">
              <div class="flex min-w-0 items-center gap-2.5">
                <span
                  class="text-[11px] font-bold uppercase tracking-[0.09em]"
                  style={{ color: "var(--settings-ink-faint)" }}
                >
                  {language.t("settings.computerUse.endpoint")}
                </span>
                <code class="settings-cu-endpoint-code truncate font-mono">{status()?.endpoint}</code>
              </div>
              <button type="button" onClick={() => void copyEndpoint()} class="settings-cu-btn-neutral !h-7.5 !px-2.5">
                <Icon name={copied() ? "check" : "copy"} class="size-3" />
                <span>{copied() ? "Copied" : "Copy"}</span>
              </button>
            </div>
          </Show>
        </section>

        {/* Active Multi-Step Forward-Thinking Plan Horizon */}
        <Show when={(status() as ComputerUseStatus & { activePlan?: any })?.activePlan}>
          {(plan) => (
            <section class="settings-cu-protocol-card p-5 sm:p-6">
              <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <div class="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#0284c7]">
                    Forward-Thinking Horizon Planner
                  </div>
                  <h3 class="mt-0.5 text-[14.5px] font-semibold" style={{ color: "var(--settings-ink)" }}>
                    {plan().goal}
                  </h3>
                </div>
                <span class="rounded-full bg-[#e0f2fe] px-2.5 py-0.5 text-[11px] font-bold text-[#0369a1]">
                  Step {Math.min((plan().currentStepIndex ?? 0) + 1, plan().steps?.length ?? 1)} of {plan().steps?.length ?? 0}
                </span>
              </div>
              <div class="grid gap-2">
                <For each={plan().steps ?? []}>
                  {(s: any) => (
                    <div
                      class="flex items-start gap-2.5 rounded-xl border px-3 py-2 text-[12px]"
                      style={{
                        background:
                          s.status === "in_progress"
                            ? "rgba(239, 246, 255, 0.9)"
                            : s.status === "completed"
                              ? "rgba(236, 253, 245, 0.72)"
                              : "rgba(248, 250, 252, 0.75)",
                        "border-color":
                          s.status === "in_progress"
                            ? "rgba(37, 99, 235, 0.32)"
                            : s.status === "completed"
                              ? "rgba(16, 185, 129, 0.25)"
                              : "rgba(148, 163, 184, 0.22)",
                      }}
                    >
                      <span
                        class="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
                        style={{
                          background:
                            s.status === "completed" ? "#10b981" : s.status === "in_progress" ? "#2563eb" : "#cbd5e1",
                          color: s.status === "pending" ? "#334155" : "#ffffff",
                        }}
                      >
                        {s.status === "completed" ? "✓" : s.step}
                      </span>
                      <div class="min-w-0 flex-1">
                        <div class="font-semibold" style={{ color: "var(--settings-ink)" }}>
                          {s.intent}
                        </div>
                        <Show when={s.expectedOutcome}>
                          <div class="text-[11px]" style={{ color: "var(--settings-ink-soft)" }}>
                            Expects: {s.expectedOutcome}
                          </div>
                        </Show>
                      </div>
                    </div>
                  )}
                </For>
              </div>
            </section>
          )}
        </Show>

        {/* Live Action Timeline & Visual Replay Inspector */}
        <section class="settings-cu-protocol-card p-5 sm:p-6">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 class="text-[11.5px] font-bold uppercase tracking-[0.12em]" style={{ color: "var(--settings-ink-soft)" }}>
                Live Computer-Use &amp; Browser Action Timeline ({auditLog().length})
              </h3>
              <p class="mt-0.5 text-[11.5px]" style={{ color: "var(--settings-ink-faint)" }}>
                Visual Set-of-Mark replay frames, desktop actions, and inbuilt browser steps · Clipboard Slots:{" "}
                {status()?.clipboardSlotCount ?? 0}
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <Show when={desktopReady() && platform.computerUse?.capturePreview}>
                <button
                  type="button"
                  disabled={busy() !== null}
                  onClick={() => void run("capture")}
                  class="settings-cu-btn-neutral !h-7.5 !px-2.5"
                >
                  <Icon name="photo" class="size-3.5" />
                  <span>{busy() === "capture" ? "Capturing..." : "Capture SoM Frame"}</span>
                </button>
              </Show>
              <Show when={auditLog().length > 0}>
                <button type="button" onClick={() => void copyAuditJson()} class="settings-cu-btn-neutral !h-7.5 !px-2.5">
                  <Icon name={copiedAudit() ? "check" : "copy"} class="size-3" />
                  <span>{copiedAudit() ? "Copied" : "Export JSON"}</span>
                </button>
                <button
                  type="button"
                  disabled={busy() !== null}
                  onClick={() => void run("clear")}
                  class="settings-cu-btn-neutral !h-7.5 !px-2.5"
                >
                  <span>Clear</span>
                </button>
              </Show>
            </div>
          </div>

          {/* Visual Frame Replay Stage */}
          <Show when={activeFrame()}>
            {(frame) => (
              <div class="mb-4 overflow-hidden rounded-2xl border border-[#1e4a7a]/15 bg-white shadow-[0_10px_28px_-14px_rgba(15,42,74,0.16)]">
                <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-3.5 py-2 text-[11.5px]">
                  <div class="flex items-center gap-2 min-w-0">
                    <span
                      class="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                      style={{
                        background: (frame().source ?? "desktop") === "browser" ? "rgba(14,165,233,0.14)" : "rgba(79,70,229,0.12)",
                        color: (frame().source ?? "desktop") === "browser" ? "#0369a1" : "#4338ca",
                      }}
                    >
                      {frame().source ?? "desktop"}
                    </span>
                    <code class="font-mono font-semibold text-[#0f294a]">{frame().action}</code>
                    <span class="truncate text-slate-500">{frame().summary}</span>
                  </div>
                  <div class="flex items-center gap-2">
                    <span class="font-mono text-[10.5px] text-slate-400">
                      {new Date(frame().timestamp).toLocaleTimeString()} · {frame().durationMs}ms
                    </span>
                    <Show when={visualFrames().length > 1}>
                      <button
                        type="button"
                        onClick={() => stepFrame(1)}
                        class="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        ← Older
                      </button>
                      <button
                        type="button"
                        onClick={() => stepFrame(-1)}
                        class="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        Newer →
                      </button>
                    </Show>
                  </div>
                </div>
                <div class="flex max-h-[300px] items-center justify-center bg-[#f4f7fb] p-2">
                  <img
                    src={frame().screenshotDataUrl}
                    alt={`Captured visual frame for ${frame().action}`}
                    class="max-h-[280px] w-auto rounded-lg border border-slate-200/80 object-contain shadow-sm"
                  />
                </div>
              </div>
            )}
          </Show>

          {/* Source Filter Pills */}
          <div class="mb-3 flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "All Events", count: auditLog().length },
                { id: "desktop", label: "Desktop", count: auditLog().filter((e) => (e.source ?? "desktop") === "desktop").length },
                { id: "browser", label: "Browser", count: auditLog().filter((e) => e.source === "browser").length },
                { id: "visual", label: "Visual Frames", count: visualFrames().length },
              ] as const
            ).map((tab) => (
              <button
                type="button"
                onClick={() => setAuditFilter(tab.id)}
                class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-semibold transition cursor-pointer"
                style={{
                  background: auditFilter() === tab.id ? "#1d4ed8" : "rgba(241, 245, 249, 0.9)",
                  color: auditFilter() === tab.id ? "#ffffff" : "#475569",
                }}
              >
                <span>{tab.label}</span>
                <span class="opacity-75 text-[10px]">{tab.count}</span>
              </button>
            ))}
          </div>

          <Show
            when={filteredAudit().length > 0}
            fallback={
              <div class="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center text-[12.5px] text-slate-500">
                No recorded actions in this filter yet. Run a browser or Computer Use command — or click{" "}
                <strong>Capture SoM Frame</strong> above to preview Set-of-Mark grounding live.
              </div>
            }
          >
            <div class="flex max-h-64 flex-col gap-1.5 overflow-y-auto">
              <For each={filteredAudit().slice(0, 40)}>
                {(entry) => {
                  const hasFrame = Boolean(entry.screenshotDataUrl)
                  const isSelected = activeFrame()?.id === entry.id
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        if (hasFrame) setSelectedFrameId(entry.id)
                      }}
                      class="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-[12px] transition"
                      style={{
                        background: isSelected ? "rgba(239, 246, 255, 0.95)" : "rgba(248, 250, 252, 0.92)",
                        border: isSelected ? "1px solid rgba(37, 99, 235, 0.35)" : "1px solid rgba(148, 163, 184, 0.2)",
                        cursor: hasFrame ? "pointer" : "default",
                      }}
                    >
                      <div class="flex min-w-0 items-center gap-2">
                        <span
                          class="size-2 shrink-0 rounded-full"
                          style={{ background: entry.ok ? "#22c55e" : "#ef4444" }}
                        />
                        <span
                          class="shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase"
                          style={{
                            background: entry.source === "browser" ? "rgba(14,165,233,0.12)" : "rgba(79,70,229,0.1)",
                            color: entry.source === "browser" ? "#0369a1" : "#4338ca",
                          }}
                        >
                          {entry.source ?? "desktop"}
                        </span>
                        <code class="shrink-0 font-mono text-[11px] font-semibold" style={{ color: "#0f294a" }}>
                          {entry.action}
                        </code>
                        <span class="truncate" style={{ color: "var(--settings-ink-soft)" }}>
                          {entry.summary}
                        </span>
                      </div>
                      <div class="flex shrink-0 items-center gap-2 font-mono text-[10.5px]" style={{ color: "var(--settings-ink-faint)" }}>
                        <Show when={hasFrame}>
                          <span class="rounded-full bg-[#2563eb]/10 px-2 py-0.5 font-sans text-[10px] font-semibold text-[#1d4ed8]">
                            Frame
                          </span>
                        </Show>
                        <span>{new Date(entry.timestamp).toLocaleTimeString()}</span>
                        <span>{entry.durationMs}ms</span>
                      </div>
                    </button>
                  )
                }}
              </For>
            </div>
          </Show>
        </section>

        {/* Safety & Execution Protocol */}
        <section class="settings-cu-protocol-card p-5 sm:p-6">
          <div class="mb-4 flex items-center justify-between gap-2">
            <h3 class="text-[11.5px] font-bold uppercase tracking-[0.12em]" style={{ color: "var(--settings-ink-soft)" }}>
              Safety &amp; Execution Protocol
            </h3>
            <span class="text-[11px] font-semibold" style={{ color: "var(--settings-accent)" }}>
              Approval-First Loop
            </span>
          </div>
          <div class="grid gap-3.5 sm:grid-cols-3">
            <div class="settings-cu-step-tile">
              <div class="flex items-center gap-2 text-[12.5px] font-semibold" style={{ color: "var(--settings-ink)" }}>
                <span
                  class="flex size-6 shrink-0 items-center justify-center rounded-lg"
                  style={{ background: "rgba(2, 132, 199, 0.12)", color: "#0284c7" }}
                >
                  <Icon name="check" class="size-3.5" />
                </span>
                <span>Semantic Targeting</span>
              </div>
              <p class="mt-2 text-[11.5px] leading-relaxed" style={{ color: "var(--settings-ink-soft)" }}>
                {language.t("settings.computerUse.semantic")}
              </p>
            </div>

            <div class="settings-cu-step-tile">
              <div class="flex items-center gap-2 text-[12.5px] font-semibold" style={{ color: "var(--settings-ink)" }}>
                <span
                  class="flex size-6 shrink-0 items-center justify-center rounded-lg"
                  style={{ background: "rgba(22, 163, 74, 0.12)", color: "#15803d" }}
                >
                  <Icon name="circle-check" class="size-3.5" />
                </span>
                <span>Post-Action Verification</span>
              </div>
              <p class="mt-2 text-[11.5px] leading-relaxed" style={{ color: "var(--settings-ink-soft)" }}>
                {language.t("settings.computerUse.verification")}
              </p>
            </div>

            <div class="settings-cu-step-tile">
              <div class="flex items-center gap-2 text-[12.5px] font-semibold" style={{ color: "var(--settings-ink)" }}>
                <span
                  class="flex size-6 shrink-0 items-center justify-center rounded-lg"
                  style={{ background: "rgba(217, 119, 6, 0.13)", color: "#b45309" }}
                >
                  <Icon name="shield" class="size-3.5" />
                </span>
                <span>Kill-Switch &amp; Handoff</span>
              </div>
              <p class="mt-2 text-[11.5px] leading-relaxed" style={{ color: "var(--settings-ink-soft)" }}>
                Press <kbd class="rounded border border-black/15 bg-white px-1 py-0.5 font-mono text-[10.5px]">Ctrl+Alt+Esc</kbd>{" "}
                anywhere to pause instantly. Passwords, OTPs, and payments automatically hand off to you.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
