import { For, Show, createMemo, createResource, createSignal, onCleanup, onMount, type Component } from "solid-js"
import { Icon } from "@sutradhar/ui/icon"
import { SutradharHandDrawnLogo } from "@/components/sutradhar-logo"
import { SutradharThreeScene } from "@/components/three/sutradhar-three-scene"
import {
  usePlatform,
  type AgentMemoryPayload,
  type ChatRagSearchHit,
} from "@/context/platform"
import { showToast } from "@/utils/toast"

type MemoryTab = "observations" | "mistakes" | "upgrades" | "rag"

const EMPTY_PAYLOAD: AgentMemoryPayload = {
  store: { version: 1, updatedAt: Date.now(), observations: [], mistakes: [], upgrades: [] },
  jsonPath: "~/.sutradhar/memory/agent-memory.json",
  markdownPath: "~/.sutradhar/memory/PROFILE_AND_LESSONS.md",
}

export const SettingsMemory: Component = () => {
  const platform = usePlatform()
  const [section, setSection] = createSignal<MemoryTab>("observations")
  const [filter, setFilter] = createSignal("")
  const [busy, setBusy] = createSignal(false)
  const [adding, setAdding] = createSignal(false)

  // Add-form state
  const [obsCategory, setObsCategory] = createSignal("preference")
  const [obsConfidence, setObsConfidence] = createSignal("high")
  const [obsFact, setObsFact] = createSignal("")
  const [obsTags, setObsTags] = createSignal("")

  const [mstSeverity, setMstSeverity] = createSignal("high")
  const [mstMistake, setMstMistake] = createSignal("")
  const [mstRootCause, setMstRootCause] = createSignal("")
  const [mstRule, setMstRule] = createSignal("")

  const [upgTitle, setUpgTitle] = createSignal("")
  const [upgWhen, setUpgWhen] = createSignal("")
  const [upgLesson, setUpgLesson] = createSignal("")

  // Cross-Chat RAG search state
  const [ragQuery, setRagQuery] = createSignal("")
  const [ragLoading, setRagLoading] = createSignal(false)
  const [ragHits, setRagHits] = createSignal<ChatRagSearchHit[]>([])
  const [ragSearched, setRagSearched] = createSignal(false)

  const [payload, { refetch, mutate }] = createResource<AgentMemoryPayload>(async () => {
    if (!platform.agentMemory) return EMPTY_PAYLOAD
    return platform.agentMemory.get()
  })

  onMount(() => {
    const onFocus = () => void refetch()
    window.addEventListener("focus", onFocus)
    onCleanup(() => window.removeEventListener("focus", onFocus))
  })

  const store = createMemo(() => payload()?.store ?? EMPTY_PAYLOAD.store)
  const query = createMemo(() => filter().trim().toLowerCase())

  const filteredObservations = createMemo(() => {
    const q = query()
    const list = store().observations
    if (!q) return list
    return list.filter(
      (o) =>
        o.fact.toLowerCase().includes(q) ||
        o.category.toLowerCase().includes(q) ||
        o.tags.some((t) => t.toLowerCase().includes(q)),
    )
  })

  const filteredMistakes = createMemo(() => {
    const q = query()
    const list = store().mistakes
    if (!q) return list
    return list.filter(
      (m) =>
        m.mistake.toLowerCase().includes(q) ||
        m.ruleToFollow.toLowerCase().includes(q) ||
        m.rootCause.toLowerCase().includes(q) ||
        m.severity.toLowerCase().includes(q),
    )
  })

  const filteredUpgrades = createMemo(() => {
    const q = query()
    const list = store().upgrades
    if (!q) return list
    return list.filter(
      (u) =>
        u.title.toLowerCase().includes(q) ||
        u.lesson.toLowerCase().includes(q) ||
        u.whenToApply.toLowerCase().includes(q),
    )
  })

  const resetForms = () => {
    setObsFact("")
    setObsTags("")
    setMstMistake("")
    setMstRootCause("")
    setMstRule("")
    setUpgTitle("")
    setUpgWhen("")
    setUpgLesson("")
    setAdding(false)
  }

  const handleAdd = async () => {
    if (!platform.agentMemory || busy()) return
    setBusy(true)
    try {
      let next: AgentMemoryPayload | undefined
      if (section() === "observations") {
        if (!obsFact().trim()) return
        next = await platform.agentMemory.upsert({
          kind: "observation",
          item: {
            category: obsCategory(),
            confidence: obsConfidence(),
            fact: obsFact().trim(),
            tags: obsTags(),
          },
        })
      } else if (section() === "mistakes") {
        if (!mstMistake().trim() || !mstRule().trim()) return
        next = await platform.agentMemory.upsert({
          kind: "mistake",
          item: {
            severity: mstSeverity(),
            mistake: mstMistake().trim(),
            rootCause: mstRootCause().trim() || "Recorded manually",
            ruleToFollow: mstRule().trim(),
            correction: mstRule().trim(),
          },
        })
      } else if (section() === "upgrades") {
        if (!upgTitle().trim() || !upgLesson().trim()) return
        next = await platform.agentMemory.upsert({
          kind: "upgrade",
          item: {
            title: upgTitle().trim(),
            whenToApply: upgWhen().trim() || "Always when relevant",
            lesson: upgLesson().trim(),
          },
        })
      }
      if (next) {
        mutate(next)
        resetForms()
        showToast({ title: "Saved to Sutradhar Memory", description: "Synced to JSON & PROFILE_AND_LESSONS.md" })
      }
    } catch (error) {
      showToast({
        variant: "error",
        title: "Failed to save memory entry",
        description: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async (kind: "observation" | "mistake" | "upgrade", id: string) => {
    if (!platform.agentMemory || busy()) return
    setBusy(true)
    try {
      const next = await platform.agentMemory.remove({ kind, id })
      mutate(next)
    } catch (error) {
      showToast({
        variant: "error",
        title: "Failed to delete entry",
        description: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setBusy(false)
    }
  }

  const handleRunRagSearch = async (event?: Event) => {
    event?.preventDefault()
    if (!platform.agentMemory) return
    const q = ragQuery().trim()
    if (!q) return
    setRagLoading(true)
    try {
      const results = await platform.agentMemory.searchChatRag(q, 20)
      setRagHits(results)
      setRagSearched(true)
    } catch (error) {
      showToast({
        variant: "error",
        title: "Cross-chat RAG search failed",
        description: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setRagLoading(false)
    }
  }

  const severityStyle = (sev: string) => {
    if (sev === "critical") return { bg: "rgba(239, 68, 68, 0.12)", color: "#b91c1c", border: "rgba(239, 68, 68, 0.28)" }
    if (sev === "high") return { bg: "rgba(245, 158, 11, 0.14)", color: "#b45309", border: "rgba(245, 158, 11, 0.3)" }
    if (sev === "medium") return { bg: "rgba(37, 99, 235, 0.1)", color: "#1d4ed8", border: "rgba(37, 99, 235, 0.24)" }
    return { bg: "rgba(100, 116, 139, 0.1)", color: "#475569", border: "rgba(100, 116, 139, 0.24)" }
  }

  return (
    <div class="settings-cu-page flex h-full flex-col overflow-y-auto px-4 pb-12 no-scrollbar sm:px-9">
      <div class="mx-auto flex w-full max-w-[940px] flex-col gap-5 pt-6">
        {/* 3D Hand-Drawn Memory Garden Hero Header */}
        <header class="relative overflow-hidden rounded-[22px] border border-[#1e4a7a]/14 bg-white/92 p-5 shadow-[0_2px_6px_rgba(15,42,74,0.04),0_14px_34px_-14px_rgba(15,42,74,0.12)] sm:p-6">
          <SutradharThreeScene variant="memory-garden" cycleSeconds={10} opacity={0.84} />
          <div
            aria-hidden="true"
            class="pointer-events-none absolute inset-0"
            style={{
              background:
                "linear-gradient(90deg, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.82) 56%, rgba(255,255,255,0.18) 100%)",
            }}
          />
          <div class="relative z-10 flex flex-wrap items-end justify-between gap-4">
            <div class="flex min-w-0 flex-1 items-start gap-3.5">
              <div class="mt-0.5 hidden sm:grid size-11 shrink-0 place-items-center rounded-2xl border border-[#2563eb]/15 bg-white shadow-[0_6px_18px_-8px_rgba(37,99,235,0.22)]">
                <SutradharHandDrawnLogo size={32} tone="cobalt" />
              </div>
              <div class="min-w-0 flex-1">
                <div class="settings-cu-eyebrow">
                  <Icon name="brain" class="size-3" />
                  <span>Self-Improving Memory &amp; Cross-Chat RAG</span>
                </div>
                <h2 class="mt-2 text-[24px] font-semibold tracking-[-0.03em]" style={{ color: "var(--settings-ink)" }}>
                  Agent Memory Studio
                </h2>
                <p class="mt-1 max-w-[560px] text-[13px] leading-relaxed" style={{ color: "var(--settings-ink-soft)" }}>
                  Inspect, refine, or teach local user observations, mistake-prevention rules, and self-upgrades that
                  Sutradhar automatically injects into every future session.
                </p>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <Show when={payload()?.markdownPath && platform.revealPath}>
                <button
                  type="button"
                  onClick={() => void platform.revealPath?.(payload()!.markdownPath)}
                  class="settings-cu-btn-neutral"
                  title={payload()?.markdownPath}
                >
                  <Icon name="folder" class="size-3.5" />
                  <span>Reveal File</span>
                </button>
              </Show>
              <button type="button" onClick={() => void refetch()} class="settings-cu-btn-neutral">
                <Icon name="reset" class="size-3.5" />
                <span>Refresh</span>
              </button>
            </div>
          </div>
        </header>

        {/* KPI Overview Strip */}
        <section class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div class="settings-cu-subcard !p-4">
            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--settings-ink-faint)" }}>
              User Observations
            </div>
            <div class="mt-1.5 text-[24px] font-semibold tabular-nums tracking-[-0.03em] text-[#1d4ed8]">
              {store().observations.length}
            </div>
            <div class="mt-0.5 text-[11px]" style={{ color: "var(--settings-ink-soft)" }}>
              Preferences &amp; taste
            </div>
          </div>
          <div class="settings-cu-subcard !p-4">
            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--settings-ink-faint)" }}>
              Mistake Rules
            </div>
            <div class="mt-1.5 text-[24px] font-semibold tabular-nums tracking-[-0.03em] text-[#b45309]">
              {store().mistakes.length}
            </div>
            <div class="mt-0.5 text-[11px]" style={{ color: "var(--settings-ink-soft)" }}>
              Never-repeat guardrails
            </div>
          </div>
          <div class="settings-cu-subcard !p-4">
            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--settings-ink-faint)" }}>
              Self-Upgrades
            </div>
            <div class="mt-1.5 text-[24px] font-semibold tabular-nums tracking-[-0.03em] text-[#0369a1]">
              {store().upgrades.length}
            </div>
            <div class="mt-0.5 text-[11px]" style={{ color: "var(--settings-ink-soft)" }}>
              Reusable playbooks
            </div>
          </div>
          <div class="settings-cu-subcard !p-4">
            <div class="text-[10.5px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--settings-ink-faint)" }}>
              Prompt Auto-Inject
            </div>
            <div class="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-2.5 py-1 text-[11.5px] font-semibold text-emerald-700">
              <span class="size-1.5 rounded-full bg-emerald-500" />
              Active
            </div>
            <div class="mt-1 text-[11px]" style={{ color: "var(--settings-ink-soft)" }}>
              Local &amp; private on device
            </div>
          </div>
        </section>

        {/* Navigation Pill Bar + Filter + Add Button */}
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-[#1e4a7a]/12 bg-white/85 p-1 shadow-[0_2px_8px_rgba(15,42,74,0.04)]">
            {(
              [
                { id: "observations", label: "Observations", count: store().observations.length },
                { id: "mistakes", label: "Mistakes & Rules", count: store().mistakes.length },
                { id: "upgrades", label: "Self-Upgrades", count: store().upgrades.length },
                { id: "rag", label: "Cross-Chat RAG", count: ragHits().length || undefined },
              ] as const
            ).map((tab) => (
              <button
                type="button"
                onClick={() => {
                  setSection(tab.id)
                  setAdding(false)
                }}
                class="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-semibold transition-all cursor-pointer"
                style={{
                  background: section() === tab.id ? "linear-gradient(135deg, #2563eb, #0284c7)" : "transparent",
                  color: section() === tab.id ? "#ffffff" : "var(--settings-ink-soft)",
                }}
              >
                <span>{tab.label}</span>
                <Show when={tab.count !== undefined}>
                  <span
                    class="rounded-full px-1.5 py-0.2 text-[10px]"
                    style={{
                      background: section() === tab.id ? "rgba(255,255,255,0.22)" : "rgba(30,74,122,0.08)",
                    }}
                  >
                    {tab.count}
                  </span>
                </Show>
              </button>
            ))}
          </div>

          <Show when={section() !== "rag"}>
            <div class="flex items-center gap-2">
              <input
                type="text"
                value={filter()}
                onInput={(e) => setFilter(e.currentTarget.value)}
                placeholder="Filter memory..."
                class="h-8.5 w-48 rounded-xl border border-[#1e4a7a]/16 bg-white/90 px-3 text-[12px] text-[#0f294a] outline-none focus:border-[#2563eb]"
              />
              <button
                type="button"
                onClick={() => setAdding((v) => !v)}
                class="settings-agents-primary-button inline-flex h-8.5 items-center gap-1.5 rounded-xl px-3 text-[12px] font-semibold text-white cursor-pointer"
              >
                <Icon name="plus" class="size-3.5" />
                <span>{adding() ? "Cancel" : "Add Entry"}</span>
              </button>
            </div>
          </Show>
        </div>

        {/* Inline Add Entry Composer */}
        <Show when={adding() && section() !== "rag"}>
          <section class="settings-cu-protocol-card p-5">
            <Show when={section() === "observations"}>
              <div class="flex flex-col gap-3">
                <div class="flex flex-wrap gap-2.5">
                  <select
                    value={obsCategory()}
                    onChange={(e) => setObsCategory(e.currentTarget.value)}
                    class="h-8.5 rounded-xl border border-[#1e4a7a]/18 bg-white px-2.5 text-[12px] text-[#0f294a]"
                  >
                    <option value="preference">Preference</option>
                    <option value="workflow">Workflow</option>
                    <option value="tech_stack">Tech Stack</option>
                    <option value="design_taste">Design Taste</option>
                    <option value="project">Project</option>
                    <option value="communication">Communication</option>
                    <option value="general">General</option>
                  </select>
                  <select
                    value={obsConfidence()}
                    onChange={(e) => setObsConfidence(e.currentTarget.value)}
                    class="h-8.5 rounded-xl border border-[#1e4a7a]/18 bg-white px-2.5 text-[12px] text-[#0f294a]"
                  >
                    <option value="high">High confidence</option>
                    <option value="medium">Medium confidence</option>
                    <option value="low">Low confidence</option>
                  </select>
                  <input
                    type="text"
                    value={obsTags()}
                    onInput={(e) => setObsTags(e.currentTarget.value)}
                    placeholder="Tags (comma separated)"
                    class="h-8.5 flex-1 min-w-[160px] rounded-xl border border-[#1e4a7a]/18 bg-white px-3 text-[12px] text-[#0f294a]"
                  />
                </div>
                <textarea
                  rows={2}
                  value={obsFact()}
                  onInput={(e) => setObsFact(e.currentTarget.value)}
                  placeholder="e.g. User prefers macOS porcelain-light design with editorial serif headlines and zero lag."
                  class="w-full rounded-xl border border-[#1e4a7a]/18 bg-white p-3 text-[12.5px] text-[#0f294a] outline-none focus:border-[#2563eb]"
                />
              </div>
            </Show>

            <Show when={section() === "mistakes"}>
              <div class="flex flex-col gap-2.5">
                <div class="flex flex-wrap gap-2.5">
                  <select
                    value={mstSeverity()}
                    onChange={(e) => setMstSeverity(e.currentTarget.value)}
                    class="h-8.5 rounded-xl border border-[#1e4a7a]/18 bg-white px-2.5 text-[12px] text-[#0f294a]"
                  >
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                  <input
                    type="text"
                    value={mstMistake()}
                    onInput={(e) => setMstMistake(e.currentTarget.value)}
                    placeholder="What mistake happened?"
                    class="h-8.5 flex-1 min-w-[220px] rounded-xl border border-[#1e4a7a]/18 bg-white px-3 text-[12px] text-[#0f294a]"
                  />
                </div>
                <input
                  type="text"
                  value={mstRootCause()}
                  onInput={(e) => setMstRootCause(e.currentTarget.value)}
                  placeholder="Root cause (optional)"
                  class="h-8.5 w-full rounded-xl border border-[#1e4a7a]/18 bg-white px-3 text-[12px] text-[#0f294a]"
                />
                <input
                  type="text"
                  value={mstRule()}
                  onInput={(e) => setMstRule(e.currentTarget.value)}
                  placeholder="Permanent prevention rule the agent must always follow..."
                  class="h-8.5 w-full rounded-xl border border-[#1e4a7a]/18 bg-white px-3 text-[12px] text-[#0f294a]"
                />
              </div>
            </Show>

            <Show when={section() === "upgrades"}>
              <div class="flex flex-col gap-2.5">
                <div class="grid gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    value={upgTitle()}
                    onInput={(e) => setUpgTitle(e.currentTarget.value)}
                    placeholder="Upgrade playbook title"
                    class="h-8.5 rounded-xl border border-[#1e4a7a]/18 bg-white px-3 text-[12px] text-[#0f294a]"
                  />
                  <input
                    type="text"
                    value={upgWhen()}
                    onInput={(e) => setUpgWhen(e.currentTarget.value)}
                    placeholder="When to apply (e.g. Before frontend builds)"
                    class="h-8.5 rounded-xl border border-[#1e4a7a]/18 bg-white px-3 text-[12px] text-[#0f294a]"
                  />
                </div>
                <textarea
                  rows={2}
                  value={upgLesson()}
                  onInput={(e) => setUpgLesson(e.currentTarget.value)}
                  placeholder="Detailed upgraded technique or workflow improvement..."
                  class="w-full rounded-xl border border-[#1e4a7a]/18 bg-white p-3 text-[12.5px] text-[#0f294a] outline-none focus:border-[#2563eb]"
                />
              </div>
            </Show>

            <div class="mt-3 flex justify-end gap-2">
              <button type="button" onClick={resetForms} class="settings-cu-btn-neutral">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy()}
                onClick={() => void handleAdd()}
                class="settings-agents-primary-button inline-flex h-8.5 items-center gap-1.5 rounded-xl px-4 text-[12px] font-semibold text-white cursor-pointer"
              >
                <Icon name="check" class="size-3.5" />
                <span>Save Memory</span>
              </button>
            </div>
          </section>
        </Show>

        {/* TAB 1: Observations */}
        <Show when={section() === "observations"}>
          <section class="flex flex-col gap-2.5">
            <Show
              when={filteredObservations().length > 0}
              fallback={
                <div class="settings-cu-protocol-card p-8 text-center">
                  <div class="text-[14px] font-semibold text-[#0f294a]">No observations recorded yet</div>
                  <p class="mt-1 text-[12.5px]" style={{ color: "var(--settings-ink-soft)" }}>
                    As you work with Sutradhar, it automatically notes your engineering workflow, stack, and design
                    preferences — or you can add one above.
                  </p>
                </div>
              }
            >
              <For each={filteredObservations()}>
                {(item) => (
                  <div class="settings-cu-subcard !p-4">
                    <div class="flex items-start justify-between gap-3">
                      <div class="min-w-0 flex-1">
                        <div class="flex flex-wrap items-center gap-2">
                          <span class="rounded-full bg-[#2563eb]/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#1d4ed8]">
                            {item.category.replace("_", " ")}
                          </span>
                          <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-600">
                            {item.confidence} confidence
                          </span>
                          <span class="text-[11px] text-slate-400">
                            Updated {new Date(item.updatedAt).toLocaleDateString()}
                          </span>
                        </div>
                        <p class="mt-2 text-[13px] leading-relaxed text-[#0f294a]">{item.fact}</p>
                        <Show when={item.tags.length > 0}>
                          <div class="mt-2 flex flex-wrap gap-1.5">
                            <For each={item.tags}>
                              {(tag) => (
                                <span class="rounded-md bg-[#eff6ff] px-2 py-0.5 text-[10.5px] font-medium text-[#1e40af]">
                                  #{tag}
                                </span>
                              )}
                            </For>
                          </div>
                        </Show>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDelete("observation", item.id)}
                        class="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        title="Delete observation"
                      >
                        <Icon name="close" class="size-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </For>
            </Show>
          </section>
        </Show>

        {/* TAB 2: Mistakes & Prevention Rules */}
        <Show when={section() === "mistakes"}>
          <section class="flex flex-col gap-2.5">
            <Show
              when={filteredMistakes().length > 0}
              fallback={
                <div class="settings-cu-protocol-card p-8 text-center">
                  <div class="text-[14px] font-semibold text-[#0f294a]">No mistake rules logged yet</div>
                  <p class="mt-1 text-[12.5px]" style={{ color: "var(--settings-ink-soft)" }}>
                    Whenever you correct Sutradhar or it catches a subtle pitfall, it logs a permanent rule here so it
                    never repeats the mistake.
                  </p>
                </div>
              }
            >
              <For each={filteredMistakes()}>
                {(item) => {
                  const tone = severityStyle(item.severity)
                  return (
                    <div class="settings-cu-subcard !p-4">
                      <div class="flex items-start justify-between gap-3">
                        <div class="min-w-0 flex-1 space-y-1.5">
                          <div class="flex flex-wrap items-center gap-2">
                            <span
                              class="rounded-full px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.06em]"
                              style={{ background: tone.bg, color: tone.color, border: `1px solid ${tone.border}` }}
                            >
                              {item.severity}
                            </span>
                            <span class="text-[11px] font-medium text-slate-500">Seen {item.occurrences}x</span>
                          </div>
                          <div class="text-[13.5px] font-semibold text-[#0f294a]">Rule: {item.ruleToFollow}</div>
                          <div class="text-[12px] text-slate-600">
                            <strong>Mistake:</strong> {item.mistake}
                          </div>
                          <div class="text-[11.5px] text-slate-500">
                            <strong>Root cause:</strong> {item.rootCause}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDelete("mistake", item.id)}
                          class="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title="Delete mistake rule"
                        >
                          <Icon name="close" class="size-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                }}
              </For>
            </Show>
          </section>
        </Show>

        {/* TAB 3: Self-Upgrades */}
        <Show when={section() === "upgrades"}>
          <section class="flex flex-col gap-2.5">
            <Show
              when={filteredUpgrades().length > 0}
              fallback={
                <div class="settings-cu-protocol-card p-8 text-center">
                  <div class="text-[14px] font-semibold text-[#0f294a]">No self-upgrades recorded yet</div>
                  <p class="mt-1 text-[12.5px]" style={{ color: "var(--settings-ink-soft)" }}>
                    Reusable playbooks and upgraded engineering workflows recorded by the agent appear here.
                  </p>
                </div>
              }
            >
              <For each={filteredUpgrades()}>
                {(item) => (
                  <div class="settings-cu-subcard !p-4">
                    <div class="flex items-start justify-between gap-3">
                      <div class="min-w-0 flex-1 space-y-1.5">
                        <div class="flex flex-wrap items-center gap-2">
                          <span class="text-[13.5px] font-semibold text-[#0f294a]">{item.title}</span>
                          <span class="rounded-full bg-[#0ea5e9]/12 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#0369a1]">
                            When: {item.whenToApply}
                          </span>
                        </div>
                        <p class="text-[12.5px] leading-relaxed text-slate-700">{item.lesson}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleDelete("upgrade", item.id)}
                        class="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        title="Delete self-upgrade"
                      >
                        <Icon name="close" class="size-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </For>
            </Show>
          </section>
        </Show>

        {/* TAB 4: Live Cross-Chat RAG Search Explorer */}
        <Show when={section() === "rag"}>
          <section class="settings-cu-protocol-card p-5">
            <form onSubmit={(e) => void handleRunRagSearch(e)} class="flex gap-2">
              <input
                type="text"
                value={ragQuery()}
                onInput={(e) => setRagQuery(e.currentTarget.value)}
                placeholder="Search across all past chats (e.g. vercel deploy, browser sync, database schema)..."
                class="h-9.5 flex-1 rounded-xl border border-[#1e4a7a]/18 bg-white px-3.5 text-[13px] text-[#0f294a] outline-none focus:border-[#2563eb]"
              />
              <button
                type="submit"
                disabled={ragLoading() || !ragQuery().trim()}
                class="settings-agents-primary-button inline-flex h-9.5 items-center gap-1.5 rounded-xl px-4 text-[12.5px] font-semibold text-white cursor-pointer disabled:opacity-50"
              >
                <Icon name="magnifying-glass" class="size-3.5" />
                <span>{ragLoading() ? "Searching..." : "Search Chats"}</span>
              </button>
            </form>

            <Show when={ragSearched()}>
              <div class="mt-4 flex flex-col gap-2">
                <Show
                  when={ragHits().length > 0}
                  fallback={
                    <div class="rounded-xl bg-slate-50 p-5 text-center text-[12.5px] text-slate-500">
                      No matching messages found across local Sutradhar chat databases for "{ragQuery()}".
                    </div>
                  }
                >
                  <For each={ragHits()}>
                    {(hit) => (
                      <div class="rounded-xl border border-slate-200/80 bg-white/95 p-3.5">
                        <div class="flex flex-wrap items-center justify-between gap-2">
                          <div class="flex items-center gap-2 min-w-0">
                            <span class="rounded-full bg-[#2563eb]/10 px-2 py-0.5 text-[10px] font-bold uppercase text-[#1d4ed8]">
                              {hit.role}
                            </span>
                            <span class="truncate text-[12.5px] font-semibold text-[#0f294a]">{hit.sessionTitle}</span>
                          </div>
                          <span class="text-[11px] text-slate-400">
                            {hit.timestamp ? new Date(hit.timestamp).toLocaleDateString() : ""}
                          </span>
                        </div>
                        <p class="mt-1.5 text-[12px] leading-relaxed text-slate-600">{hit.snippet}</p>
                      </div>
                    )}
                  </For>
                </Show>
              </div>
            </Show>
          </section>
        </Show>
      </div>
    </div>
  )
}
