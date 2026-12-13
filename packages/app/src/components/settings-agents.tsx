import { For, Show, createMemo, type Component, type JSX } from "solid-js"
import { createStore } from "solid-js/store"
import { Icon } from "@sutradhar/ui/icon"
import { Select } from "@sutradhar/ui/select"
import { Switch } from "@sutradhar/ui/switch"
import { useLanguage } from "@/context/language"
import { useModels } from "@/context/models"
import { useServerSync } from "@/context/server-sync"
import { PREMADE_AGENTS, type PremadeAgentMeta } from "@/utils/premade-agents"
import { showToast } from "@/utils/toast"

type AgentMode = "primary" | "subagent" | "all"
type AgentTab = "all" | "premade" | "custom"

type AgentConfigLike = {
  description?: string
  mode?: AgentMode
  model?: string
  prompt?: string
  steps?: number
  disable?: boolean
}

type AgentDraft = {
  name: string
  description: string
  /** Empty means inherit the built-in default for an existing agent. */
  mode: AgentMode | ""
  model: string
  prompt: string
  steps: string
  disabled: boolean
}

const RESERVED_AGENTS = new Set(["build", "plan", "general", "explore", "title", "summary", "compaction"])
const NAME_PATTERN = /^[a-z0-9][a-z0-9-_]*$/

const blankDraft = (): AgentDraft => ({
  name: "",
  description: "",
  mode: "primary",
  model: "",
  prompt: "",
  steps: "",
  disabled: false,
})

const primaryButtonClass =
  "settings-agents-primary-button inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-[12px] font-semibold text-white disabled:cursor-default disabled:opacity-55"

const ghostButtonClass =
  "settings-agents-ghost-button inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold"

const fieldClass = "settings-agents-field w-full rounded-xl border px-3 py-2 text-[12.5px] outline-none"

const labelClass = "settings-agents-field-label text-[10.5px] font-bold uppercase tracking-[0.12em]"

const Field: Component<{ label: string; hint?: string; children: JSX.Element }> = (props) => {
  return (
    <label class="flex flex-col gap-1.5">
      <span class={labelClass}>{props.label}</span>
      {props.children}
      <Show when={props.hint}>
        <span class="text-[11px]" style={{ color: "var(--settings-ink-faint)" }}>
          {props.hint}
        </span>
      </Show>
    </label>
  )
}

export const SettingsAgents: Component = () => {
  const language = useLanguage()
  const models = useModels()
  const serverSync = useServerSync()

  const [ui, setUI] = createStore<{
    view: "list" | "form"
    tab: AgentTab
    query: string
    original?: string
    draft: AgentDraft
    error?: string
    saving: boolean
    removing?: string
  }>({
    view: "list",
    tab: "all",
    query: "",
    draft: blankDraft(),
    saving: false,
  })

  const configured = createMemo(() =>
    Object.entries(serverSync().data.config.agent ?? {})
      .filter((entry): entry is [string, AgentConfigLike] => !!entry[1])
      .sort((a, b) => a[0].localeCompare(b[0])),
  )

  const configuredMap = createMemo(() => new Map(configured()))

  const filteredPremade = createMemo(() => {
    const query = ui.query.trim().toLocaleLowerCase()
    const base = PREMADE_AGENTS.filter(
      (item) => item.featured || item.category === "Automation" || item.category === "Review",
    )
    if (!query) return base
    return base.filter((item) =>
      [item.name, item.label, item.tagline, item.description, item.category].some((value) =>
        value.toLocaleLowerCase().includes(query),
      ),
    )
  })

  const filteredConfigured = createMemo(() => {
    const query = ui.query.trim().toLocaleLowerCase()
    if (!query) return configured()

    return configured().filter(([name, config]) =>
      [name, config.description, config.model, config.mode, config.prompt]
        .filter((value): value is string => !!value)
        .some((value) => value.toLocaleLowerCase().includes(query)),
    )
  })

  const modeOptions = createMemo<Array<{ id: AgentMode | ""; label: string }>>(() => [
    { id: "primary", label: language.t("settings.agents.mode.primary") },
    { id: "subagent", label: language.t("settings.agents.mode.subagent") },
    { id: "all", label: language.t("settings.agents.mode.all") },
    { id: "", label: language.t("common.default") },
  ])

  const modelOptions = createMemo(() => [
    { id: "", name: language.t("common.default") },
    ...models
      .list()
      .map((model) => ({ id: `${model.provider.id}/${model.id}`, name: `${model.provider.name} · ${model.name}` }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  ])

  const openCreate = () => {
    setUI({
      view: "form",
      original: undefined,
      draft: blankDraft(),
      error: undefined,
      saving: false,
    })
  }

  const openCustomizePremade = (meta: PremadeAgentMeta) => {
    const existing = configuredMap().get(meta.name)
    setUI({
      view: "form",
      original: existing ? meta.name : undefined,
      draft: {
        name: existing ? meta.name : `${meta.name}-custom`,
        description: existing?.description ?? meta.description,
        mode: existing?.mode ?? meta.mode,
        model: existing?.model ?? "",
        prompt: existing?.prompt ?? meta.starterPrompt,
        steps: existing?.steps === undefined ? "" : String(existing.steps),
        disabled: existing?.disable === true,
      },
      error: undefined,
      saving: false,
    })
  }

  const openEdit = (name: string, config: AgentConfigLike) => {
    setUI({
      view: "form",
      original: name,
      draft: {
        name,
        description: config.description ?? "",
        mode: config.mode ?? "",
        model: config.model ?? "",
        prompt: config.prompt ?? "",
        steps: config.steps === undefined ? "" : String(config.steps),
        disabled: config.disable === true,
      },
      error: undefined,
      saving: false,
    })
  }

  const closeForm = () => {
    setUI({ view: "list", original: undefined, draft: blankDraft(), error: undefined, saving: false })
  }

  const save = async () => {
    if (ui.saving) return
    const draft = ui.draft
    const name = draft.name.trim()
    if (!NAME_PATTERN.test(name)) {
      setUI("error", language.t("settings.agents.invalid"))
      return
    }
    if (!ui.original && RESERVED_AGENTS.has(name)) {
      setUI("error", language.t("settings.agents.reserved"))
      return
    }

    const steps = draft.steps.trim()
    const parsedSteps = steps ? Number(steps) : undefined
    if (parsedSteps !== undefined && (!Number.isFinite(parsedSteps) || parsedSteps < 1)) {
      setUI("error", language.t("settings.agents.invalid"))
      return
    }

    setUI("saving", true)
    setUI("error", undefined)
    try {
      await serverSync().updateConfig({
        agent: {
          [name]: {
            description: draft.description.trim(),
            mode: draft.mode || undefined,
            model: draft.model.trim(),
            prompt: draft.prompt.trim(),
            steps: parsedSteps,
            disable: draft.disabled,
          },
        },
      })
      showToast({
        variant: "success",
        title: `Agent "${name}" saved`,
        description: "Available immediately in the chat pill agent selector.",
      })
      closeForm()
    } catch (error) {
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setUI("saving", false)
    }
  }

  const toggleDisable = async (name: string, config: AgentConfigLike) => {
    if (ui.removing) return
    setUI("removing", name)
    try {
      await serverSync().updateConfig({
        agent: {
          [name]: { ...config, disable: !(config.disable === true) },
        },
      })
    } catch (error) {
      showToast({
        variant: "error",
        title: language.t("common.requestFailed"),
        description: error instanceof Error ? error.message : String(error),
      })
    } finally {
      setUI("removing", undefined)
    }
  }

  const showPremade = () => ui.tab === "all" || ui.tab === "premade"
  const showCustom = () => ui.tab === "all" || ui.tab === "custom"

  return (
    <div class="settings-agents-page flex h-full flex-col overflow-y-auto px-4 pb-12 no-scrollbar sm:px-9">
      <Show
        when={ui.view === "form"}
        fallback={
          <div class="settings-agents-view settings-agents-view-list mx-auto flex w-full max-w-[920px] flex-col gap-6 pt-6">
            {/* Hero Header */}
            <div class="settings-agents-header flex flex-wrap items-end justify-between gap-4">
              <div class="settings-agents-heading min-w-0 flex-1">
                <div class="settings-agents-eyebrow inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em]">
                  <Icon name="subagent" class="size-3" />
                  <span>Agent Studio</span>
                </div>
                <h2 class="settings-agents-title mt-2.5 text-[24px] font-semibold tracking-[-0.03em]">
                  {language.t("settings.agents.title")}
                </h2>
                <p class="settings-agents-intro mt-1 max-w-[580px] text-[13px] leading-relaxed">
                  Pick from polished built-in specialists right from the chat pill, or craft custom agents with tailored prompts and models.
                </p>
              </div>
              <button type="button" class={`${primaryButtonClass} settings-agents-add-button`} onClick={openCreate}>
                <Icon name="plus-small" class="size-4" />
                <span>{language.t("settings.agents.add")}</span>
              </button>
            </div>

            {/* Filter Tabs + Search Bar */}
            <div class="settings-agents-bar">
              <div class="settings-agents-tabs" role="tablist">
                {(
                  [
                    { id: "all" as const, label: "All", count: filteredPremade().length + configured().length },
                    { id: "premade" as const, label: "Premade", count: filteredPremade().length },
                    { id: "custom" as const, label: "Custom", count: configured().length },
                  ] as const
                ).map((item) => (
                  <button
                    type="button"
                    role="tab"
                    data-selected={ui.tab === item.id ? "true" : undefined}
                    aria-selected={ui.tab === item.id}
                    onClick={() => setUI("tab", item.id)}
                    class="settings-agents-tab"
                  >
                    <span>{item.label}</span>
                    <span class="settings-agents-tab-count">{item.count}</span>
                  </button>
                ))}
              </div>

              <div class="settings-agents-search-wrap relative min-w-[220px] flex-1 sm:max-w-[300px]">
                <Icon
                  name="magnifying-glass"
                  class="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2"
                  style={{ color: "var(--settings-ink-faint)" }}
                />
                <input
                  type="search"
                  value={ui.query}
                  onInput={(event) => setUI("query", event.currentTarget.value)}
                  placeholder={language.t("common.search.placeholder")}
                  aria-label={language.t("common.search.placeholder")}
                  class="settings-agents-search w-full rounded-xl border py-1.5 pl-9 pr-8 text-[12.5px] outline-none"
                />
                <Show when={ui.query}>
                  <button
                    type="button"
                    class="settings-agents-search-clear absolute right-1.5 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-lg"
                    aria-label={language.t("common.clear")}
                    title={language.t("common.clear")}
                    onClick={() => setUI("query", "")}
                  >
                    <Icon name="close-small" class="size-3.5" />
                  </button>
                </Show>
              </div>
            </div>

            {/* Premade Specialists Grid */}
            <Show when={showPremade() && filteredPremade().length > 0}>
              <section class="flex flex-col gap-3">
                <div class="flex flex-wrap items-center justify-between gap-2 px-1">
                  <h3
                    class="text-[11px] font-bold uppercase tracking-[0.12em]"
                    style={{ color: "var(--settings-ink-soft)" }}
                  >
                    Premade Specialists · Ready in Chat Pill
                  </h3>
                  <span class="text-[11px]" style={{ color: "var(--settings-ink-faint)" }}>
                    Click Customize to create your own variant
                  </span>
                </div>
                <div class="settings-premade-grid">
                  <For each={filteredPremade()}>
                    {(agent) => (
                      <article class="settings-premade-card">
                        <div class="flex items-start gap-3">
                          <div
                            class="flex size-9.5 shrink-0 items-center justify-center rounded-xl"
                            style={{
                              background: `color-mix(in srgb, ${agent.accent} 14%, transparent)`,
                              border: `1px solid color-mix(in srgb, ${agent.accent} 28%, transparent)`,
                              color: agent.accent,
                            }}
                          >
                            <Icon name="subagent" class="size-4.5" />
                          </div>
                          <div class="min-w-0 flex-1">
                            <div class="flex flex-wrap items-center gap-2">
                              <h4
                                class="truncate text-[14px] font-semibold tracking-[-0.01em]"
                                style={{ color: "var(--settings-ink)" }}
                              >
                                {agent.label}
                              </h4>
                              <span class="settings-premade-category">{agent.category}</span>
                            </div>
                            <div class="mt-0.5 font-mono text-[11px]" style={{ color: "var(--settings-ink-faint)" }}>
                              @{agent.name}
                            </div>
                            <p
                              class="mt-2 line-clamp-2 text-[12px] leading-relaxed"
                              style={{ color: "var(--settings-ink-soft)" }}
                            >
                              {agent.description}
                            </p>
                          </div>
                        </div>

                        <div class="settings-premade-footer">
                          <span class="settings-pill-ok">
                            <span class="size-1.5 rounded-full bg-current" />
                            <span>Built-in · Ready</span>
                          </span>
                          <button
                            type="button"
                            class={`${ghostButtonClass} !py-1 !px-2.5 !text-[11.5px]`}
                            onClick={() => openCustomizePremade(agent)}
                          >
                            <Icon name="edit" class="size-3" />
                            <span>Customize</span>
                          </button>
                        </div>
                      </article>
                    )}
                  </For>
                </div>
              </section>
            </Show>

            {/* Custom Agents Section */}
            <Show when={showCustom()}>
              <section class="flex flex-col gap-3">
                <div class="flex items-center justify-between px-1">
                  <h3
                    class="text-[11px] font-bold uppercase tracking-[0.12em]"
                    style={{ color: "var(--settings-ink-soft)" }}
                  >
                    Custom Configured Agents
                  </h3>
                  <span class="text-[11px]" style={{ color: "var(--settings-ink-faint)" }}>
                    {filteredConfigured().length} configured
                  </span>
                </div>

                <Show
                  when={filteredConfigured().length > 0}
                  fallback={
                    <div class="settings-agents-empty flex flex-col items-center justify-center rounded-[22px] border border-dashed px-6 py-11 text-center">
                      <div class="settings-agents-empty-icon flex size-11 items-center justify-center rounded-2xl">
                        <Icon name="subagent" class="size-5" style={{ color: "var(--settings-accent)" }} />
                      </div>
                      <p class="settings-agents-empty-copy mt-3.5 max-w-[360px] text-[12.5px] leading-relaxed">
                        {ui.query ? "No custom agents match your search." : language.t("settings.agents.empty")}
                      </p>
                      <Show
                        when={ui.query}
                        fallback={
                          <button type="button" class={`${primaryButtonClass} mt-4`} onClick={openCreate}>
                            <Icon name="plus-small" class="size-3.5" />
                            <span>{language.t("settings.agents.add")}</span>
                          </button>
                        }
                      >
                        <button type="button" class={`${ghostButtonClass} mt-4`} onClick={() => setUI("query", "")}>
                          {language.t("common.clear")}
                        </button>
                      </Show>
                    </div>
                  }
                >
                  <div class="settings-agents-list flex flex-col gap-3">
                    <For each={filteredConfigured()}>
                      {([name, config], index) => (
                        <article
                          class="settings-agents-card settings-agents-card-enter flex flex-col gap-3.5 rounded-[20px] border p-4 sm:p-5"
                          data-settings-entry-index={index()}
                        >
                          <div class="settings-agents-card-main flex min-w-0 flex-1 items-start gap-3">
                            <div
                              class="settings-agents-status-dot mt-1.5 size-2 shrink-0 rounded-full"
                              style={{
                                background: config.disable === true ? "#f59e0b" : "#22c55e",
                                "box-shadow":
                                  config.disable === true
                                    ? "0 0 0 4px rgba(245, 158, 11, 0.14)"
                                    : "0 0 0 4px rgba(34, 197, 94, 0.14)",
                              }}
                              aria-hidden="true"
                            />
                            <div class="min-w-0 flex-1">
                              <div class="flex flex-wrap items-center gap-2">
                                <span class="settings-agents-card-name truncate font-mono text-[13.5px] font-semibold">
                                  @{name}
                                </span>
                                <span class="settings-agents-card-mode rounded-full px-2 py-0.5 text-[10.5px] font-semibold">
                                  {modeOptions().find((option) => option.id === (config.mode ?? ""))?.label ??
                                    language.t("common.default")}
                                </span>
                                <Show when={config.disable}>
                                  <span class="settings-agents-card-status rounded-full border px-2 py-0.5 text-[10.5px] font-semibold">
                                    {language.t("settings.agents.disabled")}
                                  </span>
                                </Show>
                              </div>
                              <Show when={config.description || config.model}>
                                <p class="settings-agents-card-description mt-1.5 truncate text-[12px]">
                                  {config.description || config.model}
                                </p>
                              </Show>
                            </div>
                          </div>

                          <div class="settings-agents-card-meta flex flex-wrap items-center gap-1.5 border-t pt-3 text-[10.5px]">
                            <Show when={config.model}>
                              <span class="settings-agents-meta-chip inline-flex max-w-full items-center gap-1 rounded-lg px-2 py-1 font-mono">
                                <Icon name="models" class="size-3" />
                                <span class="truncate">{config.model}</span>
                              </span>
                            </Show>
                            <Show when={config.steps !== undefined}>
                              <span class="settings-agents-meta-chip inline-flex items-center gap-1 rounded-lg px-2 py-1">
                                <Icon name="checklist" class="size-3" />
                                <span>{config.steps} steps</span>
                              </span>
                            </Show>
                            <Show when={config.prompt}>
                              <span class="settings-agents-meta-chip inline-flex items-center gap-1 rounded-lg px-2 py-1">
                                <Icon name="prompt" class="size-3" />
                                <span>Custom prompt</span>
                              </span>
                            </Show>
                          </div>

                          <div class="settings-agents-card-actions flex shrink-0 items-center justify-end gap-2">
                            <button
                              type="button"
                              class={`${ghostButtonClass} settings-agents-edit-button`}
                              onClick={() => openEdit(name, config)}
                            >
                              <Icon name="edit" class="size-3.5" />
                              <span>{language.t("common.edit")}</span>
                            </button>
                            <button
                              type="button"
                              class={
                                config.disable
                                  ? `${ghostButtonClass} !text-[#15803d]`
                                  : "settings-agents-remove-button inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold disabled:opacity-60"
                              }
                              disabled={ui.removing === name}
                              onClick={() => void toggleDisable(name, config)}
                            >
                              <Icon name={config.disable ? "circle-check" : "trash"} class="size-3.5" />
                              <span>{config.disable ? "Enable" : language.t("settings.agents.remove")}</span>
                            </button>
                          </div>
                        </article>
                      )}
                    </For>
                  </div>
                </Show>
              </section>
            </Show>
          </div>
        }
      >
        {/* Agent Editor Form */}
        <div class="settings-agents-view settings-agents-view-form mx-auto flex w-full max-w-[920px] flex-col gap-5 pt-6">
          <div class="settings-agents-form-header flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              class={ghostButtonClass}
              onClick={closeForm}
              aria-label={language.t("common.goBack")}
            >
              <Icon name="arrow-left" class="size-3.5" />
              <span>Back to Agents</span>
            </button>
            <div class="flex items-center gap-2">
              <button type="button" class={ghostButtonClass} onClick={closeForm}>
                {language.t("common.cancel")}
              </button>
              <button type="button" class={primaryButtonClass} disabled={ui.saving} onClick={() => void save()}>
                <Icon name="check" class="size-3.5" />
                <span>{ui.saving ? "Saving..." : language.t("common.save")}</span>
              </button>
            </div>
          </div>

          <div class="settings-agents-form-card rounded-[24px] border p-5 sm:p-6">
            <div class="settings-agents-form-intro mb-6 border-b pb-5">
              <div class="settings-agents-eyebrow inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.14em]">
                {ui.original ? language.t("common.edit") : language.t("settings.agents.add")}
              </div>
              <h2 class="settings-agents-form-title mt-2 text-[21px] font-semibold tracking-[-0.025em]">
                {ui.draft.name ? `@${ui.draft.name}` : language.t("settings.agents.title")}
              </h2>
              <p class="settings-agents-form-description mt-1 text-[12.5px] leading-relaxed">
                Configure role identity, default model routing, step budgets, and system instructions.
              </p>
            </div>

            <section class="settings-agents-form-section grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label={language.t("settings.agents.name")} hint={language.t("settings.agents.nameHint")}>
                <input
                  type="text"
                  value={ui.draft.name}
                  disabled={ui.original !== undefined}
                  placeholder={language.t("settings.agents.namePlaceholder")}
                  onInput={(event) => setUI("draft", "name", event.currentTarget.value.toLowerCase())}
                  class={`${fieldClass} font-mono disabled:opacity-60`}
                />
              </Field>

              <Field label={language.t("settings.agents.field.description")}>
                <input
                  type="text"
                  value={ui.draft.description}
                  placeholder={language.t("settings.agents.descriptionPlaceholder")}
                  onInput={(event) => setUI("draft", "description", event.currentTarget.value)}
                  class={fieldClass}
                />
              </Field>
            </section>

            <section class="settings-agents-form-section mt-6 grid grid-cols-1 gap-4 border-t pt-5 sm:grid-cols-2">
              <Field label={language.t("settings.agents.mode")}>
                <Select
                  options={modeOptions()}
                  current={modeOptions().find((option) => option.id === ui.draft.mode)}
                  value={(option) => option.id}
                  label={(option) => option.label}
                  onSelect={(option) => option && setUI("draft", "mode", option.id)}
                  variant="secondary"
                  size="small"
                  triggerVariant="settings"
                  triggerStyle={{ width: "100%" }}
                />
              </Field>

              <Field label={language.t("settings.agents.model")}>
                <Select
                  options={modelOptions()}
                  current={modelOptions().find((option) => option.id === ui.draft.model) ?? modelOptions()[0]}
                  value={(option) => option.id}
                  label={(option) => option.name}
                  onSelect={(option) => setUI("draft", "model", option?.id ?? "")}
                  variant="secondary"
                  size="small"
                  triggerVariant="settings"
                  triggerStyle={{ width: "100%" }}
                />
              </Field>

              <Field label={language.t("settings.agents.steps")} hint="Optional maximum tool-calling turns per request">
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={ui.draft.steps}
                  onInput={(event) => setUI("draft", "steps", event.currentTarget.value)}
                  class={fieldClass}
                />
              </Field>

              <div class="settings-agents-disable-field flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5">
                <div>
                  <div class="text-[12.5px] font-semibold" style={{ color: "var(--settings-ink)" }}>
                    {language.t("settings.agents.disable")}
                  </div>
                  <div class="text-[11px]" style={{ color: "var(--settings-ink-faint)" }}>
                    Hide this agent from the chat pill selector
                  </div>
                </div>
                <Switch
                  checked={ui.draft.disabled}
                  aria-label={language.t("settings.agents.disable")}
                  onChange={(checked) => setUI("draft", "disabled", checked)}
                />
              </div>
            </section>

            <section class="settings-agents-form-section mt-6 border-t pt-5">
              <Field
                label={language.t("settings.agents.prompt")}
                hint={`${ui.draft.prompt.length} characters · Guides tone, workflow, and tool discipline`}
              >
                <textarea
                  rows={7}
                  value={ui.draft.prompt}
                  placeholder={language.t("settings.agents.promptPlaceholder")}
                  onInput={(event) => setUI("draft", "prompt", event.currentTarget.value)}
                  class={`${fieldClass} resize-y font-mono leading-relaxed`}
                />
              </Field>
            </section>

            <Show when={ui.error}>
              <p
                class="settings-agents-form-error mt-5 rounded-xl border px-3 py-2 text-[12px] font-medium"
                role="alert"
              >
                {ui.error}
              </p>
            </Show>
          </div>
        </div>
      </Show>
    </div>
  )
}
