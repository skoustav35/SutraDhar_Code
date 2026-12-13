import { contextBridge, ipcRenderer, webUtils } from "electron"
import type { ElectronAPI, WslServersEvent } from "./types"
import type { UpdaterState } from "@sutradhar/app/updater"

const updaterCallbacks = new Set<(state: UpdaterState) => void>()
let updaterState: UpdaterState | undefined
let updaterSubscription: Promise<void> | undefined
const updaterHandler = (_: unknown, state: UpdaterState) => {
  updaterState = state
  updaterCallbacks.forEach((callback) => callback(state))
}

const api: ElectronAPI = {
  killSidecar: () => ipcRenderer.invoke("kill-sidecar"),
  installCli: () => ipcRenderer.invoke("install-cli"),
  awaitInitialization: () => ipcRenderer.invoke("await-initialization"),
  wslServers: {
    getState: () => ipcRenderer.invoke("wsl-servers-get-state"),
    subscribe: (cb) => {
      const handler = (_: unknown, event: WslServersEvent) => cb(event)
      ipcRenderer.on("wsl-servers-event", handler)
      void ipcRenderer.invoke("wsl-servers-subscribe")
      return () => {
        ipcRenderer.removeListener("wsl-servers-event", handler)
        void ipcRenderer.invoke("wsl-servers-unsubscribe")
      }
    },
    probeRuntime: () => ipcRenderer.invoke("wsl-servers-probe-runtime"),
    refreshDistros: () => ipcRenderer.invoke("wsl-servers-refresh-distros"),
    installWsl: () => ipcRenderer.invoke("wsl-servers-install-wsl"),
    installDistro: (name) => ipcRenderer.invoke("wsl-servers-install-distro", name),
    probeAddable: (distros) => ipcRenderer.invoke("wsl-servers-probe-addable", distros),
    installSutradhar: (name) => ipcRenderer.invoke("wsl-servers-install-sutradhar", name),
    openTerminal: (name) => ipcRenderer.invoke("wsl-servers-open-terminal", name),
    addServer: (distro) => ipcRenderer.invoke("wsl-servers-add", distro),
    removeServer: (id) => ipcRenderer.invoke("wsl-servers-remove", id),
    startServer: (id) => ipcRenderer.invoke("wsl-servers-start", id),
  },
  updater: {
    subscribe: async (cb) => {
      updaterCallbacks.add(cb)
      if (updaterState) cb(updaterState)
      if (!updaterSubscription) {
        ipcRenderer.on("updater-state", updaterHandler)
        updaterSubscription = ipcRenderer.invoke("updater-subscribe")
      }
      await updaterSubscription
      return () => {
        updaterCallbacks.delete(cb)
        if (updaterCallbacks.size > 0) return
        ipcRenderer.removeListener("updater-state", updaterHandler)
        updaterSubscription = undefined
        void ipcRenderer.invoke("updater-unsubscribe")
      }
    },
    check: () => ipcRenderer.invoke("updater-check"),
    install: () => ipcRenderer.invoke("updater-install"),
  },
  consumeInitialDeepLinks: () => ipcRenderer.invoke("consume-initial-deep-links"),
  getDefaultServerUrl: () => ipcRenderer.invoke("get-default-server-url"),
  setDefaultServerUrl: (url) => ipcRenderer.invoke("set-default-server-url", url),
  isFirstLaunchOnboardingPending: () => ipcRenderer.invoke("is-first-launch-onboarding-pending"),
  finishFirstLaunchOnboarding: (createDefaultProject) =>
    ipcRenderer.invoke("finish-first-launch-onboarding", createDefaultProject),
  isOldLayoutEligible: () => ipcRenderer.invoke("is-old-layout-eligible"),
  getDisplayBackend: () => ipcRenderer.invoke("get-display-backend"),
  setDisplayBackend: (backend) => ipcRenderer.invoke("set-display-backend", backend),
  checkAppExists: (appName) => ipcRenderer.invoke("check-app-exists", appName),
  resolveAppPath: (appName) => ipcRenderer.invoke("resolve-app-path", appName),
  storeGet: (name, key) => ipcRenderer.invoke("store-get", name, key),
  storeSet: (name, key, value) => ipcRenderer.invoke("store-set", name, key, value),
  storeDelete: (name, key) => ipcRenderer.invoke("store-delete", name, key),
  storeClear: (name) => ipcRenderer.invoke("store-clear", name),
  storeKeys: (name) => ipcRenderer.invoke("store-keys", name),
  storeLength: (name) => ipcRenderer.invoke("store-length", name),
  draftGet: (key) => ipcRenderer.invoke("draft-get", key),
  draftSet: (key, value) => ipcRenderer.invoke("draft-set", key, value),
  draftDelete: (key) => ipcRenderer.invoke("draft-delete", key),
  draftBlobPut: (data) => ipcRenderer.invoke("draft-blob-put", data),
  draftBlobGet: (id) => ipcRenderer.invoke("draft-blob-get", id),

  getWindowID: () => ipcRenderer.invoke("get-window-id"),
  onMenuCommand: (cb) => {
    const handler = (_: unknown, id: string) => cb(id)
    ipcRenderer.on("menu-command", handler)
    return () => ipcRenderer.removeListener("menu-command", handler)
  },
  onDeepLink: (cb) => {
    const handler = (_: unknown, urls: string[]) => cb(urls)
    ipcRenderer.on("deep-link", handler)
    return () => ipcRenderer.removeListener("deep-link", handler)
  },

  openDirectoryPicker: (opts) => ipcRenderer.invoke("open-directory-picker", opts),
  openFilePicker: (opts) => ipcRenderer.invoke("open-file-picker", opts),
  readPickedFile: (token, path) => ipcRenderer.invoke("read-picked-file", token, path),
  releasePickedFiles: (token) => ipcRenderer.invoke("release-picked-files", token),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  saveFilePicker: (opts) => ipcRenderer.invoke("save-file-picker", opts),
  openExternal: (url) => ipcRenderer.send("open-external", url),
  openExternalDirect: (url) => ipcRenderer.send("open-external-direct", url),
  openLocalFile: (url) => ipcRenderer.send("open-local-file", url),
  openPath: (path, app) => ipcRenderer.invoke("open-path", path, app),
  revealPath: (path) => ipcRenderer.invoke("reveal-path", path),
  readClipboardImage: () => ipcRenderer.invoke("read-clipboard-image"),
  getWindowFocused: () => ipcRenderer.invoke("get-window-focused"),
  getWindowFullscreen: () => ipcRenderer.invoke("get-window-fullscreen"),
  onWindowFullscreenChanged: (cb) => {
    const handler = (_: unknown, fullscreen: boolean) => cb(fullscreen)
    ipcRenderer.on("window-fullscreen-changed", handler)
    return () => ipcRenderer.removeListener("window-fullscreen-changed", handler)
  },
  setWindowFocus: () => ipcRenderer.invoke("set-window-focus"),
  showWindow: () => ipcRenderer.invoke("show-window"),
  relaunch: () => ipcRenderer.send("relaunch"),
  getZoomFactor: () => ipcRenderer.invoke("get-zoom-factor"),
  setZoomFactor: (factor) => ipcRenderer.invoke("set-zoom-factor", factor),
  getPinchZoomEnabled: () => ipcRenderer.invoke("get-pinch-zoom-enabled"),
  setPinchZoomEnabled: (enabled) => ipcRenderer.invoke("set-pinch-zoom-enabled", enabled),
  onPinchZoomEnabledChanged: (cb) => {
    const handler = (_: unknown, enabled: boolean) => cb(enabled)
    ipcRenderer.on("pinch-zoom-enabled-changed", handler)
    return () => ipcRenderer.removeListener("pinch-zoom-enabled-changed", handler)
  },
  onZoomFactorChanged: (cb) => {
    const handler = (_: unknown, factor: number) => cb(factor)
    ipcRenderer.on("zoom-factor-changed", handler)
    return () => ipcRenderer.removeListener("zoom-factor-changed", handler)
  },
  setTitlebar: (theme) => ipcRenderer.invoke("set-titlebar", theme),
  runDesktopMenuAction: (action) => ipcRenderer.invoke("run-desktop-menu-action", action),
  setBackgroundColor: (color: string) => ipcRenderer.invoke("set-background-color", color),
  exportDebugLogs: () => ipcRenderer.invoke("export-debug-logs"),
  setForceFocus: (enabled) => ipcRenderer.invoke("set-force-focus", enabled),
  recordFatalRendererError: (error) => ipcRenderer.invoke("record-fatal-renderer-error", error),
  setNativeTranslations: (bundle) => ipcRenderer.invoke("set-native-translations", bundle),
  computerUse: {
    status: () => ipcRenderer.invoke("computer-use-status"),
    start: () => ipcRenderer.invoke("computer-use-start"),
    stop: () => ipcRenderer.invoke("computer-use-stop"),
    pause: (reason?: string) => ipcRenderer.invoke("computer-use-pause", reason),
    resume: () => ipcRenderer.invoke("computer-use-resume"),
    clearAudit: () => ipcRenderer.invoke("computer-use-clear-audit"),
    capturePreview: () => ipcRenderer.invoke("computer-use-capture-preview"),
    captureLiveFrame: (maxWidth?: number, quality?: number) =>
      ipcRenderer.invoke("computer-use-capture-live-frame", maxWidth, quality),
    executeLiveTool: (name: string, args?: Record<string, unknown>) =>
      ipcRenderer.invoke("computer-use-execute-live-tool", name, args),
  },
  pet: {
    open: (config) => ipcRenderer.invoke("pet-open", config),
    close: () => ipcRenderer.invoke("pet-close"),
    toggle: (config) => ipcRenderer.invoke("pet-toggle", config),
    status: () => ipcRenderer.invoke("pet-status"),
    setConfig: (config) => ipcRenderer.invoke("pet-set-config", config),
    syncSize: (width, height) => ipcRenderer.send("pet-sync-size", { width, height }),
    publishFeed: (feed) => ipcRenderer.send("pet-publish-feed", feed),
    sendPrompt: (text, source) => ipcRenderer.send("pet-send-prompt", { text, source }),
    sendAction: (action) => ipcRenderer.send("pet-send-action", { action }),
    onStateChanged: (cb) => {
      const handler = (_: unknown, payload: { open: boolean; config?: Record<string, unknown>; feed?: Record<string, unknown> }) =>
        cb(payload)
      ipcRenderer.on("pet-state-changed", handler)
      return () => ipcRenderer.removeListener("pet-state-changed", handler)
    },
    onFeedUpdated: (cb) => {
      const handler = (_: unknown, feed: Record<string, unknown>) => cb(feed)
      ipcRenderer.on("pet-feed-updated", handler)
      return () => ipcRenderer.removeListener("pet-feed-updated", handler)
    },
    onPromptFromPet: (cb) => {
      const handler = (_: unknown, payload: { text: string; source: "text" | "voice" }) => cb(payload)
      ipcRenderer.on("pet-prompt-from-pet", handler)
      return () => ipcRenderer.removeListener("pet-prompt-from-pet", handler)
    },
    onActionFromPet: (cb) => {
      const handler = (
        _: unknown,
        payload: { action: "stop_generation" | "open_studio" | "focus_main" | "pause_cu" | "resume_cu" },
      ) => cb(payload)
      ipcRenderer.on("pet-action-from-pet", handler)
      return () => ipcRenderer.removeListener("pet-action-from-pet", handler)
    },
  },
  petVoice: {
    health: () => ipcRenderer.invoke("pet-voice-health"),
    synthesize: (input) => ipcRenderer.invoke("pet-voice-synthesize", input),
    startListen: () => ipcRenderer.invoke("pet-voice-listen-start"),
    stopListen: () => ipcRenderer.invoke("pet-voice-listen-stop"),
    onEvent: (cb) => {
      const handler = (_: unknown, ev: any) => cb(ev)
      ipcRenderer.on("pet-voice-event", handler)
      return () => ipcRenderer.removeListener("pet-voice-event", handler)
    },
  },
  agentMemory: {
    get: () => ipcRenderer.invoke("agent-memory-get"),
    upsert: (input) => ipcRenderer.invoke("agent-memory-upsert", input),
    remove: (input) => ipcRenderer.invoke("agent-memory-delete", input),
    clear: () => ipcRenderer.invoke("agent-memory-clear"),
    searchChatRag: (query, limit) => ipcRenderer.invoke("agent-memory-rag-search", query, limit),
  },
  tokenAnalytics: {
    global: () => ipcRenderer.invoke("token-analytics-global"),
  },
  inbuiltBrowser: {
    clearData: () => ipcRenderer.invoke("inbuilt-browser-clear-data"),
    getCookieCount: (url) => ipcRenderer.invoke("inbuilt-browser-cookie-count", url),
    listCookies: (input) => ipcRenderer.invoke("inbuilt-browser-list-cookies", input),
    setCookie: (input) => ipcRenderer.invoke("inbuilt-browser-set-cookie", input),
    deleteCookie: (url, name) => ipcRenderer.invoke("inbuilt-browser-delete-cookie", url, name),
    importCookiesText: (raw) => ipcRenderer.invoke("inbuilt-browser-import-cookies-text", raw),
    detectProfiles: () => ipcRenderer.invoke("inbuilt-browser-detect-profiles"),
    importProfile: (profilePath) => ipcRenderer.invoke("inbuilt-browser-import-profile", profilePath),
    detectCdp: () => ipcRenderer.invoke("inbuilt-browser-detect-cdp"),
    syncCdpCookies: (port) => ipcRenderer.invoke("inbuilt-browser-sync-cdp-cookies", port),
    launchCdpSync: (input) => ipcRenderer.invoke("inbuilt-browser-launch-cdp-sync", input),
    registerTabs: (payload) => ipcRenderer.send("inbuilt-browser-register-tabs", payload),
    onOpenUrl: (cb) => {
      const handler = (_: unknown, payload: { url: string; newTab?: boolean }) => cb(payload)
      ipcRenderer.on("inbuilt-browser-open-url", handler)
      return () => ipcRenderer.removeListener("inbuilt-browser-open-url", handler)
    },
    onAgentCommand: (cb) => {
      const handler = (
        _: unknown,
        payload: { type: "open" | "tabs" | "ensure-open"; url?: string; newTab?: boolean; tabAction?: string; tabId?: string },
      ) => cb(payload)
      ipcRenderer.on("inbuilt-browser-agent-command", handler)
      return () => ipcRenderer.removeListener("inbuilt-browser-agent-command", handler)
    },
    onAgentStatus: (cb) => {
      const handler = (_: unknown, payload: { active: boolean; label: string }) => cb(payload)
      ipcRenderer.on("inbuilt-browser-agent-status", handler)
      return () => ipcRenderer.removeListener("inbuilt-browser-agent-status", handler)
    },
    onDownload: (cb) => {
      const handler = (
        _: unknown,
        payload: {
          id: string
          filename: string
          url: string
          totalBytes: number
          receivedBytes: number
          savePath?: string
          state: string
        },
      ) => cb(payload)
      ipcRenderer.on("inbuilt-browser-download", handler)
      return () => ipcRenderer.removeListener("inbuilt-browser-download", handler)
    },
  },
}

contextBridge.exposeInMainWorld("api", api)
contextBridge.exposeInMainWorld("adviverse", {
  openExternal: (url: string) => ipcRenderer.invoke("adviverse:openExternal", url),
  fetchDisplayAd: (req: unknown) => ipcRenderer.invoke("adviverse:fetchDisplayAd", req),
  beacon: (url: string, refererOrigin?: string) => ipcRenderer.invoke("adviverse:beacon", url, refererOrigin),
})
