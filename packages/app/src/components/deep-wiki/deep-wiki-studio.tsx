import { For, Match, Show, Switch, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import {
  useDeepWiki,
  type DeepWikiGraphNode,
  type DeepWikiPage,
  type DeepWikiStudioTab,
} from "@/context/deep-wiki"
import { useLayout } from "@/context/layout"
import { useSutradharEntitlement } from "@/context/entitlement"
import { usePlatform } from "@/context/platform"
import { openAdExternal } from "@/services/adviverse/client"
import { showToast } from "@/utils/toast"
import "./deep-wiki-studio.css"

const CATEGORY_COLORS: Record<DeepWikiGraphNode["category"], { fill: string; stroke: string; badge: string }> = {
  app: { fill: "#eff6ff", stroke: "#2563eb", badge: "#1d4ed8" },
  ui: { fill: "#f0f9ff", stroke: "#0284c7", badge: "#0369a1" },
  service: { fill: "#eef2ff", stroke: "#4f46e5", badge: "#4338ca" },
  core: { fill: "#ecfdf5", stroke: "#059669", badge: "#047857" },
  package: { fill: "#f5f3ff", stroke: "#7c3aed", badge: "#6d28d9" },
  config: { fill: "#f8fafc", stroke: "#64748b", badge: "#475569" },
  module: { fill: "#f0f9ff", stroke: "#0ea5e9", badge: "#0284c7" },
}

export function DeepWikiStudio() {
  const wiki = useDeepWiki()
  const layout = useLayout()

  const activePage = createMemo<DeepWikiPage | undefined>(() => {
    const doc = wiki.doc()
    if (!doc) return undefined
    return doc.pages.find((p) => p.id === wiki.activePageId()) ?? doc.pages[0]
  })

  const corePages = createMemo(() => (wiki.doc()?.pages ?? []).filter((p) => p.category !== "module"))
  const modulePages = createMemo(() => (wiki.doc()?.pages ?? []).filter((p) => p.category === "module"))

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && wiki.open()) {
      e.preventDefault()
      wiki.setOpen(false)
    }
  }

  onMount(() => window.addEventListener("keydown", handleKeyDown))
  onCleanup(() => window.removeEventListener("keydown", handleKeyDown))

  const copyText = (value: string, label: string) => {
    void navigator.clipboard?.writeText(value)
    showToast({ title: `Copied ${label}` })
  }

  const jumpToModuleById = (modId: string) => {
    const doc = wiki.doc()
    if (!doc) return
    const node = doc.graph.nodes.find((n) => n.id === modId)
    if (node) {
      wiki.setActiveTab("wiki")
      wiki.setActivePageId(node.slug)
    }
  }

  const tabs: Array<{ id: DeepWikiStudioTab; label: string }> = [
    { id: "wiki", label: "Deep Wiki" },
    { id: "graph", label: "Architecture Graph" },
    { id: "health", label: "Health Pulse" },
    { id: "pouch", label: "Virtual Pouch · 25–30 TPS" },
  ]

  return (
    <Show when={wiki.open()}>
      <div
        class="deep-wiki-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="Sutradhar Deep Wiki Studio"
        onClick={(e) => {
          if (e.target === e.currentTarget) wiki.setOpen(false)
        }}
      >
        <div class="deep-wiki-modal">
          {/* macOS Studio Header */}
          <header class="deep-wiki-header">
            <div class="deep-wiki-header-left">
              <div class="deep-wiki-brand-icon" aria-hidden="true">
                <svg width="17" height="17" viewBox="0 0 20 20" fill="none">
                  <path
                    d="M3.5 5.2C3.5 4.26 4.26 3.5 5.2 3.5H8.2C9.14 3.5 10 4.26 10 5.2V16.2C10 15.4 9.2 14.8 8.2 14.8H5.2C4.26 14.8 3.5 14.04 3.5 13.1V5.2Z"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linejoin="round"
                  />
                  <path
                    d="M16.5 5.2C16.5 4.26 15.74 3.5 14.8 3.5H11.8C10.86 3.5 10 4.26 10 5.2V16.2C10 15.4 10.8 14.8 11.8 14.8H14.8C15.74 14.8 16.5 14.04 16.5 13.1V5.2Z"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linejoin="round"
                  />
                </svg>
              </div>
              <div class="deep-wiki-brand-meta">
                <div class="deep-wiki-title-row">
                  <h2>{wiki.doc()?.projectName ?? "Deep Wiki Studio"}</h2>
                  <Show when={wiki.doc()}>
                    {(d) => (
                      <span class="deep-wiki-meta-pill">
                        {d().totalFiles.toLocaleString()} files · {d().totalLines.toLocaleString()} LOC · {d().scanDurationMs}ms
                      </span>
                    )}
                  </Show>
                </div>
                <p class="deep-wiki-subtitle">
                  Auto-synthesized codebase intelligence, dependency graph, health pulse &amp; 25–30 TPS Virtual Pouch
                </p>
              </div>
            </div>

            <div class="deep-wiki-segmented" role="tablist" aria-label="Deep Wiki Studio sections">
              <For each={tabs}>
                {(tab) => (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={wiki.activeTab() === tab.id}
                    class="deep-wiki-seg-btn"
                    data-active={wiki.activeTab() === tab.id ? "true" : "false"}
                    onClick={() => wiki.setActiveTab(tab.id)}
                  >
                    <span>{tab.label}</span>
                    <Show when={tab.id === "pouch" && wiki.activeStreamingSession()}>
                      <span class="deep-wiki-live-dot" aria-hidden="true" />
                    </Show>
                  </button>
                )}
              </For>
            </div>

            <div class="deep-wiki-header-actions">
              <button
                type="button"
                class="deep-wiki-action-btn"
                disabled={wiki.loading()}
                onClick={() => void wiki.loadWiki(true)}
                title="Re-scan workspace and rebuild Deep Wiki"
              >
                {wiki.loading() ? "Indexing…" : "Refresh"}
              </button>
              <button
                type="button"
                class="deep-wiki-action-btn"
                disabled={wiki.exporting() || !wiki.doc()}
                onClick={() => void wiki.exportWiki()}
                title="Export full Markdown Deep Wiki into .sutradhar/deep-wiki"
              >
                {wiki.exporting() ? "Exporting…" : "Export .md"}
              </button>
              <button
                type="button"
                class="deep-wiki-close-btn"
                aria-label="Close Deep Wiki Studio"
                onClick={() => wiki.setOpen(false)}
              >
                ✕
              </button>
            </div>
          </header>

          {/* Studio Content Body */}
          <div class="deep-wiki-body">
            <Switch>
              <Match when={wiki.activeTab() === "pouch"}>
                <VirtualPouchControlDeck />
              </Match>

              <Match when={wiki.loading() && !wiki.doc()}>
                <div class="deep-wiki-state">
                  <div class="deep-wiki-spinner" />
                  <div class="deep-wiki-state-title">Synthesizing Deep Wiki…</div>
                  <p>Scanning workspace modules, exported symbols, routes, and dependency edges.</p>
                </div>
              </Match>

              <Match when={wiki.error() && !wiki.doc()}>
                <div class="deep-wiki-state">
                  <div class="deep-wiki-state-title">Could not build Deep Wiki</div>
                  <p>{wiki.error()}</p>
                  <button type="button" class="deep-wiki-primary-btn" onClick={() => void wiki.loadWiki(true)}>
                    Retry Index
                  </button>
                </div>
              </Match>

              <Match when={wiki.activeTab() === "graph" && wiki.doc()}>
                {(doc) => (
                  <ArchitectureGraphCanvas
                    nodes={doc().graph.nodes}
                    edges={doc().graph.edges}
                    onOpenModule={(slug) => {
                      wiki.setActivePageId(slug)
                      wiki.setActiveTab("wiki")
                    }}
                  />
                )}
              </Match>

              <Match when={wiki.activeTab() === "health" && wiki.doc()}>
                {(doc) => <CodebaseHealthPulseView doc={doc()} onCopy={copyText} />}
              </Match>

              <Match when={wiki.activeTab() === "wiki" && wiki.doc()}>
                <div class="deep-wiki-reader-layout">
                  {/* Left Wiki Navigation & Search */}
                  <aside class="deep-wiki-toc">
                    <div class="deep-wiki-search-box">
                      <input
                        type="search"
                        value={wiki.searchQuery()}
                        onInput={(e) => void wiki.runSearch(e.currentTarget.value)}
                        placeholder="Search pages, symbols, files…"
                        class="deep-wiki-search-input"
                      />
                    </div>

                    <Show
                      when={wiki.searchQuery().trim().length === 0}
                      fallback={
                        <div class="deep-wiki-search-results">
                          <div class="deep-wiki-toc-label">
                            Search Matches ({wiki.searchHits().length})
                          </div>
                          <For
                            each={wiki.searchHits()}
                            fallback={<div class="deep-wiki-empty-note">No matches found.</div>}
                          >
                            {(hit) => (
                              <button
                                type="button"
                                class="deep-wiki-hit-card"
                                onClick={() => {
                                  wiki.setActivePageId(hit.pageId)
                                  void wiki.runSearch("")
                                }}
                              >
                                <div class="deep-wiki-hit-head">
                                  <span class="deep-wiki-hit-badge">{hit.matchType}</span>
                                  <span class="deep-wiki-hit-title">{hit.title}</span>
                                </div>
                                <div class="deep-wiki-hit-snippet">{hit.snippet}</div>
                              </button>
                            )}
                          </For>
                        </div>
                      }
                    >
                      <div class="deep-wiki-toc-scroll">
                        <div class="deep-wiki-toc-label">Architecture Guides</div>
                        <For each={corePages()}>
                          {(page) => (
                            <button
                              type="button"
                              class="deep-wiki-toc-item"
                              data-active={wiki.activePageId() === page.id ? "true" : "false"}
                              onClick={() => wiki.setActivePageId(page.id)}
                            >
                              <span class="deep-wiki-toc-name">{page.title}</span>
                            </button>
                          )}
                        </For>

                        <div class="deep-wiki-toc-label" style={{ "margin-top": "14px" }}>
                          Subsystems &amp; Modules ({modulePages().length})
                        </div>
                        <For each={modulePages()}>
                          {(page) => (
                            <button
                              type="button"
                              class="deep-wiki-toc-item"
                              data-active={wiki.activePageId() === page.id ? "true" : "false"}
                              onClick={() => wiki.setActivePageId(page.id)}
                            >
                              <span class="deep-wiki-toc-name">{page.title}</span>
                              <span class="deep-wiki-toc-count">{page.fileCount}</span>
                            </button>
                          )}
                        </For>
                      </div>
                    </Show>
                  </aside>

                  {/* Center Wiki Article Pane */}
                  <article class="deep-wiki-article">
                    <Show when={activePage()}>
                      {(page) => (
                        <>
                          <div class="deep-wiki-article-hero">
                            <div class="deep-wiki-article-meta">
                              <span class="deep-wiki-cat-badge">{page().category}</span>
                              <span>{page().fileCount.toLocaleString()} files</span>
                              <Show when={page().lineCount > 0}>
                                <span>· {page().lineCount.toLocaleString()} lines</span>
                              </Show>
                            </div>
                            <h1>{page().title}</h1>
                            <p class="deep-wiki-article-summary">{page().summary}</p>
                            <div class="deep-wiki-hero-actions">
                              <button
                                type="button"
                                class="deep-wiki-primary-btn"
                                onClick={() => wiki.askAboutPage(page())}
                              >
                                Ask Sutradhar about this page →
                              </button>
                              <button
                                type="button"
                                class="deep-wiki-action-btn"
                                onClick={() => copyText(page().markdown, "Wiki Markdown")}
                              >
                                Copy Markdown
                              </button>
                            </div>
                          </div>

                          {/* Dependency Cross-Links */}
                          <Show when={page().dependsOn.length > 0 || page().usedBy.length > 0}>
                            <div class="deep-wiki-relations">
                              <Show when={page().dependsOn.length > 0}>
                                <div class="deep-wiki-rel-group">
                                  <span class="deep-wiki-rel-label">Depends On</span>
                                  <div class="deep-wiki-chip-row">
                                    <For each={page().dependsOn}>
                                      {(dep) => (
                                        <button
                                          type="button"
                                          class="deep-wiki-link-chip"
                                          onClick={() => jumpToModuleById(dep)}
                                        >
                                          → {dep}
                                        </button>
                                      )}
                                    </For>
                                  </div>
                                </div>
                              </Show>
                              <Show when={page().usedBy.length > 0}>
                                <div class="deep-wiki-rel-group">
                                  <span class="deep-wiki-rel-label">Used By</span>
                                  <div class="deep-wiki-chip-row">
                                    <For each={page().usedBy}>
                                      {(caller) => (
                                        <button
                                          type="button"
                                          class="deep-wiki-link-chip deep-wiki-link-chip--in"
                                          onClick={() => jumpToModuleById(caller)}
                                        >
                                          ← {caller}
                                        </button>
                                      )}
                                    </For>
                                  </div>
                                </div>
                              </Show>
                            </div>
                          </Show>

                          {/* Key Exported Symbols */}
                          <Show when={page().keyExports.length > 0}>
                            <section class="deep-wiki-section">
                              <h3>Key Exported Symbols</h3>
                              <div class="deep-wiki-chip-row">
                                <For each={page().keyExports}>
                                  {(sym) => (
                                    <button
                                      type="button"
                                      class="deep-wiki-symbol-chip"
                                      onClick={() => copyText(sym, `symbol ${sym}`)}
                                      title="Click to copy symbol name"
                                    >
                                      {sym}
                                    </button>
                                  )}
                                </For>
                              </div>
                            </section>
                          </Show>

                          {/* Mermaid Blueprint */}
                          <Show when={page().mermaid}>
                            {(diagram) => (
                              <section class="deep-wiki-section">
                                <div class="deep-wiki-section-head">
                                  <h3>Architecture Blueprint (Mermaid)</h3>
                                  <div class="flex items-center gap-2">
                                    <button
                                      type="button"
                                      class="deep-wiki-mini-btn"
                                      onClick={() => wiki.setActiveTab("graph")}
                                    >
                                      Open Interactive Graph
                                    </button>
                                    <button
                                      type="button"
                                      class="deep-wiki-mini-btn"
                                      onClick={() => copyText(diagram(), "Mermaid diagram")}
                                    >
                                      Copy Mermaid
                                    </button>
                                  </div>
                                </div>
                                <pre class="deep-wiki-code-block">
                                  <code>{diagram()}</code>
                                </pre>
                              </section>
                            )}
                          </Show>

                          {/* Primary Source Files Table */}
                          <Show when={page().files.length > 0}>
                            <section class="deep-wiki-section">
                              <h3>Indexed Source Files</h3>
                              <div class="deep-wiki-files-table">
                                <For each={page().files}>
                                  {(file) => (
                                    <div class="deep-wiki-file-row">
                                      <div class="deep-wiki-file-main">
                                        <span class="deep-wiki-file-path">{file.path}</span>
                                        <Show when={file.exports.length > 0}>
                                          <span class="deep-wiki-file-exports">
                                            {file.exports.slice(0, 4).join(" · ")}
                                          </span>
                                        </Show>
                                      </div>
                                      <div class="deep-wiki-file-stats">
                                        <span class="deep-wiki-lang-tag">{file.language}</span>
                                        <span class="deep-wiki-loc">{file.lines} LOC</span>
                                        <button
                                          type="button"
                                          class="deep-wiki-mini-btn"
                                          onClick={() => {
                                            copyText(file.path, "file path")
                                            if (!layout.appMode.isIde()) layout.appMode.set("ide")
                                          }}
                                          title="Copy path & switch to IDE"
                                        >
                                          Locate
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </For>
                              </div>
                            </section>
                          </Show>

                          {/* Synthesized Markdown Document */}
                          <section class="deep-wiki-section">
                            <h3>Full Synthesized Reference</h3>
                            <pre class="deep-wiki-markdown-pre">{page().markdown}</pre>
                          </section>
                        </>
                      )}
                    </Show>
                  </article>
                </div>
              </Match>
            </Switch>
          </div>
        </div>
      </div>
    </Show>
  )
}

function ArchitectureGraphCanvas(props: {
  nodes: DeepWikiGraphNode[]
  edges: Array<{ source: string; target: string; weight: number }>
  onOpenModule: (slug: string) => void
}) {
  const [hoveredId, setHoveredId] = createSignal<string | undefined>(undefined)
  const [selectedId, setSelectedId] = createSignal<string | undefined>(props.nodes[0]?.id)

  const layoutData = createMemo(() => {
    const visible = props.nodes.slice(0, 18)
    const width = 980
    const height = 560
    const cx = width / 2
    const cy = height / 2
    const rx = 360
    const ry = 210

    const positions = new Map<string, { x: number; y: number; node: DeepWikiGraphNode }>()
    visible.forEach((node, idx) => {
      const angle = (idx / Math.max(1, visible.length)) * Math.PI * 2 - Math.PI / 2
      const ring = idx % 2 === 0 ? 1 : 0.72
      positions.set(node.id, {
        x: cx + Math.cos(angle) * rx * ring,
        y: cy + Math.sin(angle) * ry * ring,
        node,
      })
    })

    const edges = props.edges.filter((e) => positions.has(e.source) && positions.has(e.target))
    return { width, height, positions, nodes: visible, edges }
  })

  const focusId = () => hoveredId() ?? selectedId()

  const isConnected = (nodeId: string) => {
    const target = focusId()
    if (!target) return true
    if (nodeId === target) return true
    return layoutData().edges.some(
      (e) => (e.source === target && e.target === nodeId) || (e.target === target && e.source === nodeId),
    )
  }

  const selectedNode = createMemo(() => props.nodes.find((n) => n.id === selectedId()) ?? props.nodes[0])

  return (
    <div class="deep-wiki-graph-wrap">
      <div class="deep-wiki-graph-stage">
        <svg viewBox={`0 0 ${layoutData().width} ${layoutData().height}`} class="deep-wiki-graph-svg">
          <defs>
            <marker id="dw-arrow" markerWidth="8" markerHeight="8" refX="7" refY="3.5" orient="auto">
              <path d="M0,0 L7,3.5 L0,7 Z" fill="#3b82f6" />
            </marker>
          </defs>

          {/* Dependency Edges */}
          <For each={layoutData().edges}>
            {(edge) => {
              const from = () => layoutData().positions.get(edge.source)!
              const to = () => layoutData().positions.get(edge.target)!
              const highlighted = () => {
                const f = focusId()
                return !f || edge.source === f || edge.target === f
              }
              return (
                <line
                  x1={from().x}
                  y1={from().y}
                  x2={to().x}
                  y2={to().y}
                  stroke={highlighted() ? "#2563eb" : "#cbd5e1"}
                  stroke-width={highlighted() ? Math.min(3.2, 1.2 + Math.log2(edge.weight + 1) * 0.7) : 1}
                  stroke-opacity={highlighted() ? 0.72 : 0.25}
                  stroke-dasharray={highlighted() && focusId() ? "5 4" : undefined}
                  marker-end={highlighted() ? "url(#dw-arrow)" : undefined}
                />
              )
            }}
          </For>

          {/* Module Nodes */}
          <For each={layoutData().nodes}>
            {(node) => {
              const pos = () => layoutData().positions.get(node.id)!
              const palette = CATEGORY_COLORS[node.category]
              const active = () => selectedId() === node.id || hoveredId() === node.id
              const dimmed = () => !isConnected(node.id)
              return (
                <g
                  transform={`translate(${pos().x}, ${pos().y})`}
                  class="deep-wiki-graph-node"
                  style={{ opacity: dimmed() ? 0.28 : 1 }}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(undefined)}
                  onClick={() => setSelectedId(node.id)}
                  onDblClick={() => props.onOpenModule(node.slug)}
                >
                  <rect
                    x="-78"
                    y="-24"
                    width="156"
                    height="48"
                    rx="13"
                    fill={palette.fill}
                    stroke={active() ? "#1d4ed8" : palette.stroke}
                    stroke-width={active() ? 2.2 : 1.3}
                  />
                  <text y="-3" text-anchor="middle" fill="#0f294a" font-size="11.5" font-weight="650">
                    {node.label.length > 20 ? `${node.label.slice(0, 19)}…` : node.label}
                  </text>
                  <text y="13" text-anchor="middle" fill="#476681" font-size="10">
                    {node.fileCount} files · {node.lineCount.toLocaleString()} LOC
                  </text>
                </g>
              )
            }}
          </For>
        </svg>

        <Show when={selectedNode()}>
          {(node) => (
            <div class="deep-wiki-graph-inspector">
              <div class="deep-wiki-article-meta">
                <span class="deep-wiki-cat-badge">{node().category}</span>
                <span>{node().fileCount} files</span>
                <span>· {node().exportCount} exports</span>
              </div>
              <h4>{node().label}</h4>
              <p>{node().description}</p>
              <button
                type="button"
                class="deep-wiki-primary-btn"
                onClick={() => props.onOpenModule(node().slug)}
              >
                Open Module Deep Wiki →
              </button>
            </div>
          )}
        </Show>
      </div>
    </div>
  )
}

function CodebaseHealthPulseView(props: {
  doc: ReturnType<ReturnType<typeof useDeepWiki>["doc"]> & {}
  onCopy: (value: string, label: string) => void
}) {
  const h = () => props.doc.health
  const maxHotspotLines = createMemo(() => Math.max(1, h().hotspots[0]?.lines ?? 1))

  return (
    <div class="deep-wiki-health-wrap">
      {/* KPI Cards */}
      <div class="deep-wiki-kpi-grid">
        <div class="deep-wiki-kpi-card">
          <span class="deep-wiki-kpi-label">Indexed Source Files</span>
          <strong>{h().totalFiles.toLocaleString()}</strong>
          <span class="deep-wiki-kpi-sub">{props.doc.graph.nodes.length} mapped subsystems</span>
        </div>
        <div class="deep-wiki-kpi-card">
          <span class="deep-wiki-kpi-label">Total Lines of Code</span>
          <strong>{h().totalLines.toLocaleString()}</strong>
          <span class="deep-wiki-kpi-sub">{h().languages[0]?.language ?? "Multi-language"} primary</span>
        </div>
        <div class="deep-wiki-kpi-card">
          <span class="deep-wiki-kpi-label">Test Suites Detected</span>
          <strong>{h().testFiles}</strong>
          <span class="deep-wiki-kpi-sub">{h().testRatioPercent}% test-to-source ratio</span>
        </div>
        <div class="deep-wiki-kpi-card">
          <span class="deep-wiki-kpi-label">TODO / FIXME Radar</span>
          <strong>{h().todos.length}</strong>
          <span class="deep-wiki-kpi-sub">Active markers tracked</span>
        </div>
      </div>

      {/* Language Bar */}
      <section class="deep-wiki-section">
        <h3>Language Distribution</h3>
        <div class="deep-wiki-lang-bar">
          <For each={h().languages.slice(0, 8)}>
            {(lang) => (
              <div
                style={{ width: `${Math.max(2, lang.percent)}%`, background: lang.color }}
                title={`${lang.language}: ${lang.percent}% (${lang.lines.toLocaleString()} LOC)`}
              />
            )}
          </For>
        </div>
        <div class="deep-wiki-chip-row" style={{ "margin-top": "10px" }}>
          <For each={h().languages.slice(0, 8)}>
            {(lang) => (
              <span class="deep-wiki-lang-pill">
                <i style={{ background: lang.color }} />
                <strong>{lang.language}</strong>
                <span>{lang.percent}%</span>
              </span>
            )}
          </For>
        </div>
      </section>

      {/* Tech Stack */}
      <Show when={h().techStack.length > 0}>
        <section class="deep-wiki-section">
          <h3>Detected Tech Stack</h3>
          <div class="deep-wiki-chip-row">
            <For each={h().techStack}>{(tech) => <span class="deep-wiki-stack-badge">{tech}</span>}</For>
          </div>
        </section>
      </Show>

      <div class="deep-wiki-health-columns">
        {/* Hotspots */}
        <section class="deep-wiki-section">
          <h3>Largest Complexity Hotspots</h3>
          <div class="deep-wiki-hotspots">
            <For each={h().hotspots}>
              {(spot) => (
                <div class="deep-wiki-hotspot-row">
                  <div class="deep-wiki-hotspot-top">
                    <span class="deep-wiki-file-path">{spot.path}</span>
                    <span class="deep-wiki-loc">{spot.lines.toLocaleString()} LOC</span>
                  </div>
                  <div class="deep-wiki-hotspot-track">
                    <div
                      class="deep-wiki-hotspot-fill"
                      style={{ width: `${Math.max(6, Math.round((spot.lines / maxHotspotLines()) * 100))}%` }}
                    />
                  </div>
                </div>
              )}
            </For>
          </div>
        </section>

        {/* TODO Radar */}
        <section class="deep-wiki-section">
          <h3>Live TODO / FIXME / HACK Radar</h3>
          <div class="deep-wiki-todo-list">
            <For
              each={h().todos.slice(0, 24)}
              fallback={<div class="deep-wiki-empty-note">Clean codebase — no TODO or FIXME markers detected.</div>}
            >
              {(todo) => (
                <button
                  type="button"
                  class="deep-wiki-todo-row"
                  onClick={() => props.onCopy(`${todo.file}:${todo.line}`, "TODO location")}
                >
                  <span class="deep-wiki-todo-tag" data-tag={todo.tag}>
                    {todo.tag}
                  </span>
                  <div class="deep-wiki-todo-copy">
                    <div class="deep-wiki-todo-text">{todo.text}</div>
                    <div class="deep-wiki-todo-loc">
                      {todo.file}:{todo.line}
                    </div>
                  </div>
                </button>
              )}
            </For>
          </div>
        </section>
      </div>
    </div>
  )
}

function VirtualPouchControlDeck() {
  const wiki = useDeepWiki()
  const entitlement = useSutradharEntitlement()
  const platform = usePlatform()
  const isPro = () => entitlement.isPro()
  const snap = () => wiki.pouch()
  const cfg = () => {
    if (!isPro()) {
      return {
        enabled: true,
        mode: "pouch_25_30" as const,
        minTps: 25,
        maxTps: 30,
        targetTps: 27.5,
        charsPerToken: 4,
        strictTurnBarrier: true,
      }
    }
    return (
      snap()?.config ?? {
        enabled: true,
        mode: "pouch_25_30" as const,
        minTps: 25,
        maxTps: 30,
        targetTps: 27.5,
        charsPerToken: 4,
        strictTurnBarrier: true,
      }
    )
  }
  const liveSession = () => wiki.activeStreamingSession() ?? snap()?.sessions[0]

  const stages = [
    { id: "ingesting", label: "1. API Call → Virtual Pouch", sub: "Fast upstream capture" },
    { id: "draining", label: "2. Pouch Drain (25–30 TPS)", sub: "Steady token cadence" },
    { id: "awaiting_tools", label: "3. Tool Execution Barrier", sub: "All tools complete" },
    { id: "completed", label: "4. Next API Call Loop", sub: "Cycle repeats cleanly" },
  ]

  return (
    <div class="deep-wiki-pouch-wrap">
      {/* Pipeline Visualizer */}
      <section class="deep-wiki-section">
        <div class="deep-wiki-section-head">
          <h3>Full-Suite Virtual Streaming Middleman Pipeline</h3>
          <span class="deep-wiki-meta-pill">
            {cfg().enabled && cfg().mode !== "bypass"
              ? `Active · ${cfg().minTps}–${cfg().maxTps} TPS`
              : "Bypassed"}
          </span>
        </div>
        <div class="deep-wiki-pipeline-grid">
          <For each={stages}>
            {(st) => (
              <div
                class="deep-wiki-pipeline-step"
                data-active={liveSession()?.phase === st.id ? "true" : "false"}
              >
                <div class="deep-wiki-pipeline-title">{st.label}</div>
                <div class="deep-wiki-pipeline-sub">{st.sub}</div>
              </div>
            )}
          </For>
        </div>
      </section>

      {/* Live KPIs */}
      <div class="deep-wiki-kpi-grid">
        <div class="deep-wiki-kpi-card">
          <span class="deep-wiki-kpi-label">Pouch Target Band</span>
          <strong>
            {cfg().minTps}–{cfg().maxTps} TPS
          </strong>
          <span class="deep-wiki-kpi-sub">Center: {cfg().targetTps} tokens/sec</span>
        </div>
        <div class="deep-wiki-kpi-card">
          <span class="deep-wiki-kpi-label">Live Stream Speed</span>
          <strong>{liveSession()?.currentTps ?? snap()?.averageTps ?? cfg().targetTps} TPS</strong>
          <span class="deep-wiki-kpi-sub">Phase: {liveSession()?.phase ?? "idle"}</span>
        </div>
        <div class="deep-wiki-kpi-card">
          <span class="deep-wiki-kpi-label">Virtual Pouch Buffer</span>
          <strong>{liveSession()?.bufferedTokens ?? 0} tok</strong>
          <span class="deep-wiki-kpi-sub">Emitted: {liveSession()?.emittedTokens ?? 0} tok</span>
        </div>
        <div class="deep-wiki-kpi-card">
          <span class="deep-wiki-kpi-label">Paced API Turns</span>
          <strong>{snap()?.totalTurnsPaced ?? 0}</strong>
          <span class="deep-wiki-kpi-sub">{(snap()?.totalTokensStreamed ?? 0).toLocaleString()} total tokens</span>
        </div>
      </div>

      {/* Controls */}
      <section class="deep-wiki-section">
        <div class="deep-wiki-section-head">
          <h3>Virtual Pouch Mode &amp; Cadence Controls</h3>
          <Show when={!isPro()}>
            <span class="deep-wiki-meta-pill">Locked on Free Plan</span>
          </Show>
        </div>
        <Show
          when={isPro()}
          fallback={
            <div class="deep-wiki-pouch-controls">
              <div class="deep-wiki-empty-note" style={{ display: "flex", "align-items": "center", "justify-content": "space-between", gap: "12px", "flex-wrap": "wrap" }}>
                <span>
                  <strong>Free Plan Pacing Locked:</strong> Free accounts always receive steady paced responses through
                  the Virtual Pouch. Upgrade to Sutradhar Pro to customize cadence or enable Direct Pass-Through.
                </span>
                <button
                  type="button"
                  class="deep-wiki-mode-pill"
                  data-active="true"
                  onClick={() =>
                    openAdExternal(
                      entitlement.state().upgradeUrl,
                      platform.openExternalDirect ?? platform.openExternal,
                    )
                  }
                >
                  Upgrade to Pro ↗
                </button>
              </div>
              <div class="deep-wiki-chip-row" style={{ opacity: 0.55, "pointer-events": "none" }}>
                <button type="button" class="deep-wiki-mode-pill" data-active="true" disabled>
                  25–30 TPS Pouch (Locked)
                </button>
                <button type="button" class="deep-wiki-mode-pill" data-active="false" disabled>
                  Custom Smooth Band (Pro)
                </button>
                <button type="button" class="deep-wiki-mode-pill" data-active="false" disabled>
                  Direct Pass-Through (Pro)
                </button>
              </div>
            </div>
          }
        >
          <div class="deep-wiki-pouch-controls">
            <div class="deep-wiki-chip-row">
              <button
                type="button"
                class="deep-wiki-mode-pill"
                data-active={cfg().enabled && cfg().mode === "pouch_25_30" ? "true" : "false"}
                disabled={wiki.savingPouch()}
                onClick={() =>
                  void wiki.updatePouchConfig({
                    enabled: true,
                    mode: "pouch_25_30",
                    minTps: 25,
                    maxTps: 30,
                    targetTps: 27.5,
                    strictTurnBarrier: true,
                  })
                }
              >
                25–30 TPS Pouch (Default)
              </button>
              <button
                type="button"
                class="deep-wiki-mode-pill"
                data-active={cfg().enabled && cfg().mode === "custom" ? "true" : "false"}
                disabled={wiki.savingPouch()}
                onClick={() =>
                  void wiki.updatePouchConfig({
                    enabled: true,
                    mode: "custom",
                    minTps: 20,
                    maxTps: 35,
                    targetTps: 28,
                  })
                }
              >
                Custom Smooth Band (20–35 TPS)
              </button>
              <button
                type="button"
                class="deep-wiki-mode-pill"
                data-active={!cfg().enabled || cfg().mode === "bypass" ? "true" : "false"}
                disabled={wiki.savingPouch()}
                onClick={() => void wiki.updatePouchConfig({ enabled: false, mode: "bypass" })}
              >
                Direct Pass-Through (Bypass)
              </button>
            </div>

            <label class="deep-wiki-toggle-row">
              <input
                type="checkbox"
                checked={cfg().strictTurnBarrier}
                disabled={wiki.savingPouch()}
                onChange={(e) => void wiki.updatePouchConfig({ strictTurnBarrier: e.currentTarget.checked })}
              />
              <span>
                <strong>Strict Drain &amp; Tool Completion Barrier</strong> — hold the next API call until the entire
                Virtual Pouch finishes streaming and all tool calls settle.
              </span>
            </label>
          </div>
        </Show>
      </section>

      {/* Active Session Streams */}
      <section class="deep-wiki-section">
        <h3>Recent &amp; Active Virtual Pouch Sessions</h3>
        <div class="deep-wiki-files-table">
          <For
            each={snap()?.sessions ?? []}
            fallback={
              <div class="deep-wiki-empty-note">
                Send a message in any chat or agent session to watch live Virtual Pouch buffering &amp; 25–30 TPS drain
                telemetry here.
              </div>
            }
          >
            {(s) => (
              <div class="deep-wiki-file-row">
                <div class="deep-wiki-file-main">
                  <span class="deep-wiki-file-path">
                    Session {s.sessionID.slice(0, 14)} · Turn #{s.turnNumber}
                  </span>
                  <span class="deep-wiki-file-exports">
                    Ingested {s.ingestedTokens} tok · Buffered {s.bufferedTokens} tok · Emitted {s.emittedTokens} tok ·
                    Tools active: {s.activeToolCalls}
                  </span>
                </div>
                <div class="deep-wiki-file-stats">
                  <span class="deep-wiki-lang-tag">{s.phase}</span>
                  <span class="deep-wiki-loc">{s.currentTps} TPS</span>
                </div>
              </div>
            )}
          </For>
        </div>
      </section>
    </div>
  )
}
