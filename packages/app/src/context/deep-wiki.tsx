import { createSimpleContext } from "@sutradhar/ui/context"
import { createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { useCommand } from "@/context/command"
import { useLayout } from "@/context/layout"
import { usePlatform } from "@/context/platform"
import { useServer } from "@/context/server"
import { useServerSync } from "@/context/server-sync"
import { useTabs } from "@/context/tabs"
import { showToast } from "@/utils/toast"

export type DeepWikiStudioTab = "wiki" | "graph" | "health" | "pouch"

export interface DeepWikiGraphNode {
  id: string
  label: string
  slug: string
  category: "app" | "package" | "core" | "ui" | "service" | "config" | "module"
  fileCount: number
  lineCount: number
  exportCount: number
  description: string
}

export interface DeepWikiGraphEdge {
  source: string
  target: string
  weight: number
}

export interface DeepWikiPage {
  id: string
  slug: string
  title: string
  category: "overview" | "architecture" | "module" | "surface" | "health"
  summary: string
  fileCount: number
  lineCount: number
  markdown: string
  mermaid?: string
  keyExports: string[]
  dependsOn: string[]
  usedBy: string[]
  files: Array<{ path: string; language: string; lines: number; exports: string[] }>
}

export interface DeepWikiHealth {
  totalFiles: number
  totalLines: number
  testFiles: number
  testRatioPercent: number
  languages: Array<{ language: string; files: number; lines: number; percent: number; color: string }>
  hotspots: Array<{ path: string; language: string; lines: number; exportCount: number }>
  todos: Array<{ file: string; line: number; tag: "TODO" | "FIXME" | "HACK"; text: string }>
  techStack: string[]
  entryPoints: string[]
  scripts: Record<string, string>
}

export interface DeepWikiDocument {
  projectName: string
  rootDirectory: string
  generatedAt: number
  scanDurationMs: number
  totalFiles: number
  totalLines: number
  pages: DeepWikiPage[]
  graph: {
    nodes: DeepWikiGraphNode[]
    edges: DeepWikiGraphEdge[]
  }
  surfaces: Array<{ kind: "route" | "tool" | "context"; name: string; file: string; detail: string }>
  health: DeepWikiHealth
}

export interface DeepWikiSearchHit {
  pageId: string
  pageTitle: string
  category: DeepWikiPage["category"]
  matchType: "page" | "symbol" | "file" | "surface" | "todo"
  title: string
  snippet: string
  filePath?: string
  score: number
}

export interface VirtualPouchConfig {
  enabled: boolean
  mode: "pouch_25_30" | "custom" | "bypass"
  minTps: number
  maxTps: number
  targetTps: number
  charsPerToken: number
  strictTurnBarrier: boolean
}

export interface VirtualPouchSessionMetrics {
  sessionID: string
  phase: "idle" | "ingesting" | "draining" | "awaiting_tools" | "completed" | "interrupted"
  turnNumber: number
  ingestedTokens: number
  bufferedTokens: number
  emittedTokens: number
  currentTps: number
  targetTps: number
  upstreamDone: boolean
  activeToolCalls: number
  startedAt: number
  updatedAt: number
}

export interface VirtualPouchSnapshot {
  config: VirtualPouchConfig
  sessions: VirtualPouchSessionMetrics[]
  totalTurnsPaced: number
  totalTokensStreamed: number
  averageTps: number
}

export const { use: useDeepWiki, provider: DeepWikiProvider } = createSimpleContext({
  name: "DeepWiki",
  init: () => {
    const server = useServer()
    const serverSync = useServerSync()
    const platform = usePlatform()
    const layout = useLayout()
    const tabs = useTabs()
    const command = useCommand()

    const [open, setOpen] = createSignal(false)
    const [activeTab, setActiveTab] = createSignal<DeepWikiStudioTab>("wiki")
    const [activePageId, setActivePageId] = createSignal<string>("overview")
    const [doc, setDoc] = createSignal<DeepWikiDocument | undefined>(undefined)
    const [loading, setLoading] = createSignal(false)
    const [error, setError] = createSignal<string | undefined>(undefined)
    const [searchQuery, setSearchQuery] = createSignal("")
    const [searchHits, setSearchHits] = createSignal<DeepWikiSearchHit[]>([])
    const [exporting, setExporting] = createSignal(false)
    const [pouch, setPouch] = createSignal<VirtualPouchSnapshot | undefined>(undefined)
    const [savingPouch, setSavingPouch] = createSignal(false)

    const activeDirectory = createMemo(() => {
      const homeSel = layout.home.selection()?.directory
      const firstProj = server.projects.list()[0]?.worktree
      const syncProj = serverSync().data.project[0]?.worktree
      const syncDir = serverSync().data.path?.directory
      return homeSel || firstProj || syncProj || syncDir || ""
    })

    const requestStudio = async <T,>(
      endpoint: string,
      opts?: { method?: "GET" | "POST"; query?: Record<string, string>; body?: unknown },
    ): Promise<T> => {
      const conn = server.current
      if (!conn?.http?.url) {
        throw new Error("Sutradhar server is not connected yet.")
      }
      const base = conn.http.url.replace(/\/+$/, "")
      const url = new URL(`${base}${endpoint}`)
      const dir = activeDirectory()
      if (dir) url.searchParams.set("directory", dir)
      if (opts?.query) {
        for (const [k, v] of Object.entries(opts.query)) {
          if (v !== undefined && v !== "") url.searchParams.set(k, v)
        }
      }
      const headers: Record<string, string> = { Accept: "application/json" }
      if (opts?.body !== undefined) headers["Content-Type"] = "application/json"
      if (conn.http.username && conn.http.password) {
        headers.Authorization = `Basic ${btoa(`${conn.http.username}:${conn.http.password}`)}`
      }
      const fetcher = platform.fetch ?? globalThis.fetch
      const res = await fetcher(url.toString(), {
        method: opts?.method ?? "GET",
        headers,
        body: opts?.body !== undefined ? JSON.stringify(opts.body) : undefined,
      })
      if (!res.ok) {
        const text = await res.text().catch(() => res.statusText)
        throw new Error(text || `Studio request failed (${res.status})`)
      }
      return (await res.json()) as T
    }

    const loadWiki = async (forceRefresh = false) => {
      setLoading(true)
      setError(undefined)
      try {
        const data = await requestStudio<DeepWikiDocument>("/studio/wiki", {
          query: forceRefresh ? { refresh: "true" } : undefined,
        })
        setDoc(data)
        if (!data.pages.some((p) => p.id === activePageId())) {
          setActivePageId("overview")
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
      }
    }

    const loadPouchStatus = async () => {
      try {
        const snap = await requestStudio<VirtualPouchSnapshot>("/studio/pouch/status")
        setPouch(snap)
      } catch {
        // ignore transient polling errors
      }
    }

    const updatePouchConfig = async (patch: Partial<VirtualPouchConfig>) => {
      setSavingPouch(true)
      try {
        const res = await requestStudio<VirtualPouchConfig & { lockedForFree?: boolean }>("/studio/pouch/config", {
          method: "POST",
          body: patch,
        })
        await loadPouchStatus()
        if (res?.lockedForFree) {
          showToast({
            title: "Pro Required to Configure Virtual Pouch",
            description: "Free accounts always use steady paced Virtual Pouch streaming. Upgrade to Pro to customize.",
          })
          return
        }
        showToast({
          title: "Virtual Streaming Pouch Updated",
          description:
            patch.mode === "bypass" || patch.enabled === false
              ? "Virtual pouch pacing bypassed."
              : "25–30 TPS Virtual Streaming Middleman settings applied.",
        })
      } catch (err) {
        showToast({
          variant: "error",
          title: "Could not update Virtual Pouch",
          description: err instanceof Error ? err.message : String(err),
        })
      } finally {
        setSavingPouch(false)
      }
    }

    const runSearch = async (query: string) => {
      setSearchQuery(query)
      const clean = query.trim()
      if (!clean) {
        setSearchHits([])
        return
      }
      try {
        const res = await requestStudio<{ query: string; hits: DeepWikiSearchHit[] }>("/studio/wiki/search", {
          query: { q: clean },
        })
        if (searchQuery().trim() === clean) {
          setSearchHits(res.hits ?? [])
        }
      } catch {
        setSearchHits([])
      }
    }

    const exportWiki = async () => {
      setExporting(true)
      try {
        const result = await requestStudio<{ outputDir: string; files: string[] }>("/studio/wiki/export", {
          method: "POST",
        })
        showToast({
          title: "Deep Wiki Exported",
          description: `Wrote ${result.files.length} Markdown files to ${result.outputDir}`,
        })
      } catch (err) {
        showToast({
          variant: "error",
          title: "Deep Wiki Export Failed",
          description: err instanceof Error ? err.message : String(err),
        })
      } finally {
        setExporting(false)
      }
    }

    const askAboutPage = (page: DeepWikiPage) => {
      const dir = activeDirectory()
      if (!dir) return
      const promptText = [
        `Using the Deep Wiki context for **${page.title}** (\`${page.slug}\`):`,
        page.summary,
        page.keyExports.length > 0 ? `Key symbols: ${page.keyExports.slice(0, 10).join(", ")}.` : "",
        `Walk me through how this subsystem works end-to-end, highlight any architectural risks or edge cases, and suggest concrete improvements.`,
      ]
        .filter(Boolean)
        .join("\n\n")
      setOpen(false)
      void tabs.newDraft({ server: server.key, directory: dir }, promptText)
    }

    const openStudio = (tab: DeepWikiStudioTab = "wiki", pageId?: string) => {
      setActiveTab(tab)
      if (pageId) setActivePageId(pageId)
      setOpen(true)
      if (!doc()) void loadWiki(false)
      void loadPouchStatus()
    }

    const toggle = () => {
      if (open()) setOpen(false)
      else openStudio(activeTab())
    }

    // Reload wiki if active workspace directory changes while open
    createEffect(() => {
      const dir = activeDirectory()
      if (!open() || !dir) return
      const current = doc()
      if (!current || current.rootDirectory.toLowerCase() !== dir.toLowerCase()) {
        void loadWiki(false)
      }
    })

    // Poll Virtual Pouch telemetry smoothly while Studio is open on the Pouch tab,
    // and lightly every 2.5s in background so titlebar live TPS pill updates during streaming.
    createEffect(() => {
      if (!server.current?.http?.url) return
      const fastPoll = open() && activeTab() === "pouch"
      const intervalMs = fastPoll ? 650 : 2800
      void loadPouchStatus()
      const timer = setInterval(() => {
        void loadPouchStatus()
      }, intervalMs)
      onCleanup(() => clearInterval(timer))
    })

    command.register("deep-wiki-studio", () => [
      {
        id: "deepwiki.toggle",
        title: "Open Deep Wiki & Architecture Studio",
        description: "Browse auto-generated workspace architecture docs, dependency graph, and codebase health",
        category: "Deep Wiki",
        keybind: "mod+shift+w",
        onSelect: () => openStudio("wiki"),
      },
      {
        id: "deepwiki.graph",
        title: "Deep Wiki: Architecture Dependency Graph",
        category: "Deep Wiki",
        onSelect: () => openStudio("graph"),
      },
      {
        id: "deepwiki.health",
        title: "Deep Wiki: Codebase Health & Complexity Pulse",
        category: "Deep Wiki",
        onSelect: () => openStudio("health"),
      },
      {
        id: "pouch.inspector",
        title: "Virtual Streaming Middleman — Pouch Inspector (25–30 TPS)",
        category: "Streaming",
        onSelect: () => openStudio("pouch"),
      },
    ])

    const activeStreamingSession = createMemo(() =>
      pouch()?.sessions.find((s) => s.phase === "ingesting" || s.phase === "draining" || s.phase === "awaiting_tools"),
    )

    return {
      open,
      setOpen,
      toggle,
      openStudio,
      activeTab,
      setActiveTab,
      activePageId,
      setActivePageId,
      doc,
      loading,
      error,
      loadWiki,
      searchQuery,
      searchHits,
      runSearch,
      exporting,
      exportWiki,
      askAboutPage,
      pouch,
      savingPouch,
      loadPouchStatus,
      updatePouchConfig,
      activeStreamingSession,
    }
  },
})
