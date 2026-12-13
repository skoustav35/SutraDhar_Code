import { execFile } from "node:child_process"
import { stat } from "node:fs/promises"
import { basename, join } from "node:path"
import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from "electron"
import type { IpcMainEvent, IpcMainInvokeEvent } from "electron"
import type { DesktopMenuAction } from "@sutradhar/app/desktop-menu"
import { parseDesktopNativeBundle, type DesktopNativeBundle } from "@sutradhar/app/i18n/desktop-native"

import type { FatalRendererError, ServerReadyData, TitlebarTheme } from "../preload/types"
import { fetchAdviverseDisplayAd, sendAdviverseBeacon, type AdviverseMainFetchRequest } from "./adviverse-service"
import { runDesktopMenuAction } from "./desktop-menu-actions"
import { setForceFocus } from "./debug"
import { assertAttachmentBudget, createPickedFileAuthorizations } from "./attachment-picker"
import { getStore, removeStoreFileIfEmpty } from "./store"
import {
  clearInbuiltBrowserData,
  getInbuiltBrowserCookieCount,
  getPinchZoomEnabled,
  getWindowID,
  openExternalURL,
  openLocalFileURL,
  setPinchZoomEnabled,
  setTitlebar,
  updateTitlebar,
} from "./windows"
import {
  deleteInbuiltBrowserCookie,
  detectCdpEndpoint,
  detectDefaultBrowserProfiles,
  importInbuiltBrowserCookies,
  importProfileBookmarksAndHistory,
  launchBrowserForCdpSync,
  listInbuiltBrowserCookies,
  parseCookieTextOrJson,
  registerInbuiltBrowserTabs,
  setInbuiltBrowserCookie,
  syncCookiesFromCdp,
} from "./inbuilt-browser"
import type { UpdaterController } from "./updater-controller"
import { createUpdaterSubscriptions } from "./updater-subscriptions"
import { createDesktopDraftStore } from "./draft-store"
import { nativeT } from "./native-translations"
import {
  clearAgentMemoryStore,
  deleteAgentMemoryItem,
  getGlobalTokenAnalytics,
  loadAgentMemoryPayload,
  searchLocalChatRag,
  upsertAgentMemoryItem,
} from "./studio-data"

const pickerFilters = (ext?: string[]) => {
  if (!ext || ext.length === 0) return undefined
  return [{ name: nativeT("desktop.dialog.files"), extensions: ext }]
}

const pickedFiles = createPickedFileAuthorizations()

type Deps = {
  killSidecar: () => Promise<void> | void
  relaunch: () => void
  awaitInitialization: () => Promise<ServerReadyData>
  consumeInitialDeepLinks: () => Promise<string[]> | string[]
  getDefaultServerUrl: () => Promise<string | null> | string | null
  setDefaultServerUrl: (url: string | null) => Promise<void> | void
  isFirstLaunchOnboardingPending: () => Promise<boolean> | boolean
  finishFirstLaunchOnboarding: (createDefaultProject: boolean) => Promise<string | null> | string | null
  isOldLayoutEligible: () => Promise<boolean> | boolean
  getDisplayBackend: () => Promise<string | null>
  setDisplayBackend: (backend: string | null) => Promise<void> | void
  checkAppExists: (appName: string) => Promise<boolean> | boolean
  resolveAppPath: (appName: string) => Promise<string | null>
  updater: UpdaterController
  showUpdater: () => Promise<void> | void
  setBackgroundColor: (color: string) => void
  exportDebugLogs: () => Promise<string>
  recordFatalRendererError: (error: FatalRendererError) => Promise<void> | void
  setNativeTranslations: (bundle: DesktopNativeBundle) => void
  computerUse?: {
    status: () => Promise<unknown>
    stop: () => Promise<void>
    start: () => Promise<unknown>
    pause?: (reason?: string) => Promise<unknown>
    resume?: () => Promise<unknown>
    clearAudit?: () => Promise<unknown>
    capturePreview?: () => Promise<unknown>
    captureLiveFrame?: (maxWidth?: number, quality?: number) => Promise<unknown>
    executeLiveTool?: (name: string, args?: Record<string, unknown>) => Promise<unknown>
  }
  pet?: {
    open: (config?: Record<string, unknown>) => unknown
    close: () => unknown
    toggle: (config?: Record<string, unknown>) => unknown
    status: () => unknown
    setConfig: (config: Record<string, unknown>) => unknown
    syncSize?: (width: number, height: number) => void
    publishFeed: (feed: Record<string, unknown>) => void
    sendPrompt: (text: string, source: "text" | "voice") => void
    sendAction: (action: "stop_generation" | "open_studio" | "focus_main" | "pause_cu" | "resume_cu") => void
  }
  petVoice?: {
    health: () => Promise<unknown>
    synthesize: (input: { text: string; designId?: string; rate?: number; voiceName?: string }) => Promise<unknown>
    startListen: () => Promise<unknown>
    stopListen: () => Promise<unknown>
  }
}

export function registerIpcHandlers(deps: Deps) {
  const drafts = createDesktopDraftStore(join(app.getPath("userData"), "drafts.sqlite"))
  const updaterSubscriptions = createUpdaterSubscriptions()
  app.once("will-quit", updaterSubscriptions.clear)
  app.on("before-quit", () => drafts.flush())
  app.once("will-quit", () => drafts.close())
  app.on("browser-window-created", (_event, win) => win.on("session-end", () => drafts.flush()))

  ipcMain.handle("kill-sidecar", () => deps.killSidecar())
  ipcMain.handle("await-initialization", () => deps.awaitInitialization())
  ipcMain.handle("consume-initial-deep-links", () => deps.consumeInitialDeepLinks())
  ipcMain.handle("get-default-server-url", () => deps.getDefaultServerUrl())
  ipcMain.handle("set-default-server-url", (_event: IpcMainInvokeEvent, url: string | null) =>
    deps.setDefaultServerUrl(url),
  )
  ipcMain.handle("is-first-launch-onboarding-pending", () => deps.isFirstLaunchOnboardingPending())
  ipcMain.handle("finish-first-launch-onboarding", (_event: IpcMainInvokeEvent, createDefaultProject: boolean) =>
    deps.finishFirstLaunchOnboarding(createDefaultProject),
  )
  ipcMain.handle("is-old-layout-eligible", () => deps.isOldLayoutEligible())
  ipcMain.handle("get-display-backend", () => deps.getDisplayBackend())
  ipcMain.handle("set-display-backend", (_event: IpcMainInvokeEvent, backend: string | null) =>
    deps.setDisplayBackend(backend),
  )
  ipcMain.handle("check-app-exists", (_event: IpcMainInvokeEvent, appName: string) => deps.checkAppExists(appName))
  ipcMain.handle("resolve-app-path", (_event: IpcMainInvokeEvent, appName: string) => deps.resolveAppPath(appName))
  ipcMain.handle("updater-subscribe", (event) => {
    const id = event.sender.id
    updaterSubscriptions.set(
      id,
      deps.updater.subscribe((state) => {
        if (event.sender.isDestroyed()) return updaterSubscriptions.delete(id)
        event.sender.send("updater-state", state)
      }),
    )
    event.sender.once("destroyed", () => updaterSubscriptions.delete(id))
  })
  ipcMain.handle("updater-unsubscribe", (event) => updaterSubscriptions.delete(event.sender.id))
  ipcMain.handle("updater-check", () => deps.updater.check({ force: true }))
  ipcMain.handle("updater-install", () => deps.updater.install())
  ipcMain.handle("set-background-color", (_event: IpcMainInvokeEvent, color: string) => deps.setBackgroundColor(color))
  ipcMain.handle("export-debug-logs", () => deps.exportDebugLogs())
  ipcMain.handle("set-force-focus", (event: IpcMainInvokeEvent, enabled: boolean) =>
    setForceFocus(event.sender, enabled),
  )
  ipcMain.handle("record-fatal-renderer-error", (_event: IpcMainInvokeEvent, error: FatalRendererError) =>
    deps.recordFatalRendererError(error),
  )
  ipcMain.handle("set-native-translations", (event: IpcMainInvokeEvent, value: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || win.isDestroyed() || win.webContents !== event.sender || event.senderFrame !== event.sender.mainFrame) {
      throw new Error("Invalid native translation sender")
    }
    const bundle = parseDesktopNativeBundle(value)
    if (!bundle) throw new Error("Invalid native translation bundle")
    deps.setNativeTranslations(bundle)
  })
  ipcMain.handle("computer-use-status", () => deps.computerUse?.status() ?? { ready: false })
  ipcMain.handle("computer-use-start", () => deps.computerUse?.start())
  ipcMain.handle("computer-use-stop", () => deps.computerUse?.stop())
  ipcMain.handle("computer-use-pause", (_event: IpcMainInvokeEvent, reason?: string) =>
    deps.computerUse?.pause?.(reason) ?? { paused: true },
  )
  ipcMain.handle("computer-use-resume", () => deps.computerUse?.resume?.() ?? { paused: false })
  ipcMain.handle("computer-use-clear-audit", () => deps.computerUse?.clearAudit?.() ?? { cleared: true })
  ipcMain.handle("computer-use-capture-preview", () => deps.computerUse?.capturePreview?.() ?? { ok: false })
  ipcMain.handle(
    "computer-use-capture-live-frame",
    (_event: IpcMainInvokeEvent, maxWidth?: number, quality?: number) =>
      deps.computerUse?.captureLiveFrame?.(maxWidth, quality) ?? { ok: false },
  )
  ipcMain.handle(
    "computer-use-execute-live-tool",
    (_event: IpcMainInvokeEvent, name: string, args?: Record<string, unknown>) =>
      deps.computerUse?.executeLiveTool?.(name, args) ?? { ok: false, error: "Computer use unavailable" },
  )
  ipcMain.handle("pet-open", (_event: IpcMainInvokeEvent, config?: Record<string, unknown>) =>
    deps.pet?.open(config) ?? { open: false },
  )
  ipcMain.handle("pet-close", () => deps.pet?.close() ?? { open: false })
  ipcMain.handle("pet-toggle", (_event: IpcMainInvokeEvent, config?: Record<string, unknown>) =>
    deps.pet?.toggle(config) ?? { open: false },
  )
  ipcMain.handle("pet-status", () => deps.pet?.status() ?? { open: false })
  ipcMain.handle("pet-set-config", (_event: IpcMainInvokeEvent, config: Record<string, unknown>) =>
    deps.pet?.setConfig(config) ?? { open: false },
  )
  ipcMain.on("pet-sync-size", (_event: IpcMainEvent, payload: { width?: number; height?: number }) => {
    if (payload && typeof payload.width === "number" && typeof payload.height === "number") {
      deps.pet?.syncSize?.(payload.width, payload.height)
    }
  })
  ipcMain.on("pet-publish-feed", (_event: IpcMainEvent, feed: Record<string, unknown>) => {
    if (feed && typeof feed === "object") deps.pet?.publishFeed(feed)
  })
  ipcMain.on("pet-send-prompt", (_event: IpcMainEvent, payload: { text?: string; source?: "text" | "voice" }) => {
    if (payload && typeof payload.text === "string" && payload.text.trim()) {
      deps.pet?.sendPrompt(payload.text.trim(), payload.source === "voice" ? "voice" : "text")
    }
  })
  ipcMain.on(
    "pet-send-action",
    (_event: IpcMainEvent, payload: { action?: "stop_generation" | "open_studio" | "focus_main" | "pause_cu" | "resume_cu" }) => {
      const action = payload?.action
      if (!action) return
      if (action === "pause_cu") void deps.computerUse?.pause?.("Paused from Companion Pet")
      else if (action === "resume_cu") void deps.computerUse?.resume?.()
      deps.pet?.sendAction(action)
    },
  )
  ipcMain.handle("pet-voice-health", () => deps.petVoice?.health() ?? { ready: false, sttReady: false, voices: [] })
  ipcMain.handle(
    "pet-voice-synthesize",
    (_event: IpcMainInvokeEvent, input: { text: string; designId?: string; rate?: number; voiceName?: string }) =>
      deps.petVoice?.synthesize(input) ?? { ok: false },
  )
  ipcMain.handle("pet-voice-listen-start", () => deps.petVoice?.startListen() ?? { ok: false })
  ipcMain.handle("pet-voice-listen-stop", () => deps.petVoice?.stopListen() ?? { ok: true, listening: false })
  ipcMain.handle("agent-memory-get", () => loadAgentMemoryPayload())
  ipcMain.handle(
    "agent-memory-upsert",
    (_event: IpcMainInvokeEvent, input: { kind: "observation" | "mistake" | "upgrade"; item: Record<string, unknown> }) =>
      upsertAgentMemoryItem(input),
  )
  ipcMain.handle(
    "agent-memory-delete",
    (_event: IpcMainInvokeEvent, input: { kind: "observation" | "mistake" | "upgrade"; id: string }) =>
      deleteAgentMemoryItem(input),
  )
  ipcMain.handle("agent-memory-clear", () => clearAgentMemoryStore())
  ipcMain.handle("agent-memory-rag-search", (_event: IpcMainInvokeEvent, query: string, limit?: number) =>
    searchLocalChatRag(query, limit),
  )
  ipcMain.handle("token-analytics-global", () => getGlobalTokenAnalytics())
  ipcMain.handle("store-get", (_event: IpcMainInvokeEvent, name: string, key: string) => {
    try {
      const store = getStore(name)
      const value = store.get(key)
      if (value === undefined || value === null) return null
      return typeof value === "string" ? value : JSON.stringify(value)
    } catch {
      return null
    }
  })
  ipcMain.handle("store-set", (_event: IpcMainInvokeEvent, name: string, key: string, value: string) => {
    getStore(name).set(key, value)
  })
  ipcMain.handle("store-delete", (_event: IpcMainInvokeEvent, name: string, key: string) => {
    getStore(name).delete(key)
    void removeStoreFileIfEmpty(name)
  })
  ipcMain.handle("store-clear", (_event: IpcMainInvokeEvent, name: string) => {
    getStore(name).clear()
    void removeStoreFileIfEmpty(name)
  })
  ipcMain.handle("store-keys", (_event: IpcMainInvokeEvent, name: string) => {
    const store = getStore(name)
    return Object.keys(store.store)
  })
  ipcMain.handle("store-length", (_event: IpcMainInvokeEvent, name: string) => {
    const store = getStore(name)
    return Object.keys(store.store).length
  })
  ipcMain.handle("draft-get", (_event, key: string) => drafts.get(key))
  ipcMain.handle("draft-set", (_event, key: string, value: string) => drafts.set(key, value))
  ipcMain.handle("draft-delete", (_event, key: string) => drafts.set(key, null))
  ipcMain.handle("draft-blob-put", (_event, data: ArrayBuffer) => drafts.putBlob(new Uint8Array(data)))
  ipcMain.handle("draft-blob-get", (_event, id: string) => {
    const data = drafts.getBlob(id)
    return data ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : null
  })

  ipcMain.handle(
    "open-directory-picker",
    async (_event: IpcMainInvokeEvent, opts?: { multiple?: boolean; title?: string; defaultPath?: string }) => {
      const result = await dialog.showOpenDialog({
        properties: ["openDirectory", ...(opts?.multiple ? ["multiSelections" as const] : []), "createDirectory"],
        title: opts?.title ?? nativeT("desktop.dialog.chooseFolder"),
        defaultPath: opts?.defaultPath,
      })
      if (result.canceled) return null
      return opts?.multiple ? result.filePaths : result.filePaths[0]
    },
  )

  ipcMain.handle(
    "open-file-picker",
    async (
      event: IpcMainInvokeEvent,
      opts?: { multiple?: boolean; title?: string; defaultPath?: string; extensions?: string[] },
    ) => {
      const result = await dialog.showOpenDialog({
        properties: ["openFile", ...(opts?.multiple ? ["multiSelections" as const] : [])],
        title: opts?.title ?? nativeT("desktop.dialog.chooseFile"),
        defaultPath: opts?.defaultPath,
        filters: pickerFilters(opts?.extensions),
      })
      if (result.canceled) return null
      const files = await Promise.all(
        result.filePaths.map(async (filePath) => ({
          path: filePath,
          name: basename(filePath),
          size: (await stat(filePath)).size,
        })),
      )
      assertAttachmentBudget(files)
      const token = pickedFiles.add(event.sender.id, result.filePaths)
      return { token, files }
    },
  )

  ipcMain.handle("read-picked-file", async (event: IpcMainInvokeEvent, token: string, filePath: string) => {
    return pickedFiles.read(event.sender.id, token, filePath)
  })

  ipcMain.handle("release-picked-files", (event: IpcMainInvokeEvent, token: string) => {
    pickedFiles.release(event.sender.id, token)
  })

  ipcMain.handle(
    "save-file-picker",
    async (_event: IpcMainInvokeEvent, opts?: { title?: string; defaultPath?: string }) => {
      const result = await dialog.showSaveDialog({
        title: opts?.title ?? nativeT("desktop.dialog.saveFile"),
        defaultPath: opts?.defaultPath,
      })
      if (result.canceled) return null
      return result.filePath ?? null
    },
  )

  ipcMain.on("open-external", (event: IpcMainEvent, url: string) => {
    if (url.startsWith("http://") || url.startsWith("https://")) {
      if (!event.sender.isDestroyed()) {
        event.sender.send("inbuilt-browser-open-url", { url, newTab: true })
        return
      }
    }
    openExternalURL(url)
  })

  ipcMain.on("open-external-direct", (_event: IpcMainEvent, url: string) => {
    openExternalURL(url)
  })

  // Adviverse policy-compliant external click bridge: always open ad clicks in the
  // user's system default browser (http(s) only, never inside the inbuilt webview).
  ipcMain.handle("adviverse:openExternal", (_event: IpcMainInvokeEvent, url: unknown) => {
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return undefined
    return shell.openExternal(url)
  })

  ipcMain.handle("adviverse:fetchDisplayAd", (_event: IpcMainInvokeEvent, req: unknown) => {
    if (!req || typeof req !== "object") {
      return { ok: false, status: 400, noFillReason: "invalid_request", attempts: [] }
    }
    return fetchAdviverseDisplayAd(req as AdviverseMainFetchRequest)
  })

  ipcMain.handle("adviverse:beacon", (_event: IpcMainInvokeEvent, url: unknown, refererOrigin?: unknown) => {
    if (typeof url !== "string") return false
    return sendAdviverseBeacon(url, typeof refererOrigin === "string" ? refererOrigin : undefined)
  })

  ipcMain.handle("inbuilt-browser-clear-data", () => clearInbuiltBrowserData())

  ipcMain.handle("inbuilt-browser-cookie-count", (_event: IpcMainInvokeEvent, url?: string) =>
    getInbuiltBrowserCookieCount(url),
  )

  ipcMain.handle("inbuilt-browser-list-cookies", (_event: IpcMainInvokeEvent, input?: { url?: string; domain?: string }) =>
    listInbuiltBrowserCookies(input),
  )

  ipcMain.handle(
    "inbuilt-browser-set-cookie",
    (
      _event: IpcMainInvokeEvent,
      input: {
        url?: string
        name: string
        value: string
        domain?: string
        path?: string
        secure?: boolean
        httpOnly?: boolean
        sameSite?: "unspecified" | "no_restriction" | "lax" | "strict"
        expirationDate?: number
      },
    ) => setInbuiltBrowserCookie(input),
  )

  ipcMain.handle("inbuilt-browser-delete-cookie", (_event: IpcMainInvokeEvent, url: string, name: string) =>
    deleteInbuiltBrowserCookie(url, name),
  )

  ipcMain.handle("inbuilt-browser-import-cookies-text", (_event: IpcMainInvokeEvent, raw: string) => {
    const parsed = parseCookieTextOrJson(raw)
    return importInbuiltBrowserCookies(
      parsed.map((item: Record<string, unknown>) => ({
        name: String(item.name ?? ""),
        value: String(item.value ?? ""),
        domain: typeof item.domain === "string" ? item.domain : undefined,
        url: typeof item.url === "string" ? item.url : undefined,
        path: typeof item.path === "string" ? item.path : "/",
        secure: Boolean(item.secure),
        httpOnly: Boolean(item.httpOnly),
        sameSite: typeof item.sameSite === "string" ? item.sameSite : "unspecified",
        expirationDate: typeof item.expirationDate === "number" ? item.expirationDate : undefined,
      })),
    )
  })

  ipcMain.handle("inbuilt-browser-detect-profiles", () => detectDefaultBrowserProfiles())

  ipcMain.handle("inbuilt-browser-import-profile", (_event: IpcMainInvokeEvent, profilePath: string) =>
    importProfileBookmarksAndHistory(profilePath),
  )

  ipcMain.handle("inbuilt-browser-detect-cdp", () => detectCdpEndpoint())

  ipcMain.handle("inbuilt-browser-sync-cdp-cookies", (_event: IpcMainInvokeEvent, port?: number) =>
    syncCookiesFromCdp(port ?? 9222),
  )

  ipcMain.handle(
    "inbuilt-browser-launch-cdp-sync",
    (_event: IpcMainInvokeEvent, input: { executablePath?: string; profileDir?: string; port?: number }) =>
      launchBrowserForCdpSync(input),
  )

  ipcMain.on("inbuilt-browser-register-tabs", (_event: IpcMainEvent, payload: any) => {
    registerInbuiltBrowserTabs(payload)
  })

  ipcMain.on("open-local-file", (_event: IpcMainEvent, url: string) => {
    openLocalFileURL(url)
  })

  ipcMain.handle("open-path", async (_event: IpcMainInvokeEvent, path: string, app?: string) => {
    if (!app) return shell.openPath(path)
    await new Promise<void>((resolve, reject) => {
      const [cmd, args] =
        process.platform === "darwin" ? (["open", ["-a", app, path]] as const) : ([app, [path]] as const)
      execFile(cmd, args, { windowsHide: true }, (err) => (err ? reject(err) : resolve()))
    })
  })

  ipcMain.handle("reveal-path", async (_event: IpcMainInvokeEvent, path: string) => {
    const exists = await stat(path).then(
      () => true,
      () => false,
    )
    if (!exists) return false
    shell.showItemInFolder(path)
    return true
  })

  ipcMain.handle("read-clipboard-image", () => {
    const image = clipboard.readImage()
    if (image.isEmpty()) return null
    const buffer = image.toPNG().buffer
    const size = image.getSize()
    return { buffer, width: size.width, height: size.height }
  })

  ipcMain.handle("get-window-id", (event: IpcMainInvokeEvent) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) throw new Error("Window not found")
    const id = getWindowID(win)
    if (!id) throw new Error("Window ID not found")
    return id
  })

  ipcMain.handle("get-window-focused", (event: IpcMainInvokeEvent) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    return win?.isFocused() ?? false
  })

  ipcMain.handle("get-window-fullscreen", (event: IpcMainInvokeEvent) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    return win?.isFullScreen() ?? false
  })

  ipcMain.handle("set-window-focus", (event: IpcMainInvokeEvent) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    win?.focus()
  })

  ipcMain.handle("show-window", (event: IpcMainInvokeEvent) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    win?.show()
  })

  ipcMain.on("relaunch", () => {
    deps.relaunch()
  })

  ipcMain.handle("get-zoom-factor", (event: IpcMainInvokeEvent) => event.sender.getZoomFactor())
  ipcMain.handle("set-zoom-factor", (event: IpcMainInvokeEvent, factor: number) => {
    event.sender.setZoomFactor(factor)
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    updateTitlebar(win)
  })
  ipcMain.handle("get-pinch-zoom-enabled", () => getPinchZoomEnabled())
  ipcMain.handle("set-pinch-zoom-enabled", (_event: IpcMainInvokeEvent, enabled: boolean) => {
    setPinchZoomEnabled(enabled)
  })
  ipcMain.handle("set-titlebar", (event: IpcMainInvokeEvent, theme: TitlebarTheme) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return
    setTitlebar(win, theme)
  })
  ipcMain.handle("run-desktop-menu-action", (event: IpcMainInvokeEvent, action: DesktopMenuAction) => {
    runDesktopMenuAction(BrowserWindow.fromWebContents(event.sender), action, {
      checkForUpdates: () => void deps.showUpdater(),
      relaunch: deps.relaunch,
    })
  })
}

export function sendMenuCommand(win: BrowserWindow, id: string) {
  win.webContents.send("menu-command", id)
}

export function sendDeepLinks(win: BrowserWindow, urls: string[]) {
  win.webContents.send("deep-link", urls)
}
