import { createMemo, createSignal, For, Show, type Component } from "solid-js"
import { createStore } from "solid-js/store"
import { Icon } from "@sutradhar/ui/icon"
import type { McpLocalConfig, McpRemoteConfig } from "@sutradhar/sdk/v2/client"
import { useServerSync } from "@/context/server-sync"
import { usePlatform } from "@/context/platform"
import { showToast } from "@/utils/toast"
import { MCP_PRESETS, type McpPreset, type McpPresetCategory } from "./settings-mcp-presets"
import "./settings-mcp.css"

type McpConfigEntry = McpLocalConfig | McpRemoteConfig | { enabled: boolean }
type CategoryFilter = "all" | "configured" | McpPresetCategory

function isEntryEnabled(entry: McpConfigEntry | undefined): boolean {
  if (!entry) return false
  if ("enabled" in entry && entry.enabled === false) return false
  if ("type" in entry) return true
  return entry.enabled === true
}

function extractEntrySummary(entry: McpConfigEntry): string {
  if ("type" in entry && entry.type === "remote") return entry.url
  if ("type" in entry && entry.type === "local") return entry.command.join(" ")
  return entry.enabled ? "Enabled" : "Disabled"
}

export const SettingsMcp: Component<{ directory?: () => string | undefined }> = (props) => {
  const serverSync = useServerSync()
  const platform = usePlatform()

  const [query, setQuery] = createSignal("")
  const [filter, setFilter] = createSignal<CategoryFilter>("all")
  const [keys, setKeys] = createStore<Record<string, string>>({})
  const [revealed, setRevealed] = createStore<Record<string, boolean>>({})
  const [busy, setBusy] = createStore<Record<string, boolean>>({})

  const [showCustomForm, setShowCustomForm] = createSignal(false)
  const [customName, setCustomName] = createSignal("")
  const [customUrl, setCustomUrl] = createSignal("")
  const [customKey, setCustomKey] = createSignal("")
  const [savingCustom, setSavingCustom] = createSignal(false)

  const configuredMap = createMemo<Record<string, McpConfigEntry>>(
    () => (serverSync().data.config.mcp ?? {}) as Record<string, McpConfigEntry>,
  )

  const liveMcpStatus = createMemo<Record<string, { status: string; error?: string }>>(() => {
    const dir = props.directory?.() ?? serverSync().data.project[0]?.worktree
    if (!dir) return {}
    try {
      const [childStore] = serverSync().child(dir, { bootstrap: false })
      return (childStore.mcp ?? {}) as Record<string, { status: string; error?: string }>
    } catch {
      return {}
    }
  })

  const presetIds = new Set(MCP_PRESETS.map((p) => p.id))

  const configuredPresetCount = createMemo(() =>
    MCP_PRESETS.filter((preset) => isEntryEnabled(configuredMap()[preset.id])).length,
  )

  const filteredPresets = createMemo(() => {
    const q = query().trim().toLowerCase()
    const currentFilter = filter()
    return MCP_PRESETS.filter((preset) => {
      if (currentFilter === "configured" && !isEntryEnabled(configuredMap()[preset.id])) return false
      if (currentFilter !== "all" && currentFilter !== "configured" && preset.category !== currentFilter) return false
      if (!q) return true
      return (
        preset.name.toLowerCase().includes(q) ||
        preset.tagline.toLowerCase().includes(q) ||
        preset.id.toLowerCase().includes(q)
      )
    })
  })

  const otherConfigured = createMemo(() =>
    Object.entries(configuredMap())
      .filter(([name, entry]) => !presetIds.has(name) && isEntryEnabled(entry))
      .sort(([a], [b]) => a.localeCompare(b)),
  )

  const statusFor = (id: string): { tone: "connected" | "configured" | "failed" | "idle"; label: string } => {
    const live = liveMcpStatus()[id]
    if (live?.status === "connected") return { tone: "connected", label: "Connected" }
    if (live?.status === "failed") return { tone: "failed", label: "Check key" }
    if (isEntryEnabled(configuredMap()[id])) return { tone: "configured", label: "Configured" }
    return { tone: "idle", label: "Not set" }
  }

  const savePreset = async (preset: McpPreset) => {
    const apiKey = (keys[preset.id] ?? "").trim()
    if (!apiKey || busy[preset.id]) return
    setBusy(preset.id, true)
    try {
      const nextMcp: Record<string, McpConfigEntry> = {
        ...configuredMap(),
        [preset.id]: preset.buildConfig(apiKey),
      }
      await serverSync().updateConfig({ mcp: nextMcp })
      setKeys(preset.id, "")
      setRevealed(preset.id, false)
      showToast({
        variant: "success",
        icon: "circle-check",
        title: `${preset.name} MCP configured`,
        description: "Saved to your Sutradhar MCP configuration and ready to use.",
      })
    } catch (err) {
      showToast({
        variant: "error",
        title: `Could not configure ${preset.name}`,
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setBusy(preset.id, false)
    }
  }

  const removeServer = async (id: string, displayName: string) => {
    if (busy[id]) return
    setBusy(id, true)
    try {
      const nextMcp: Record<string, McpConfigEntry> = {
        ...configuredMap(),
        [id]: { enabled: false },
      }
      await serverSync().updateConfig({ mcp: nextMcp })
      showToast({
        title: `${displayName} disconnected`,
        description: "MCP server disabled in your configuration.",
      })
    } catch (err) {
      showToast({
        variant: "error",
        title: `Could not disconnect ${displayName}`,
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setBusy(id, false)
    }
  }

  const saveCustomMcp = async (e: Event) => {
    e.preventDefault()
    const rawName = customName().trim().toLowerCase().replace(/[^a-z0-9-_]+/g, "-")
    const url = customUrl().trim()
    const key = customKey().trim()
    if (!rawName || !url || savingCustom()) return
    setSavingCustom(true)
    try {
      const entry: McpRemoteConfig = {
        type: "remote",
        url,
        ...(key ? { headers: { Authorization: `Bearer ${key}` } } : {}),
        oauth: false,
        enabled: true,
      }
      await serverSync().updateConfig({
        mcp: {
          ...configuredMap(),
          [rawName]: entry,
        },
      })
      setCustomName("")
      setCustomUrl("")
      setCustomKey("")
      setShowCustomForm(false)
      showToast({
        variant: "success",
        icon: "circle-check",
        title: `${rawName} MCP added`,
        description: "Custom remote MCP saved and enabled.",
      })
    } catch (err) {
      showToast({
        variant: "error",
        title: "Failed to add custom MCP",
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setSavingCustom(false)
    }
  }

  return (
    <div class="settings-mcp-root" data-component="settings-mcp">
      <div class="settings-mcp-header">
        <div class="settings-mcp-heading">
          <div class="settings-mcp-title-row">
            <h2 class="settings-mcp-title">MCP Servers</h2>
            <Show when={configuredPresetCount() > 0}>
              <span class="settings-mcp-count-pill">
                <span class="settings-mcp-status-dot" style={{ background: "#10b981" }} />
                {configuredPresetCount()} active
              </span>
            </Show>
          </div>
          <p class="settings-mcp-subtitle">
            Connect official MCP tools to Sutradhar in seconds — just paste an API key.
          </p>
        </div>
      </div>

      <div class="settings-mcp-toolbar">
        <div class="settings-mcp-search">
          <Icon name="magnifying-glass" size="small" />
          <input
            type="text"
            value={query()}
            placeholder="Search MCP integrations…"
            spellcheck={false}
            autocomplete="off"
            onInput={(e) => setQuery(e.currentTarget.value)}
          />
        </div>

        <div class="settings-mcp-filters" role="tablist" aria-label="MCP categories">
          {(
            [
              ["all", "All"],
              ["configured", "Active"],
              ["developer", "Developer"],
              ["design", "Design & Docs"],
              ["search", "Search"],
              ["cloud", "Cloud"],
            ] as const
          ).map(([id, label]) => (
            <button
              type="button"
              role="tab"
              aria-selected={filter() === id}
              class="settings-mcp-filter-btn"
              data-active={filter() === id ? "true" : undefined}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div class="settings-mcp-grid">
        <For each={filteredPresets()}>
          {(preset) => {
            const configured = () => isEntryEnabled(configuredMap()[preset.id])
            const status = () => statusFor(preset.id)
            const keyValue = () => keys[preset.id] ?? ""
            const isBusy = () => Boolean(busy[preset.id])
            const isRevealed = () => Boolean(revealed[preset.id])

            return (
              <article class="settings-mcp-card" data-configured={configured() ? "true" : undefined}>
                <div class="settings-mcp-card-top">
                  <div class="settings-mcp-card-identity">
                    <div class="settings-mcp-logo-tile">{preset.logo()}</div>
                    <div class="settings-mcp-card-copy">
                      <div class="settings-mcp-card-name-row">
                        <span class="settings-mcp-card-name">{preset.name}</span>
                      </div>
                      <span class="settings-mcp-card-desc" title={preset.tagline}>
                        {preset.tagline}
                      </span>
                    </div>
                  </div>
                  <span class="settings-mcp-status" data-tone={status().tone}>
                    <span class="settings-mcp-status-dot" />
                    {status().label}
                  </span>
                </div>

                <form
                  class="settings-mcp-key-form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void savePreset(preset)
                  }}
                >
                  <div class="settings-mcp-key-label-row">
                    <span class="settings-mcp-key-label">{preset.keyLabel}</span>
                    <button
                      type="button"
                      class="settings-mcp-docs-link"
                      onClick={() => (platform.openExternalDirect ?? platform.openExternal)?.(preset.docsUrl)}
                    >
                      Get key ↗
                    </button>
                  </div>

                  <div class="settings-mcp-key-controls">
                    <div class="settings-mcp-key-input-wrap">
                      <input
                        type={isRevealed() ? "text" : "password"}
                        class="settings-mcp-key-input"
                        value={keyValue()}
                        placeholder={configured() ? "Paste new key to update…" : preset.keyPlaceholder}
                        autocomplete="off"
                        spellcheck={false}
                        onInput={(e) => setKeys(preset.id, e.currentTarget.value)}
                      />
                      <button
                        type="button"
                        class="settings-mcp-eye-btn"
                        aria-label={isRevealed() ? "Hide key" : "Show key"}
                        onClick={() => setRevealed(preset.id, !isRevealed())}
                      >
                        <Icon name="eye" size="small" />
                      </button>
                    </div>

                    <button
                      type="submit"
                      class="settings-mcp-connect-btn"
                      disabled={isBusy() || !keyValue().trim()}
                    >
                      {isBusy() ? "Saving…" : configured() ? "Update" : "Connect"}
                    </button>

                    <Show when={configured()}>
                      <button
                        type="button"
                        class="settings-mcp-ghost-btn"
                        disabled={isBusy()}
                        onClick={() => void removeServer(preset.id, preset.name)}
                      >
                        Remove
                      </button>
                    </Show>
                  </div>
                </form>
              </article>
            )
          }}
        </For>
      </div>

      <div class="settings-mcp-section">
        <div class="settings-mcp-section-header">
          <h3 class="settings-mcp-section-title">Custom Remote MCP</h3>
          <button
            type="button"
            class="settings-mcp-ghost-btn"
            style={{ height: "28px" }}
            onClick={() => setShowCustomForm(!showCustomForm())}
          >
            {showCustomForm() ? "Cancel" : "+ Add Custom MCP"}
          </button>
        </div>

        <Show when={showCustomForm()}>
          <form class="settings-mcp-custom-form" onSubmit={(e) => void saveCustomMcp(e)}>
            <div class="settings-mcp-key-input-wrap">
              <input
                type="text"
                class="settings-mcp-key-input"
                placeholder="Name (e.g. my-mcp)"
                value={customName()}
                onInput={(e) => setCustomName(e.currentTarget.value)}
              />
            </div>
            <div class="settings-mcp-key-input-wrap">
              <input
                type="url"
                class="settings-mcp-key-input"
                placeholder="https://mcp.example.com/mcp"
                value={customUrl()}
                onInput={(e) => setCustomUrl(e.currentTarget.value)}
              />
            </div>
            <div class="settings-mcp-key-input-wrap">
              <input
                type="password"
                class="settings-mcp-key-input"
                placeholder="Bearer API key (optional)"
                value={customKey()}
                onInput={(e) => setCustomKey(e.currentTarget.value)}
              />
            </div>
            <button
              type="submit"
              class="settings-mcp-connect-btn"
              disabled={savingCustom() || !customName().trim() || !customUrl().trim()}
            >
              {savingCustom() ? "Adding…" : "Add"}
            </button>
          </form>
        </Show>

        <Show when={otherConfigured().length > 0}>
          <div class="settings-mcp-other-list">
            <For each={otherConfigured()}>
              {([name, entry]) => {
                const status = () => statusFor(name)
                return (
                  <div class="settings-mcp-other-row">
                    <div class="settings-mcp-other-info">
                      <span class="settings-mcp-other-name">{name}</span>
                      <span class="settings-mcp-other-meta">{extractEntrySummary(entry)}</span>
                    </div>
                    <div class="flex items-center gap-2">
                      <span class="settings-mcp-status" data-tone={status().tone}>
                        <span class="settings-mcp-status-dot" />
                        {status().label}
                      </span>
                      <button
                        type="button"
                        class="settings-mcp-ghost-btn"
                        style={{ height: "26px" }}
                        disabled={Boolean(busy[name])}
                        onClick={() => void removeServer(name, name)}
                      >
                        Disable
                      </button>
                    </div>
                  </div>
                )
              }}
            </For>
          </div>
        </Show>
      </div>
    </div>
  )
}
