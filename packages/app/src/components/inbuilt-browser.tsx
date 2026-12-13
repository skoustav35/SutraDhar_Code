import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, untrack, type Component } from "solid-js"
import { useParams } from "@solidjs/router"
import { base64Decode } from "@sutradhar/core/util/encode"
import { Icon } from "@sutradhar/ui/icon"
import {
  useInbuiltBrowser,
  hostLabel,
  normalizeBrowserUrl,
  type BrowserTab,
  type BrowserViewportMode,
} from "@/context/inbuilt-browser"
import { useLayout } from "@/context/layout"
import { usePlatform } from "@/context/platform"
import { useServerSync } from "@/context/server-sync"
import { showToast } from "@/utils/toast"
import "./inbuilt-browser.css"

type ElectronWebviewElement = HTMLElement & {
  src: string
  loadURL?: (url: string) => Promise<void>
  goBack?: () => void
  goForward?: () => void
  reload?: () => void
  reloadIgnoringCache?: () => void
  stop?: () => void
  canGoBack?: () => boolean
  canGoForward?: () => boolean
  getURL?: () => string
  getTitle?: () => string
  getWebContentsId?: () => number
  setZoomFactor?: (factor: number) => void
  openDevTools?: () => void
  findInPage?: (text: string, options?: { forward?: boolean; findNext?: boolean }) => number
  stopFindInPage?: (action: "clearSelection" | "keepSelection" | "activateSelection") => void
}

type DetectedProfile = {
  id: string
  browserId: string
  browserName: string
  profileDir: string
  profileName: string
  accountEmail?: string
  profilePath: string
  hasBookmarks: boolean
  hasHistory: boolean
  executablePath?: string
}

type CookieRow = {
  name: string
  value: string
  domain: string
  path: string
  secure: boolean
  httpOnly: boolean
  sameSite: string
  expirationDate?: number
}

const INBUILT_PARTITION = "persist:sutradhar-browser"

const QUICK_DEV_PORTS = [
  { label: "Next / React", url: "http://localhost:3000" },
  { label: "Vite", url: "http://localhost:5173" },
  { label: "Sutradhar Dev", url: "http://localhost:5185" },
  { label: "Astro", url: "http://localhost:4321" },
  { label: "API / Python", url: "http://localhost:8000" },
  { label: "Server :8080", url: "http://localhost:8080" },
]

const QUICK_ACCOUNTS = [
  { label: "Google", url: "https://accounts.google.com" },
  { label: "GitHub", url: "https://github.com/login" },
  { label: "Vercel", url: "https://vercel.com/login" },
  { label: "Supabase", url: "https://supabase.com/dashboard" },
]

export const InbuiltBrowserPanel: Component = () => {
  const browser = useInbuiltBrowser()
  const layout = useLayout()
  const platform = usePlatform()
  const params = useParams()
  const serverSync = useServerSync()
  const isDesktop = () => platform.platform === "desktop"

  const dirSync = createMemo(() => {
    try {
      const fromParam = params.dir ? base64Decode(params.dir) : ""
      const fallbackDir = serverSync().data.path.directory || serverSync().data.project[0]?.worktree || ""
      const dir = fromParam || fallbackDir
      if (!dir) return undefined
      return serverSync().ensureDirSyncContext(dir)
    } catch {
      return undefined
    }
  })

  // Auto-close the left sidebar whenever the browser pane opens so the workspace stays spacious
  createEffect(
    on(
      () => browser.open(),
      (isOpen) => {
        if (isOpen) {
          layout.sidebar.close()
        }
      },
    ),
  )

  const [address, setAddress] = createSignal("")
  const [addressFocused, setAddressFocused] = createSignal(false)
  const [dragging, setDragging] = createSignal(false)
  const [panel, setPanel] = createSignal<"none" | "menu" | "history" | "storage" | "sync" | "devports">("none")
  const [historyQuery, setHistoryQuery] = createSignal("")
  const [mcpConnecting, setMcpConnecting] = createSignal(false)

  // Find in page
  const [findOpen, setFindOpen] = createSignal(false)
  const [findQuery, setFindQuery] = createSignal("")

  // Sync center state
  const [profiles, setProfiles] = createSignal<DetectedProfile[]>([])
  const [selectedProfileId, setSelectedProfileId] = createSignal("")
  const [cdpStatus, setCdpStatus] = createSignal<{ port: number; browser?: string } | null>(null)
  const [cdpPort, setCdpPort] = createSignal("9222")
  const [syncBusy, setSyncBusy] = createSignal(false)
  const [cookieImportText, setCookieImportText] = createSignal("")
  const [siteCookies, setSiteCookies] = createSignal<CookieRow[]>([])

  const webviews = new Map<string, ElectronWebviewElement>()

  const browserMcpStatus = createMemo(() => dirSync()?.data.mcp?.["browser-use"]?.status)
  const browserMcpConnected = createMemo(() => browserMcpStatus() === "connected")

  const toggleBrowserUseMcp = async () => {
    const activeSync = dirSync()
    if (!activeSync) {
      showToast({
        variant: "error",
        title: "Open a workspace first",
        description: "Open a project or chat session to connect browser-use MCP.",
      })
      return
    }
    if (mcpConnecting()) return
    setMcpConnecting(true)
    const wasConnected = browserMcpConnected()
    try {
      await activeSync.mcp.toggle("browser-use")
      showToast({
        variant: "success",
        title: wasConnected ? "browser-use MCP disconnected" : "browser-use MCP connected",
        description: wasConnected
          ? "Preconfigured browser-use MCP paused."
          : "Agent can now drive Chrome/Chromium with browser_exec & browser_screenshot.",
      })
    } catch (err) {
      showToast({
        variant: "error",
        title: "browser-use MCP",
        description: err instanceof Error ? err.message : "Could not toggle browser-use MCP.",
      })
    } finally {
      setMcpConnecting(false)
    }
  }

  createEffect(() => {
    const url = browser.activeTab().url
    if (!addressFocused()) {
      setAddress(url)
    }
  })

  const activeWebview = () => webviews.get(browser.activeTab().id)

  const navigateTo = (raw: string) => {
    const url = normalizeBrowserUrl(raw)
    const tab = browser.activeTab()
    browser.updateTab(tab.id, { url, title: hostLabel(url), loading: true })
    setAddress(url)
    const wv = webviews.get(tab.id)
    if (wv?.loadURL) {
      try {
        void wv.loadURL(url).catch(() => {
          wv.setAttribute("src", url)
        })
      } catch {
        wv.setAttribute("src", url)
      }
    } else if (wv) {
      wv.setAttribute("src", url)
    }
    setPanel("none")
  }

  const applyZoom = (delta: number | "reset") => {
    const tab = browser.activeTab()
    const next = delta === "reset" ? 1 : Math.max(0.5, Math.min(2, Math.round((tab.zoom + delta) * 10) / 10))
    browser.updateTab(tab.id, { zoom: next })
    try {
      activeWebview()?.setZoomFactor?.(next)
    } catch {
      // Applied once dom-ready fires
    }
  }

  const startResize = (event: PointerEvent) => {
    event.preventDefault()
    setDragging(true)
    const startX = event.clientX
    const startWidth = browser.width()
    const onMove = (moveEvent: PointerEvent) => {
      browser.setWidth(startWidth + (startX - moveEvent.clientX))
    }
    const onUp = () => {
      setDragging(false)
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
  }

  const filteredHistory = () => {
    const q = historyQuery().trim().toLowerCase()
    if (!q) return browser.history()
    return browser.history().filter(
      (item) => item.title.toLowerCase().includes(q) || item.url.toLowerCase().includes(q),
    )
  }

  const isLocalDev = () => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(browser.activeTab().url)
  const isSecure = () => browser.activeTab().url.startsWith("https://")

  const displayAddress = () => {
    if (addressFocused()) return address()
    const raw = browser.activeTab().url || ""
    try {
      const parsed = new URL(raw)
      const path = parsed.pathname === "/" ? "" : parsed.pathname
      return `${parsed.host}${path}`
    } catch {
      return raw
    }
  }

  const refreshSyncState = async () => {
    const [detected, cdp] = await Promise.all([
      platform.inbuiltBrowser?.detectProfiles?.().catch(() => []) ?? Promise.resolve([]),
      platform.inbuiltBrowser?.detectCdp?.().catch(() => null) ?? Promise.resolve(null),
    ])
    setProfiles(detected)
    if (!selectedProfileId() && detected[0]) setSelectedProfileId(detected[0].id)
    setCdpStatus(cdp ? { port: cdp.port, browser: cdp.browser } : null)
    if (cdp?.port) setCdpPort(String(cdp.port))
  }

  const refreshCookiesList = async () => {
    const list = await platform.inbuiltBrowser?.listCookies?.({ url: browser.activeTab().url }).catch(() => [])
    setSiteCookies(list ?? [])
    await browser.refreshCookies(browser.activeTab().url)
  }

  const handleImportProfile = async () => {
    const profile = profiles().find((p) => p.id === selectedProfileId()) ?? profiles()[0]
    if (!profile) {
      showToast({ variant: "error", title: "No browser profile found", description: "Install or open Chrome, Edge, or Brave first." })
      return
    }
    setSyncBusy(true)
    try {
      const data = await platform.inbuiltBrowser?.importProfile?.(profile.profilePath)
      const res = browser.mergeImportedData({
        bookmarks: data?.bookmarks ?? [],
        history: data?.history ?? [],
      })
      showToast({
        variant: "success",
        title: `Synced from ${profile.browserName}`,
        description: `Imported ${res.addedBookmarks} bookmarks and ${res.addedHistory} history entries.`,
      })
    } finally {
      setSyncBusy(false)
    }
  }

  const handleLaunchSyncBridge = async () => {
    const profile = profiles().find((p) => p.id === selectedProfileId()) ?? profiles()[0]
    const port = Number(cdpPort()) || 9222
    setSyncBusy(true)
    try {
      const res = await platform.inbuiltBrowser?.launchCdpSync?.({
        executablePath: profile?.executablePath,
        profileDir: profile?.profileDir,
        port,
      })
      showToast({
        variant: res?.ok ? "success" : "error",
        title: res?.ok ? "Sync bridge launched" : "Could not launch browser",
        description: res?.message ?? "Start Chrome/Edge with --remote-debugging-port=9222.",
      })
      setTimeout(() => void refreshSyncState(), 1800)
    } finally {
      setSyncBusy(false)
    }
  }

  const handleSyncCdpCookies = async () => {
    const port = Number(cdpPort()) || 9222
    setSyncBusy(true)
    try {
      const res = await platform.inbuiltBrowser?.syncCdpCookies?.(port)
      if (res?.ok) {
        await refreshCookiesList()
        activeWebview()?.reload?.()
        showToast({
          variant: "success",
          title: `Synced ${res.imported} cookies`,
          description: res.googleAccountsDetected
            ? "Active sessions including Google accounts imported."
            : `Imported cookies from ${res.browser || "browser"}.`,
        })
      } else {
        showToast({
          variant: "error",
          title: "Cookie sync bridge not ready",
          description: res?.error ?? "Click 'Launch Sync Bridge' first.",
        })
      }
    } finally {
      setSyncBusy(false)
    }
  }

  const handleImportCookieText = async () => {
    const raw = cookieImportText().trim()
    if (!raw) return
    setSyncBusy(true)
    try {
      const res = await platform.inbuiltBrowser?.importCookiesText?.(raw)
      setCookieImportText("")
      await refreshCookiesList()
      activeWebview()?.reload?.()
      showToast({
        variant: "success",
        title: "Cookies imported",
        description: `Imported ${res?.imported ?? 0} cookies (${res?.skipped ?? 0} skipped).`,
      })
    } catch (err) {
      showToast({
        variant: "error",
        title: "Invalid cookie payload",
        description: err instanceof Error ? err.message : "Provide valid JSON array or Netscape cookies.txt.",
      })
    } finally {
      setSyncBusy(false)
    }
  }

  const handleExportCookies = async () => {
    const all = await platform.inbuiltBrowser?.listCookies?.().catch(() => [])
    const json = JSON.stringify(all ?? [], null, 2)
    await navigator.clipboard.writeText(json).catch(() => undefined)
    showToast({
      variant: "success",
      title: `Copied ${all?.length ?? 0} cookies`,
      description: "Persistent cookie jar copied to clipboard as JSON.",
    })
  }

  const handleDeleteCookie = async (cookie: CookieRow) => {
    const cleanDomain = cookie.domain.replace(/^\./, "")
    const url = `${cookie.secure ? "https" : "http"}://${cleanDomain}${cookie.path || "/"}`
    await platform.inbuiltBrowser?.deleteCookie?.(url, cookie.name).catch(() => undefined)
    await refreshCookiesList()
  }

  const handleClearStorage = async () => {
    await browser.clearBrowserStorage()
    setSiteCookies([])
    showToast({
      variant: "success",
      title: "Browser data cleared",
      description: "Persistent cookies, cache, and site storage cleared.",
    })
  }

  const runFind = (forward = true) => {
    const q = findQuery().trim()
    const wv = activeWebview()
    if (!wv) return
    if (!q) {
      wv.stopFindInPage?.("clearSelection")
      return
    }
    wv.findInPage?.(q, { forward, findNext: true })
  }

  const closeFind = () => {
    setFindOpen(false)
    setFindQuery("")
    activeWebview()?.stopFindInPage?.("clearSelection")
  }

  const viewportFrameStyle = () => {
    const mode: BrowserViewportMode = browser.viewport()
    if (mode === "mobile") {
      return {
        "max-inline-size": "390px",
        margin: "0 auto",
        "border-radius": "20px",
        overflow: "hidden",
        "box-shadow": "0 16px 38px -12px rgba(15, 23, 42, 0.22), 0 0 0 1px rgba(15, 23, 42, 0.1)",
      }
    }
    if (mode === "tablet") {
      return {
        "max-inline-size": "768px",
        margin: "0 auto",
        "border-radius": "16px",
        overflow: "hidden",
        "box-shadow": "0 16px 38px -12px rgba(15, 23, 42, 0.2), 0 0 0 1px rgba(15, 23, 42, 0.1)",
      }
    }
    return undefined
  }

  return (
    <Show when={browser.open()}>
      <aside
        data-inbuilt-browser="true"
        class="inbuilt-browser"
        data-maximized={browser.maximized() ? "true" : undefined}
        data-agent-active={browser.agentStatus().active ? "true" : undefined}
        style={browser.maximized() ? undefined : { "inline-size": `${browser.width()}px` }}
        aria-label="Inbuilt Browser"
      >
        <Show when={!browser.maximized()}>
          <div
            class="inbuilt-browser__resizer"
            data-dragging={dragging() ? "true" : undefined}
            onPointerDown={startResize}
            title="Drag to resize browser pane"
          />
        </Show>

        {/* Safari Sequoia Floating Tab Bar */}
        <div class="inbuilt-browser__tabbar">
          <div class="inbuilt-browser__tabs" role="tablist">
            <For each={browser.tabIds()}>
              {(tabId) => {
                const tab = () => browser.getTab(tabId)
                const active = () => browser.activeTabId() === tabId
                return (
                  <Show when={tab()}>
                    {(t) => (
                      <div
                        role="tab"
                        aria-selected={active()}
                        class="inbuilt-browser__tab"
                        data-active={active() ? "true" : undefined}
                        data-pinned={t().pinned ? "true" : undefined}
                        onClick={() => browser.selectTab(tabId)}
                        onDblClick={() => browser.togglePinTab(tabId)}
                        onAuxClick={(e) => {
                          if (e.button === 1 && !t().pinned) browser.closeTab(tabId)
                        }}
                        title={`${t().title} — ${t().url}\n(Double-click to pin)`}
                      >
                        <Show
                          when={!t().loading}
                          fallback={
                            <span class="size-2.5 shrink-0 rounded-full border-[1.75px] border-[#007aff] border-t-transparent animate-spin" />
                          }
                        >
                          <Show
                            when={t().favicon}
                            fallback={<span class="size-2 shrink-0 rounded-full bg-slate-300/90" />}
                          >
                            {(src) => <img src={src()} alt="" class="size-3.5 shrink-0 rounded-[4px] object-contain" />}
                          </Show>
                        </Show>
                        <Show when={!t().pinned}>
                          <span class="min-w-0 flex-1 truncate">{t().title}</span>
                          <button
                            type="button"
                            class="inbuilt-browser__tab-close"
                            aria-label="Close tab"
                            onClick={(e) => {
                              e.stopPropagation()
                              browser.closeTab(tabId)
                            }}
                          >
                            <Icon name="close-small" class="size-2.5" />
                          </button>
                        </Show>
                      </div>
                    )}
                  </Show>
                )
              }}
            </For>
            <button
              type="button"
              class="inbuilt-browser__icon-btn !size-6 shrink-0"
              title="New tab"
              aria-label="New tab"
              onClick={() => browser.newTab()}
            >
              <Icon name="plus-small" class="size-3.5" />
            </button>
          </div>

          <div class="flex shrink-0 items-center gap-1">
            <button
              type="button"
              class="inbuilt-browser__mcp-pill"
              data-connected={browserMcpConnected() ? "true" : undefined}
              disabled={mcpConnecting()}
              title={
                browserMcpConnected()
                  ? "browser-use MCP connected — click to disconnect"
                  : "Click to connect preconfigured browser-use MCP"
              }
              onClick={() => void toggleBrowserUseMcp()}
            >
              <span class="inbuilt-browser__mcp-dot" />
              <span>{mcpConnecting() ? "…" : browserMcpConnected() ? "browser-use" : "Connect MCP"}</span>
            </button>
            <button
              type="button"
              class="inbuilt-browser__icon-btn !size-6"
              title={browser.maximized() ? "Restore split view" : "Expand full width"}
              onClick={browser.toggleMaximized}
            >
              <Icon name={browser.maximized() ? "collapse" : "expand"} class="size-3" />
            </button>
            <button
              type="button"
              class="inbuilt-browser__icon-btn !size-6"
              title="Close browser pane"
              aria-label="Close browser pane"
              onClick={browser.close}
            >
              <Icon name="close-small" class="size-3" />
            </button>
          </div>
        </div>

        {/* Clean macOS Navigation & Centered Omnibox Bar */}
        <div class="inbuilt-browser__toolbar">
          <div class="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              class="inbuilt-browser__icon-btn"
              disabled={!browser.activeTab().canGoBack}
              title="Back"
              onClick={() => activeWebview()?.goBack?.()}
            >
              <Icon name="arrow-left" class="size-3.5" />
            </button>
            <button
              type="button"
              class="inbuilt-browser__icon-btn"
              disabled={!browser.activeTab().canGoForward}
              title="Forward"
              onClick={() => activeWebview()?.goForward?.()}
            >
              <Icon name="arrow-right" class="size-3.5" />
            </button>
            <button
              type="button"
              class="inbuilt-browser__icon-btn"
              title={browser.activeTab().loading ? "Stop loading" : "Reload (Shift+Click: Hard Reload)"}
              onClick={(e) => {
                const wv = activeWebview()
                if (!wv) return
                if (browser.activeTab().loading) wv.stop?.()
                else if (e.shiftKey) wv.reloadIgnoringCache?.()
                else wv.reload?.()
              }}
            >
              <Icon name={browser.activeTab().loading ? "close-small" : "reset"} class="size-3" />
            </button>
          </div>

          <form
            class="inbuilt-browser__omnibox"
            onSubmit={(e) => {
              e.preventDefault()
              navigateTo(address())
            }}
          >
            <Show
              when={isLocalDev()}
              fallback={
                <Icon
                  name={isSecure() ? "shield" : "magnifying-glass"}
                  class={`size-3 shrink-0 ${isSecure() ? "text-[#16a34a]" : "opacity-50"}`}
                />
              }
            >
              <span class="inbuilt-browser__local-badge">LOCAL</span>
            </Show>
            <input
              type="text"
              value={displayAddress()}
              onInput={(e) => setAddress(e.currentTarget.value)}
              onFocus={(e) => {
                setAddressFocused(true)
                setAddress(browser.activeTab().url)
                queueMicrotask(() => e.currentTarget.select())
              }}
              onBlur={() => {
                setAddressFocused(false)
                setAddress(browser.activeTab().url)
              }}
              placeholder="Search or enter website name"
              spellcheck={false}
              autocomplete="off"
            />
            <button
              type="button"
              class="inbuilt-browser__omni-btn"
              data-active={panel() === "devports" ? "true" : undefined}
              title="Local dev servers"
              onClick={() => setPanel((p) => (p === "devports" ? "none" : "devports"))}
            >
              <Icon name="server" class="size-3" />
            </button>
            <button
              type="button"
              class="inbuilt-browser__omni-btn"
              title={browser.isBookmarked(browser.activeTab().url) ? "Remove bookmark" : "Bookmark page"}
              onClick={() => browser.toggleBookmark(browser.activeTab().url, browser.activeTab().title)}
            >
              <Icon
                name="circle-check"
                class={`size-3 ${browser.isBookmarked(browser.activeTab().url) ? "text-[#f59e0b]" : "opacity-45"}`}
              />
            </button>
          </form>

          {/* Compact 3-Control Right Cluster */}
          <div class="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              class="inbuilt-browser__icon-btn"
              data-active={browser.viewport() !== "desktop" ? "true" : undefined}
              title={`Viewport: ${browser.viewport()} (click to switch Desktop / Tablet / Mobile)`}
              onClick={() => {
                const order: BrowserViewportMode[] = ["desktop", "tablet", "mobile"]
                const next = order[(order.indexOf(browser.viewport()) + 1) % order.length]!
                browser.setViewport(next)
              }}
            >
              <Icon name="window-cursor" class="size-3.5" />
            </button>

            <button
              type="button"
              class="inbuilt-browser__icon-btn"
              data-active={panel() === "sync" ? "true" : undefined}
              title="Sync Profiles, Cookies & Google Accounts"
              onClick={() => {
                const next = panel() === "sync" ? "none" : "sync"
                setPanel(next)
                if (next === "sync") void refreshSyncState()
              }}
            >
              <Icon name="arrow-down-to-line" class="size-3.5" />
            </button>

            <button
              type="button"
              class="inbuilt-browser__icon-btn"
              data-active={panel() === "menu" || panel() === "history" || panel() === "storage" ? "true" : undefined}
              title="More browser controls (Find, History, Cookies, Zoom, DevTools)"
              onClick={() => setPanel((p) => (p === "menu" ? "none" : "menu"))}
            >
              <Icon name="settings-gear" class="size-3.5" />
            </button>
          </div>

          {/* Hairline Safari Loading Progress Bar */}
          <Show when={browser.activeTab().loading}>
            <div class="inbuilt-browser__progress" aria-hidden="true" />
          </Show>
        </div>

        {/* Find-in-page bar */}
        <Show when={findOpen()}>
          <div class="inbuilt-browser__findbar">
            <Icon name="magnifying-glass" class="size-3.5 opacity-55" />
            <input
              type="text"
              value={findQuery()}
              onInput={(e) => {
                setFindQuery(e.currentTarget.value)
                runFind(true)
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  runFind(!e.shiftKey)
                } else if (e.key === "Escape") {
                  closeFind()
                }
              }}
              placeholder="Find on page…"
              class="min-w-0 flex-1 bg-transparent text-[12px] outline-none"
              autofocus
            />
            <button type="button" class="inbuilt-browser__icon-btn !size-6" title="Previous" onClick={() => runFind(false)}>
              <Icon name="arrow-left" class="size-3" />
            </button>
            <button type="button" class="inbuilt-browser__icon-btn !size-6" title="Next" onClick={() => runFind(true)}>
              <Icon name="arrow-right" class="size-3" />
            </button>
            <button type="button" class="inbuilt-browser__icon-btn !size-6" title="Close" onClick={closeFind}>
              <Icon name="close-small" class="size-3" />
            </button>
          </div>
        </Show>

        {/* Minimal Bookmarks Hairline Strip */}
        <Show when={browser.bookmarks().length > 0}>
          <div class="inbuilt-browser__bookmarks">
            <For each={browser.bookmarks().slice(0, 18)}>
              {(bm) => (
                <button
                  type="button"
                  class="inbuilt-browser__bookmark-chip"
                  title={bm.url}
                  onClick={() => navigateTo(bm.url)}
                >
                  <span
                    class="size-1.5 shrink-0 rounded-full"
                    style={{ background: bm.url.includes("localhost") ? "#16a34a" : "#007aff" }}
                  />
                  <span class="truncate">{bm.title}</span>
                </button>
              )}
            </For>
          </div>
        </Show>

        {/* Webview Viewport + Floating macOS Popover Sheets */}
        <div
          class="inbuilt-browser__viewport"
          data-viewport-mode={browser.viewport()}
          onClick={() => {
            if (panel() !== "none") setPanel("none")
          }}
        >
          <div class="relative size-full" style={viewportFrameStyle()}>
            <For each={browser.tabIds()}>
              {(tabId) => (
                <BrowserTabViewport
                  tabId={tabId}
                  getTab={() => browser.getTab(tabId)}
                  navRequest={() => browser.getNavRequest(tabId)}
                  active={browser.activeTabId() === tabId}
                  isDesktop={isDesktop()}
                  register={(el, wcId) => {
                    if (el) webviews.set(tabId, el)
                    else webviews.delete(tabId)
                    browser.setTabWebContentsId(tabId, wcId)
                  }}
                  onUpdate={(patch) => browser.updateTab(tabId, patch)}
                  onVisited={(url, title) => {
                    browser.recordHistory(url, title)
                    void browser.refreshCookies(url)
                  }}
                />
              )}
            </For>
          </div>

          {/* Non-blocking Live Agent Floating Pill HUD */}
          <Show when={browser.agentStatus().active}>
            <div class="inbuilt-browser__live-hud" role="status" aria-live="polite">
              <span class="inbuilt-browser__live-dot" />
              <span class="inbuilt-browser__live-title">Agent Live</span>
              <span class="inbuilt-browser__live-action">{browser.agentStatus().label || "Automating browser"}</span>
            </div>
          </Show>

          {/* More Controls Floating macOS Menu Sheet */}
          <Show when={panel() === "menu"}>
            <div class="inbuilt-browser__sheet" onClick={(e) => e.stopPropagation()}>
              <div class="inbuilt-browser__sheet-row-zoom">
                <span class="text-[11.5px] font-medium text-slate-600">Zoom</span>
                <div class="flex items-center gap-1">
                  <button type="button" class="inbuilt-browser__zoom-btn" onClick={() => applyZoom(-0.1)}>
                    −
                  </button>
                  <button type="button" class="inbuilt-browser__zoom-readout" onClick={() => applyZoom("reset")}>
                    {Math.round(browser.activeTab().zoom * 100)}%
                  </button>
                  <button type="button" class="inbuilt-browser__zoom-btn" onClick={() => applyZoom(0.1)}>
                    +
                  </button>
                </div>
              </div>
              <div class="inbuilt-browser__sheet-divider" />
              <button
                type="button"
                class="inbuilt-browser__menu-item"
                onClick={() => {
                  setPanel("none")
                  setFindOpen(true)
                }}
              >
                <Icon name="magnifying-glass" class="size-3.5 opacity-70" />
                <span>Find on Page</span>
              </button>
              <button
                type="button"
                class="inbuilt-browser__menu-item"
                onClick={() => setPanel("history")}
              >
                <Icon name="checklist" class="size-3.5 opacity-70" />
                <span>History ({browser.history().length})</span>
              </button>
              <button
                type="button"
                class="inbuilt-browser__menu-item"
                onClick={() => {
                  setPanel("storage")
                  void refreshCookiesList()
                }}
              >
                <Icon name="shield" class="size-3.5 opacity-70" />
                <span>Cookies & Site Data</span>
              </button>
              <Show when={isDesktop()}>
                <button
                  type="button"
                  class="inbuilt-browser__menu-item"
                  onClick={() => {
                    setPanel("none")
                    activeWebview()?.openDevTools?.()
                  }}
                >
                  <Icon name="code" class="size-3.5 opacity-70" />
                  <span>Inspect Element (DevTools)</span>
                </button>
              </Show>
              <div class="inbuilt-browser__sheet-divider" />
              <button
                type="button"
                class="inbuilt-browser__menu-item"
                onClick={() => {
                  setPanel("none")
                  browser.duplicateTab(browser.activeTab().id)
                }}
              >
                <Icon name="copy" class="size-3.5 opacity-70" />
                <span>Duplicate Tab</span>
              </button>
              <Show when={browser.canReopenClosed()}>
                <button
                  type="button"
                  class="inbuilt-browser__menu-item"
                  onClick={() => {
                    setPanel("none")
                    browser.reopenClosedTab()
                  }}
                >
                  <Icon name="reset" class="size-3.5 opacity-70" />
                  <span>Reopen Closed Tab</span>
                </button>
              </Show>
              <button
                type="button"
                class="inbuilt-browser__menu-item"
                onClick={() => {
                  setPanel("none")
                  browser.openExternally(browser.activeTab().url)
                }}
              >
                <Icon name="square-arrow-top-right" class="size-3.5 opacity-70" />
                <span>Open in Default Browser</span>
              </button>
            </div>
          </Show>

          {/* Quick Local Dev Ports Floating Sheet */}
          <Show when={panel() === "devports"}>
            <div class="inbuilt-browser__drawer" onClick={(e) => e.stopPropagation()}>
              <div class="inbuilt-browser__drawer-header">
                <span>Local Dev Servers</span>
                <button type="button" class="inbuilt-browser__icon-btn !size-6" onClick={() => setPanel("none")}>
                  <Icon name="close-small" class="size-3.5" />
                </button>
              </div>
              <div class="flex flex-col gap-1.5 p-3">
                <For each={QUICK_DEV_PORTS}>
                  {(item) => (
                    <button
                      type="button"
                      class="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white/80 px-3 py-2 text-left text-[12px] transition hover:border-[#007aff]/50 hover:bg-[#f0f7ff]"
                      onClick={() => navigateTo(item.url)}
                    >
                      <span class="font-medium text-slate-900">{item.label}</span>
                      <code class="font-mono text-[11px] text-[#007aff]">{item.url.replace("http://", "")}</code>
                    </button>
                  )}
                </For>
              </div>
            </div>
          </Show>

          {/* Browser Sync & Accounts Floating Sheet */}
          <Show when={panel() === "sync"}>
            <div class="inbuilt-browser__drawer inbuilt-browser__drawer--wide" onClick={(e) => e.stopPropagation()}>
              <div class="inbuilt-browser__drawer-header">
                <span>Sync & Accounts</span>
                <button type="button" class="inbuilt-browser__icon-btn !size-6" onClick={() => setPanel("none")}>
                  <Icon name="close-small" class="size-3.5" />
                </button>
              </div>
              <div class="flex flex-1 flex-col gap-3 overflow-y-auto p-3.5 text-[12px]">
                <div class="inbuilt-browser__card">
                  <div class="inbuilt-browser__card-label">Browser Profile</div>
                  <p class="mt-1 text-[11.5px] leading-relaxed text-slate-500">
                    Import bookmarks & history from Chrome, Edge, Brave, or Arc.
                  </p>
                  <Show
                    when={profiles().length > 0}
                    fallback={
                      <p class="mt-2 rounded-lg bg-slate-100 px-2.5 py-2 text-[11px] text-slate-500">
                        No local Chromium profiles detected automatically.
                      </p>
                    }
                  >
                    <select
                      value={selectedProfileId()}
                      onChange={(e) => setSelectedProfileId(e.currentTarget.value)}
                      class="mt-2 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[12px] text-slate-900 outline-none focus:border-[#007aff]"
                    >
                      <For each={profiles()}>
                        {(p) => (
                          <option value={p.id}>
                            {p.browserName} · {p.profileName}
                            {p.accountEmail ? ` (${p.accountEmail})` : ""}
                          </option>
                        )}
                      </For>
                    </select>
                    <button
                      type="button"
                      disabled={syncBusy()}
                      class="inbuilt-browser__primary-btn mt-2 w-full"
                      onClick={() => void handleImportProfile()}
                    >
                      <Icon name="download" class="size-3.5" />
                      Import Bookmarks & History
                    </button>
                  </Show>
                </div>

                <div class="inbuilt-browser__card">
                  <div class="flex items-center justify-between gap-2">
                    <span class="inbuilt-browser__card-label">Live Cookie Bridge</span>
                    <span
                      class={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        cdpStatus() ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {cdpStatus() ? `Port ${cdpStatus()!.port}` : "Idle"}
                    </span>
                  </div>
                  <div class="mt-2 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={cdpPort()}
                      onInput={(e) => setCdpPort(e.currentTarget.value)}
                      class="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11.5px] text-slate-900 outline-none focus:border-[#007aff]"
                      title="Remote debugging port"
                    />
                    <button
                      type="button"
                      disabled={syncBusy()}
                      class="inbuilt-browser__secondary-btn flex-1"
                      onClick={() => void handleLaunchSyncBridge()}
                    >
                      Launch Bridge
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={syncBusy()}
                    class="inbuilt-browser__primary-btn mt-2 w-full"
                    onClick={() => void handleSyncCdpCookies()}
                  >
                    <Icon name="arrow-down-to-line" class="size-3.5" />
                    Sync Cookies & Accounts
                  </button>
                </div>

                <div class="inbuilt-browser__card">
                  <div class="inbuilt-browser__card-label">Quick Sign-In</div>
                  <div class="mt-2 flex flex-wrap gap-1.5">
                    <For each={QUICK_ACCOUNTS}>
                      {(acc) => (
                        <button
                          type="button"
                          class="rounded-full border border-slate-200/90 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-[#007aff]/50 hover:text-[#007aff]"
                          onClick={() => navigateTo(acc.url)}
                        >
                          {acc.label}
                        </button>
                      )}
                    </For>
                  </div>
                </div>

                <div class="inbuilt-browser__card">
                  <div class="flex items-center justify-between">
                    <span class="inbuilt-browser__card-label">Cookie Jar</span>
                    <button
                      type="button"
                      class="text-[11px] font-semibold text-[#007aff] hover:underline"
                      onClick={() => void handleExportCookies()}
                    >
                      Copy JSON
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={cookieImportText()}
                    onInput={(e) => setCookieImportText(e.currentTarget.value)}
                    placeholder="Paste cookies JSON or Netscape cookies.txt…"
                    class="mt-1.5 w-full resize-none rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-900 outline-none focus:border-[#007aff]"
                  />
                  <button
                    type="button"
                    disabled={syncBusy() || !cookieImportText().trim()}
                    class="inbuilt-browser__secondary-btn mt-1.5 w-full"
                    onClick={() => void handleImportCookieText()}
                  >
                    Import Pasted Cookies
                  </button>
                </div>
              </div>
            </div>
          </Show>

          {/* History Floating Sheet */}
          <Show when={panel() === "history"}>
            <div class="inbuilt-browser__drawer" onClick={(e) => e.stopPropagation()}>
              <div class="inbuilt-browser__drawer-header">
                <span>History ({browser.history().length})</span>
                <div class="flex items-center gap-1.5">
                  <button
                    type="button"
                    class="rounded-md px-2 py-0.5 text-[11px] font-medium text-rose-600 hover:bg-rose-50"
                    onClick={browser.clearHistory}
                  >
                    Clear
                  </button>
                  <button type="button" class="inbuilt-browser__icon-btn !size-6" onClick={() => setPanel("none")}>
                    <Icon name="close-small" class="size-3.5" />
                  </button>
                </div>
              </div>
              <div class="p-2.5">
                <input
                  type="search"
                  value={historyQuery()}
                  onInput={(e) => setHistoryQuery(e.currentTarget.value)}
                  placeholder="Search history…"
                  class="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[12px] text-slate-900 outline-none focus:border-[#007aff]"
                />
              </div>
              <div class="flex-1 overflow-y-auto px-2 pb-2">
                <Show
                  when={filteredHistory().length > 0}
                  fallback={<p class="px-2 py-6 text-center text-[11.5px] text-slate-400">No pages visited yet.</p>}
                >
                  <For each={filteredHistory()}>
                    {(entry) => (
                      <button
                        type="button"
                        class="flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-slate-100/80"
                        onClick={() => navigateTo(entry.url)}
                      >
                        <span class="truncate text-[12px] font-medium text-slate-900">{entry.title}</span>
                        <span class="truncate text-[10.5px] text-slate-500">{entry.url}</span>
                      </button>
                    )}
                  </For>
                </Show>
              </div>
            </div>
          </Show>

          {/* Cookies & Site Storage Floating Sheet */}
          <Show when={panel() === "storage"}>
            <div class="inbuilt-browser__drawer inbuilt-browser__drawer--wide" onClick={(e) => e.stopPropagation()}>
              <div class="inbuilt-browser__drawer-header">
                <span>Cookies & Storage</span>
                <button type="button" class="inbuilt-browser__icon-btn !size-6" onClick={() => setPanel("none")}>
                  <Icon name="close-small" class="size-3.5" />
                </button>
              </div>
              <div class="flex flex-1 flex-col gap-3 overflow-y-auto p-3.5 text-[12px]">
                <div class="inbuilt-browser__card">
                  <div class="inbuilt-browser__card-label">Persistent Session</div>
                  <div class="mt-1.5 flex items-center justify-between">
                    <span class="text-slate-500">Partition</span>
                    <code class="font-mono text-[11px] text-slate-800">{INBUILT_PARTITION}</code>
                  </div>
                  <div class="mt-1 flex items-center justify-between">
                    <span class="text-slate-500">Active cookies</span>
                    <span class="font-semibold text-[#007aff]">{browser.cookieCount()}</span>
                  </div>
                </div>

                <Show when={siteCookies().length > 0}>
                  <div class="inbuilt-browser__card">
                    <div class="inbuilt-browser__card-label">Site Cookies ({siteCookies().length})</div>
                    <div class="mt-1.5 flex max-h-40 flex-col gap-1 overflow-y-auto">
                      <For each={siteCookies().slice(0, 30)}>
                        {(c) => (
                          <div class="flex items-center justify-between gap-2 rounded-lg bg-white px-2 py-1 text-[11px]">
                            <div class="min-w-0">
                              <div class="truncate font-mono font-semibold text-slate-900">{c.name}</div>
                              <div class="truncate text-[10px] text-slate-500">{c.domain}</div>
                            </div>
                            <button
                              type="button"
                              class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold text-rose-600 hover:bg-rose-50"
                              onClick={() => void handleDeleteCookie(c)}
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </For>
                    </div>
                  </div>
                </Show>

                <button
                  type="button"
                  class="flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-700 transition hover:bg-rose-100"
                  onClick={() => void handleClearStorage()}
                >
                  <Icon name="trash" class="size-3.5" />
                  Clear Cookies & Site Data
                </button>
              </div>
            </div>
          </Show>
        </div>
      </aside>
    </Show>
  )
}

const BrowserTabViewport: Component<{
  tabId: string
  getTab: () => BrowserTab | undefined
  navRequest: () => { url: string; nonce: number } | undefined
  active: boolean
  isDesktop: boolean
  register: (el: ElectronWebviewElement | undefined, webContentsId?: number) => void
  onUpdate: (patch: Partial<BrowserTab>) => void
  onVisited: (url: string, title?: string) => void
}> = (props) => {
  let hostRef: HTMLDivElement | undefined
  let wvRef: ElectronWebviewElement | undefined
  let lastRecordedUrl = ""
  const [domReady, setDomReady] = createSignal(false)

  onMount(() => {
    if (!props.isDesktop || !hostRef) return
    const initialUrl = untrack(() => props.getTab()?.url || "https://www.google.com")
    const wv = document.createElement("webview") as ElectronWebviewElement
    wv.className = "inbuilt-browser__webview"
    wv.setAttribute("partition", INBUILT_PARTITION)
    wv.setAttribute("allowpopups", "true")
    wv.setAttribute("src", initialUrl)
    hostRef.replaceChildren(wv)
    wvRef = wv
    props.register(wv, undefined)

    const syncWebContentsId = () => {
      try {
        const id = wv.getWebContentsId?.()
        if (typeof id === "number" && id > 0) props.register(wv, id)
      } catch {}
    }

    const syncNav = () => {
      try {
        props.onUpdate({
          canGoBack: wv.canGoBack?.() ?? false,
          canGoForward: wv.canGoForward?.() ?? false,
        })
      } catch {}
    }

    const onDomReady = () => {
      setDomReady(true)
      syncWebContentsId()
      syncNav()
      const zoom = untrack(() => props.getTab()?.zoom ?? 1)
      if (zoom !== 1) {
        try {
          wv.setZoomFactor?.(zoom)
        } catch {}
      }
    }
    const onStart = () => props.onUpdate({ loading: true })
    const onStop = () => {
      syncWebContentsId()
      props.onUpdate({ loading: false })
      syncNav()
      try {
        const currentUrl = wv.getURL?.()
        const currentTitle = wv.getTitle?.()
        if (currentUrl) {
          props.onUpdate({ url: currentUrl, title: currentTitle || hostLabel(currentUrl) })
          if (currentUrl !== lastRecordedUrl) {
            lastRecordedUrl = currentUrl
            props.onVisited(currentUrl, currentTitle)
          }
        }
        const zoom = untrack(() => props.getTab()?.zoom ?? 1)
        if (zoom !== 1) wv.setZoomFactor?.(zoom)
      } catch {}
    }
    const onNavigate = (event: Event) => {
      const url = (event as Event & { url?: string }).url
      if (url) {
        props.onUpdate({ url })
        syncNav()
      }
    }
    const onTitle = (event: Event) => {
      const title = (event as Event & { title?: string }).title
      if (title) props.onUpdate({ title })
    }
    const onFavicon = (event: Event) => {
      const favicons = (event as Event & { favicons?: string[] }).favicons
      if (favicons?.[0]) props.onUpdate({ favicon: favicons[0] })
    }

    wv.addEventListener("dom-ready", onDomReady)
    wv.addEventListener("did-start-loading", onStart)
    wv.addEventListener("did-stop-loading", onStop)
    wv.addEventListener("did-fail-load", onStop)
    wv.addEventListener("did-navigate", onNavigate)
    wv.addEventListener("did-navigate-in-page", onNavigate)
    wv.addEventListener("page-title-updated", onTitle)
    wv.addEventListener("page-favicon-updated", onFavicon)

    onCleanup(() => {
      setDomReady(false)
      wv.removeEventListener("dom-ready", onDomReady)
      wv.removeEventListener("did-start-loading", onStart)
      wv.removeEventListener("did-stop-loading", onStop)
      wv.removeEventListener("did-fail-load", onStop)
      wv.removeEventListener("did-navigate", onNavigate)
      wv.removeEventListener("did-navigate-in-page", onNavigate)
      wv.removeEventListener("page-title-updated", onTitle)
      wv.removeEventListener("page-favicon-updated", onFavicon)
      wvRef = undefined
      props.register(undefined, undefined)
    })
  })

  createEffect(
    on(
      () => props.navRequest()?.nonce,
      () => {
        const req = props.navRequest()
        if (!req?.url || !wvRef) return
        try {
          const current = domReady() ? wvRef.getURL?.() : wvRef.getAttribute("src")
          if (current === req.url) return
          if (domReady() && wvRef.loadURL) {
            void wvRef.loadURL(req.url).catch(() => {
              wvRef?.setAttribute("src", req.url)
            })
          } else {
            wvRef.setAttribute("src", req.url)
          }
        } catch {
          wvRef.setAttribute("src", req.url)
        }
      },
      { defer: true },
    ),
  )

  createEffect(() => {
    const zoom = props.getTab()?.zoom ?? 1
    if (!domReady() || !wvRef) return
    try {
      wvRef.setZoomFactor?.(zoom)
    } catch {}
  })

  return (
    <div
      class="absolute inset-0"
      style={{ display: props.active ? "block" : "none" }}
      aria-hidden={!props.active}
    >
      <Show
        when={props.isDesktop}
        fallback={
          <iframe
            src={props.getTab()?.url || "https://www.google.com"}
            title={props.getTab()?.title || "Browser"}
            class="inbuilt-browser__webview"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          />
        }
      >
        <div ref={hostRef} class="absolute inset-0" />
      </Show>
    </div>
  )
}
