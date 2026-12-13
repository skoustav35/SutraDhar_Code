import { createSimpleContext } from "@sutradhar/ui/context"
import { batch, createEffect, createMemo, onCleanup } from "solid-js"
import { createStore, produce } from "solid-js/store"
import { usePlatform } from "@/context/platform"
import { Persist, persisted } from "@/utils/persist"

export type BrowserViewportMode = "desktop" | "tablet" | "mobile"

export type BrowserTab = {
  id: string
  url: string
  title: string
  favicon?: string
  pinned?: boolean
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  zoom: number
}

export type BrowserBookmark = {
  url: string
  title: string
  folder?: string
  createdAt: number
}

export type BrowserHistoryEntry = {
  url: string
  title: string
  visitedAt: number
}

export type BrowserDownloadEntry = {
  id: string
  filename: string
  url: string
  totalBytes: number
  receivedBytes: number
  savePath?: string
  state: string
}

const DEFAULT_HOME_URL = "http://localhost:3000"
const MAX_HISTORY = 350
const MAX_CLOSED = 15
const MIN_WIDTH = 360
const MAX_WIDTH = 1360

export function normalizeBrowserUrl(raw: string): string {
  const input = raw.trim()
  if (!input) return DEFAULT_HOME_URL
  if (/^https?:\/\//i.test(input)) return input
  if (/^:\d+(\/.*)?$/.test(input)) return `http://localhost${input}`
  if (/^localhost(:\d+)?(\/|$)/i.test(input) || /^127\.0\.0\.1(:\d+)?(\/|$)/.test(input)) {
    return `http://${input}`
  }
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/.*)?$/i.test(input) && !input.includes(" ")) {
    return `https://${input}`
  }
  return `https://www.google.com/search?q=${encodeURIComponent(input)}`
}

function makeTabId() {
  return `btab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

function createInitialTab(url = DEFAULT_HOME_URL): BrowserTab {
  return {
    id: makeTabId(),
    url,
    title: hostLabel(url),
    pinned: false,
    loading: false,
    canGoBack: false,
    canGoForward: false,
    zoom: 1,
  }
}

export function hostLabel(url: string): string {
  try {
    const parsed = new URL(url)
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      return parsed.port ? `localhost:${parsed.port}` : "localhost"
    }
    return parsed.hostname.replace(/^www\./, "") || url
  } catch {
    return url || "New Tab"
  }
}

type PersistedBrowserState = {
  open: boolean
  width: number
  maximized: boolean
  homeUrl: string
  viewport: BrowserViewportMode
  tabs: Array<{ id: string; url: string; title: string; favicon?: string; pinned?: boolean; zoom?: number }>
  activeTabId: string
  bookmarks: BrowserBookmark[]
  history: BrowserHistoryEntry[]
}

export const { use: useInbuiltBrowser, provider: InbuiltBrowserProvider } = createSimpleContext({
  name: "InbuiltBrowser",
  init: () => {
    const platform = usePlatform()
    const initialTab = createInitialTab("https://www.google.com")

    const [persistedStore, setPersisted] = persisted(
      Persist.global("sutradhar.inbuilt-browser.v1"),
      createStore<PersistedBrowserState>({
        open: false,
        width: 560,
        maximized: false,
        homeUrl: "https://www.google.com",
        viewport: "desktop",
        tabs: [{ id: initialTab.id, url: initialTab.url, title: initialTab.title, zoom: 1 }],
        activeTabId: initialTab.id,
        bookmarks: [
          { url: "http://localhost:3000", title: "Localhost :3000", createdAt: Date.now() },
          { url: "http://localhost:5173", title: "Vite :5173", createdAt: Date.now() },
          { url: "https://github.com", title: "GitHub", createdAt: Date.now() },
          { url: "https://vercel.com", title: "Vercel", createdAt: Date.now() },
        ],
        history: [],
      }),
    )

    const [runtime, setRuntime] = createStore<{
      tabs: Record<
        string,
        {
          loading: boolean
          canGoBack: boolean
          canGoForward: boolean
          webContentsId?: number
          navRequest?: { url: string; nonce: number }
        }
      >
      closedTabs: Array<{ url: string; title: string }>
      cookieCount: number
      agentStatus: { active: boolean; label: string }
      downloads: BrowserDownloadEntry[]
    }>({
      tabs: {},
      closedTabs: [],
      cookieCount: 0,
      agentStatus: { active: false, label: "" },
      downloads: [],
    })

    // Stable primitive tab ID list so Solid <For> NEVER destroys/remounts <webview> elements
    // when tab metadata (loading, title, url, favicon, canGoBack, zoom) updates.
    const tabIds = createMemo<string[]>(
      () => {
        const list = persistedStore.tabs.length > 0 ? persistedStore.tabs : [initialTab]
        const pinned = list.filter((t) => Boolean(t.pinned)).map((t) => t.id)
        const regular = list.filter((t) => !t.pinned).map((t) => t.id)
        return [...pinned, ...regular]
      },
      [],
      {
        equals: (prev, next) => prev.length === next.length && prev.every((id, i) => id === next[i]),
      },
    )

    const getTab = (id: string): BrowserTab | undefined => {
      const tab = persistedStore.tabs.find((t) => t.id === id) ?? (id === initialTab.id ? initialTab : undefined)
      if (!tab) return undefined
      const live = runtime.tabs[tab.id]
      return {
        id: tab.id,
        url: tab.url,
        title: tab.title || hostLabel(tab.url),
        favicon: tab.favicon,
        pinned: Boolean(tab.pinned),
        zoom: tab.zoom ?? 1,
        loading: live?.loading ?? false,
        canGoBack: live?.canGoBack ?? false,
        canGoForward: live?.canGoForward ?? false,
      }
    }

    const getNavRequest = (id: string) => runtime.tabs[id]?.navRequest

    const tabs = createMemo<BrowserTab[]>(() => {
      const ids = tabIds()
      return ids.map((id) => getTab(id)).filter((t): t is BrowserTab => Boolean(t))
    })

    const activeTabId = createMemo<string>(() => {
      const ids = tabIds()
      if (ids.includes(persistedStore.activeTabId)) return persistedStore.activeTabId
      return ids[0] ?? initialTab.id
    })

    const activeTab = createMemo<BrowserTab>(() => {
      return getTab(activeTabId()) ?? initialTab
    })

    let syncTimer: ReturnType<typeof setTimeout> | undefined
    const syncTabsToMain = () => {
      if (syncTimer) clearTimeout(syncTimer)
      syncTimer = setTimeout(() => {
        syncTimer = undefined
        const list = tabs()
        const active = activeTab()
        platform.inbuiltBrowser?.registerTabs?.({
          tabs: list.map((t) => ({
            tabId: t.id,
            webContentsId: runtime.tabs[t.id]?.webContentsId,
            url: t.url,
            title: t.title,
            active: t.id === active.id,
          })),
          activeTabId: active.id,
          activeWebContentsId: runtime.tabs[active.id]?.webContentsId,
        })
      }, 40)
    }

    onCleanup(() => {
      if (syncTimer) clearTimeout(syncTimer)
    })

    const setTabWebContentsId = (id: string, webContentsId?: number) => {
      if (runtime.tabs[id]?.webContentsId === webContentsId) return
      setRuntime("tabs", id, (prev) => ({
        loading: prev?.loading ?? false,
        canGoBack: prev?.canGoBack ?? false,
        canGoForward: prev?.canGoForward ?? false,
        navRequest: prev?.navRequest,
        webContentsId,
      }))
      syncTabsToMain()
    }

    const refreshCookies = async (url?: string) => {
      const fn = platform.inbuiltBrowser?.getCookieCount
      if (!fn) return
      const count = await fn(url).catch(() => 0)
      setRuntime("cookieCount", count)
    }

    const recordHistory = (url: string, title?: string) => {
      if (!url || !/^https?:\/\//i.test(url)) return
      const resolvedTitle = title?.trim() || hostLabel(url)
      setPersisted(
        "history",
        produce((draft) => {
          const idx = draft.findIndex((item) => item.url === url)
          if (idx !== -1) draft.splice(idx, 1)
          draft.unshift({ url, title: resolvedTitle, visitedAt: Date.now() })
          if (draft.length > MAX_HISTORY) draft.length = MAX_HISTORY
        }),
      )
    }

    const mergeImportedData = (data: { bookmarks?: BrowserBookmark[]; history?: BrowserHistoryEntry[] }) => {
      let addedBookmarks = 0
      let addedHistory = 0
      batch(() => {
        if (data.bookmarks && data.bookmarks.length > 0) {
          setPersisted(
            "bookmarks",
            produce((draft) => {
              const seen = new Set(draft.map((b) => b.url))
              for (const item of data.bookmarks!) {
                if (!item.url || seen.has(item.url)) continue
                seen.add(item.url)
                draft.push({
                  url: item.url,
                  title: item.title || hostLabel(item.url),
                  folder: item.folder,
                  createdAt: item.createdAt || Date.now(),
                })
                addedBookmarks++
              }
            }),
          )
        }
        if (data.history && data.history.length > 0) {
          setPersisted(
            "history",
            produce((draft) => {
              const seen = new Set(draft.map((h) => h.url))
              for (const item of data.history!) {
                if (!item.url || seen.has(item.url)) continue
                seen.add(item.url)
                draft.push({
                  url: item.url,
                  title: item.title || hostLabel(item.url),
                  visitedAt: item.visitedAt || Date.now(),
                })
                addedHistory++
              }
              draft.sort((a, b) => b.visitedAt - a.visitedAt)
              if (draft.length > MAX_HISTORY) draft.length = MAX_HISTORY
            }),
          )
        }
      })
      return { addedBookmarks, addedHistory }
    }

    let navNonce = 0
    const requestTabNavigation = (id: string, url: string) => {
      navNonce += 1
      const nonce = navNonce
      setRuntime("tabs", id, (prev) => ({
        loading: true,
        canGoBack: prev?.canGoBack ?? false,
        canGoForward: prev?.canGoForward ?? false,
        webContentsId: prev?.webContentsId,
        navRequest: { url, nonce },
      }))
    }

    const openUrl = (rawUrl: string, opts?: { newTab?: boolean }) => {
      const url = normalizeBrowserUrl(rawUrl)
      batch(() => {
        setPersisted("open", true)
        const existing = persistedStore.tabs.find((t) => t.url === url)
        if (existing) {
          setPersisted("activeTabId", existing.id)
          return
        }
        if (opts?.newTab || persistedStore.tabs.length === 0) {
          const tab = createInitialTab(url)
          setPersisted("tabs", (prev) => [...prev, { id: tab.id, url: tab.url, title: tab.title, zoom: 1 }])
          setPersisted("activeTabId", tab.id)
          return
        }
        const current = activeTab()
        setPersisted("tabs", (item) => item.id === current.id, { url, title: hostLabel(url) })
        requestTabNavigation(current.id, url)
      })
      void refreshCookies(url)
    }

    const newTab = (rawUrl?: string) => {
      const url = normalizeBrowserUrl(rawUrl ?? persistedStore.homeUrl ?? DEFAULT_HOME_URL)
      const tab = createInitialTab(url)
      batch(() => {
        setPersisted("open", true)
        setPersisted("tabs", (prev) => [...prev, { id: tab.id, url: tab.url, title: tab.title, zoom: 1 }])
        setPersisted("activeTabId", tab.id)
      })
    }

    const duplicateTab = (id: string) => {
      const src = persistedStore.tabs.find((t) => t.id === id)
      if (!src) return
      const tab = createInitialTab(src.url)
      batch(() => {
        setPersisted("tabs", (prev) => [
          ...prev,
          { id: tab.id, url: src.url, title: src.title, favicon: src.favicon, zoom: src.zoom ?? 1 },
        ])
        setPersisted("activeTabId", tab.id)
      })
    }

    const togglePinTab = (id: string) => {
      setPersisted("tabs", (item) => item.id === id, "pinned", (v) => !v)
    }

    const closeTab = (id: string) => {
      const closing = persistedStore.tabs.find((t) => t.id === id)
      batch(() => {
        if (closing?.url) {
          setRuntime(
            "closedTabs",
            produce((draft) => {
              draft.unshift({ url: closing.url, title: closing.title })
              if (draft.length > MAX_CLOSED) draft.length = MAX_CLOSED
            }),
          )
        }
        const remaining = persistedStore.tabs.filter((t) => t.id !== id)
        if (remaining.length === 0) {
          const fresh = createInitialTab(persistedStore.homeUrl || DEFAULT_HOME_URL)
          setPersisted("tabs", [{ id: fresh.id, url: fresh.url, title: fresh.title, zoom: 1 }])
          setPersisted("activeTabId", fresh.id)
          setPersisted("open", false)
          return
        }
        setPersisted("tabs", remaining)
        if (persistedStore.activeTabId === id) {
          setPersisted("activeTabId", remaining[remaining.length - 1]!.id)
        }
      })
    }

    const reopenClosedTab = () => {
      const last = runtime.closedTabs[0]
      if (!last) return
      setRuntime(
        "closedTabs",
        produce((draft) => {
          draft.shift()
        }),
      )
      newTab(last.url)
    }

    const selectTab = (id: string) => {
      setPersisted("activeTabId", id)
      const tab = persistedStore.tabs.find((t) => t.id === id)
      if (tab) void refreshCookies(tab.url)
    }

    const updateTab = (
      id: string,
      patch: Partial<
        Pick<BrowserTab, "url" | "title" | "favicon" | "pinned" | "zoom" | "loading" | "canGoBack" | "canGoForward">
      >,
    ) => {
      const existing = persistedStore.tabs.find((item) => item.id === id)
      const persistedChanged =
        Boolean(existing) &&
        ((patch.url !== undefined && patch.url !== existing?.url) ||
          (patch.title !== undefined && patch.title !== existing?.title) ||
          (patch.favicon !== undefined && patch.favicon !== existing?.favicon) ||
          (patch.pinned !== undefined && patch.pinned !== existing?.pinned) ||
          (patch.zoom !== undefined && patch.zoom !== existing?.zoom))

      if (persistedChanged) {
        setPersisted(
          "tabs",
          (item) => item.id === id,
          produce((draft) => {
            if (patch.url !== undefined) draft.url = patch.url
            if (patch.title !== undefined) draft.title = patch.title
            if (patch.favicon !== undefined) draft.favicon = patch.favicon
            if (patch.pinned !== undefined) draft.pinned = patch.pinned
            if (patch.zoom !== undefined) draft.zoom = patch.zoom
          }),
        )
      }
      const prevLive = runtime.tabs[id]
      const nextLoading = patch.loading ?? prevLive?.loading ?? false
      const nextBack = patch.canGoBack ?? prevLive?.canGoBack ?? false
      const nextForward = patch.canGoForward ?? prevLive?.canGoForward ?? false
      if (
        (patch.loading !== undefined || patch.canGoBack !== undefined || patch.canGoForward !== undefined) &&
        (prevLive?.loading !== nextLoading ||
          prevLive?.canGoBack !== nextBack ||
          prevLive?.canGoForward !== nextForward)
      ) {
        setRuntime("tabs", id, (prev) => ({
          loading: nextLoading,
          canGoBack: nextBack,
          canGoForward: nextForward,
          webContentsId: prev?.webContentsId,
          navRequest: prev?.navRequest,
        }))
      }
    }

    const isBookmarked = (url: string) => persistedStore.bookmarks.some((b) => b.url === url)

    const toggleBookmark = (url: string, title?: string) => {
      if (!url) return
      setPersisted(
        "bookmarks",
        produce((draft) => {
          const idx = draft.findIndex((b) => b.url === url)
          if (idx !== -1) draft.splice(idx, 1)
          else draft.unshift({ url, title: title?.trim() || hostLabel(url), createdAt: Date.now() })
        }),
      )
    }

    const clearHistory = () => setPersisted("history", [])

    const clearBrowserStorage = async () => {
      await platform.inbuiltBrowser?.clearData().catch(() => undefined)
      setRuntime("cookieCount", 0)
    }

    const setWidth = (px: number) => {
      const clamped = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(px)))
      setPersisted("width", clamped)
    }

    const setViewport = (mode: BrowserViewportMode) => {
      setPersisted("viewport", mode)
    }

    // Electron main-process intercepted links (openExternal / window.open / webview popups)
    createEffect(() => {
      const unsub = platform.inbuiltBrowser?.onOpenUrl?.((payload) => {
        if (payload?.url) openUrl(payload.url, { newTab: payload.newTab ?? true })
      })
      if (unsub) onCleanup(unsub)
    })

    // Agent control commands from Electron main process
    createEffect(() => {
      const unsub = platform.inbuiltBrowser?.onAgentCommand?.((cmd) => {
        if (!cmd) return
        if (cmd.type === "ensure-open") {
          setPersisted("open", true)
          return
        }
        if (cmd.type === "open" && cmd.url) {
          openUrl(cmd.url, { newTab: Boolean(cmd.newTab) })
          return
        }
        if (cmd.type === "tabs") {
          if (cmd.tabAction === "new") newTab(cmd.url)
          else if (cmd.tabAction === "switch" && cmd.tabId) selectTab(cmd.tabId)
          else if (cmd.tabAction === "close") closeTab(cmd.tabId || activeTab().id)
        }
      })
      if (unsub) onCleanup(unsub)
    })

    // Agent activity status pill
    createEffect(() => {
      const unsub = platform.inbuiltBrowser?.onAgentStatus?.((status) => {
        setRuntime("agentStatus", { active: Boolean(status?.active), label: status?.label ?? "" })
      })
      if (unsub) onCleanup(unsub)
    })

    // Download progress notifications
    createEffect(() => {
      const unsub = platform.inbuiltBrowser?.onDownload?.((dl) => {
        if (!dl?.id) return
        setRuntime(
          "downloads",
          produce((draft) => {
            const idx = draft.findIndex((item) => item.id === dl.id)
            if (idx !== -1) draft[idx] = dl
            else draft.unshift(dl)
            if (draft.length > 20) draft.length = 20
          }),
        )
      })
      if (unsub) onCleanup(unsub)
    })

    // Global intra-app anchor click interception so clicking web links in chats/markdown opens inside our inbuilt browser.
    createEffect(() => {
      const onClick = (event: MouseEvent) => {
        if (event.defaultPrevented || event.button !== 0 || event.altKey) return
        const target = event.target
        if (!(target instanceof Element)) return
        if (target.closest("[data-inbuilt-browser]")) return
        const anchor = target.closest("a[href]")
        if (!(anchor instanceof HTMLAnchorElement)) return
        const href = anchor.getAttribute("href")?.trim()
        if (!href || !/^https?:\/\//i.test(href)) return
        event.preventDefault()
        event.stopPropagation()
        openUrl(href, { newTab: true })
      }
      document.addEventListener("click", onClick, true)
      onCleanup(() => document.removeEventListener("click", onClick, true))
    })

    // Global shortcut: Ctrl+Shift+B / Cmd+Shift+B toggles the right-pane inbuilt browser
    createEffect(() => {
      const onKeyDown = (event: KeyboardEvent) => {
        if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "b") {
          event.preventDefault()
          setPersisted("open", (v) => !v)
        }
      }
      window.addEventListener("keydown", onKeyDown)
      onCleanup(() => window.removeEventListener("keydown", onKeyDown))
    })

    createEffect(() => {
      if (persistedStore.open) {
        void refreshCookies(activeTab().url)
      }
      syncTabsToMain()
    })

    return {
      open: () => persistedStore.open,
      width: () => persistedStore.width,
      maximized: () => persistedStore.maximized,
      homeUrl: () => persistedStore.homeUrl || DEFAULT_HOME_URL,
      viewport: () => persistedStore.viewport || "desktop",
      tabs,
      tabIds,
      activeTabId,
      activeTab,
      getTab,
      getNavRequest,
      bookmarks: () => persistedStore.bookmarks,
      history: () => persistedStore.history,
      downloads: () => runtime.downloads,
      canReopenClosed: () => runtime.closedTabs.length > 0,
      cookieCount: () => runtime.cookieCount,
      agentStatus: () => runtime.agentStatus,
      toggle: () => setPersisted("open", (v) => !v),
      show: () => setPersisted("open", true),
      close: () => setPersisted("open", false),
      toggleMaximized: () => setPersisted("maximized", (v) => !v),
      setWidth,
      setViewport,
      setTabWebContentsId,
      openUrl,
      newTab,
      duplicateTab,
      togglePinTab,
      closeTab,
      reopenClosedTab,
      selectTab,
      updateTab,
      isBookmarked,
      toggleBookmark,
      recordHistory,
      mergeImportedData,
      clearHistory,
      clearBrowserStorage,
      refreshCookies,
      openExternally: (url: string) => {
        if (platform.openExternalDirect) platform.openExternalDirect(url)
        else window.open(url, "_blank", "noopener,noreferrer")
      },
    }
  },
})
