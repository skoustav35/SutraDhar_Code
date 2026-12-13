import type { DesktopMenuAction } from "@sutradhar/app/desktop-menu"
import type { WslServersPlatform } from "@sutradhar/app/wsl/types"
import type { UpdaterState } from "@sutradhar/app/updater"
import type { DesktopNativeBundle } from "@sutradhar/app/i18n/desktop-native"
export type {
  WslDistroProbe,
  WslInstalledDistro,
  WslJob,
  WslOnlineDistro,
  WslSutradharCheck,
  WslRuntimeCheck,
  WslServerConfig,
  WslServerItem,
  WslServerRuntime,
  WslServersEvent,
  WslServersState,
} from "@sutradhar/app/wsl/types"

export type ServerReadyData = {
  url: string
  username: string | null
  password: string | null
}

export type WslServersAPI = WslServersPlatform
export type UpdaterAPI = {
  subscribe: (cb: (state: UpdaterState) => void) => Promise<() => void>
  check: () => Promise<UpdaterState>
  install: () => Promise<void>
}

export type LinuxDisplayBackend = "wayland" | "auto"
export type TitlebarTheme = {
  mode: "light" | "dark"
  scheme?: "system" | "light" | "dark"
}
export type FatalRendererError = {
  error: string
  url: string
  version?: string
  platform: string
  os?: string
}
export type ComputerUseAuditEntry = {
  id: string
  timestamp: number
  source?: "desktop" | "browser"
  action: string
  summary: string
  ok: boolean
  durationMs: number
  screenshotDataUrl?: string
}

export type AgentMemoryObservation = {
  id: string
  category: "preference" | "workflow" | "tech_stack" | "design_taste" | "project" | "communication" | "general"
  fact: string
  confidence: "low" | "medium" | "high"
  tags: string[]
  createdAt: number
  updatedAt: number
  hits: number
}

export type AgentMemoryMistake = {
  id: string
  mistake: string
  rootCause: string
  correction: string
  ruleToFollow: string
  severity: "low" | "medium" | "high" | "critical"
  tags: string[]
  createdAt: number
  updatedAt: number
  occurrences: number
}

export type AgentMemoryUpgrade = {
  id: string
  title: string
  lesson: string
  whenToApply: string
  tags: string[]
  createdAt: number
  updatedAt: number
}

export type AgentMemoryPayload = {
  store: {
    version: 1
    updatedAt: number
    observations: AgentMemoryObservation[]
    mistakes: AgentMemoryMistake[]
    upgrades: AgentMemoryUpgrade[]
  }
  jsonPath: string
  markdownPath: string
}

export type ChatRagSearchHit = {
  sessionId: string
  sessionTitle: string
  directory: string
  role: string
  timestamp: number
  snippet: string
  score: number
}

export type GlobalTokenAnalytics = {
  scannedDatabases: number
  totals: {
    sessions: number
    turns: number
    input: number
    output: number
    reasoning: number
    cacheRead: number
    cacheWrite: number
    grandTotal: number
    cost: number
    cacheHitPct: number
  }
  byModel: Array<{
    model: string
    provider: string
    turns: number
    input: number
    output: number
    reasoning: number
    cacheRead: number
    total: number
    cost: number
  }>
  daily: Array<{
    date: string
    label: string
    input: number
    output: number
    total: number
    cost: number
    turns: number
  }>
  topSessions: Array<{
    id: string
    title: string
    directory: string
    updatedAt: number
    turns: number
    input: number
    output: number
    cacheRead: number
    total: number
    cost: number
  }>
}

export type ComputerUseStatus = {
  ready: boolean
  endpoint?: string
  paused?: boolean
  pauseReason?: string
  browser?: { ready: boolean; backend: string }
  desktop?: {
    ready: boolean
    backend: string | null
    platform: string
    ocrAvailable?: boolean
    features?: string[]
  }
  clipboardSlotCount?: number
  activePlan?: unknown
  auditLog?: ComputerUseAuditEntry[]
}

export type PetDesktopAPI = {
  open: (config?: Record<string, unknown>) => Promise<{ open: boolean; config?: Record<string, unknown>; feed?: Record<string, unknown> }>
  close: () => Promise<{ open: boolean; config?: Record<string, unknown> }>
  toggle: (config?: Record<string, unknown>) => Promise<{ open: boolean; config?: Record<string, unknown> }>
  status: () => Promise<{ open: boolean; config?: Record<string, unknown>; feed?: Record<string, unknown> }>
  setConfig: (config: Record<string, unknown>) => Promise<{ open: boolean; config?: Record<string, unknown> }>
  syncSize?: (width: number, height: number) => void
  publishFeed: (feed: Record<string, unknown>) => void
  sendPrompt: (text: string, source: "text" | "voice") => void
  sendAction: (action: "stop_generation" | "open_studio" | "focus_main" | "pause_cu" | "resume_cu") => void
  onStateChanged: (cb: (payload: { open: boolean; config?: Record<string, unknown>; feed?: Record<string, unknown> }) => void) => () => void
  onFeedUpdated: (cb: (feed: Record<string, unknown>) => void) => () => void
  onPromptFromPet: (cb: (payload: { text: string; source: "text" | "voice" }) => void) => () => void
  onActionFromPet: (
    cb: (payload: { action: "stop_generation" | "open_studio" | "focus_main" | "pause_cu" | "resume_cu" }) => void,
  ) => () => void
}

export type PetVoiceEventPayload =
  | { event: "listening"; active: boolean; recognizer?: string }
  | { event: "audio_level"; level: number }
  | { event: "interim"; text: string }
  | { event: "final"; text: string; confidence?: number }
  | { event: "error"; message: string }

export type PetVoiceDesktopAPI = {
  health: () => Promise<{
    ready: boolean
    sttReady: boolean
    recognizers?: string[]
    voices?: Array<{ name: string; lang: string; gender: string; id: string }>
  }>
  synthesize: (input: { text: string; designId?: string; rate?: number; voiceName?: string }) => Promise<{
    ok: boolean
    mime?: string
    base64?: string
    voice?: string
    engine?: string
    error?: string
  }>
  startListen: () => Promise<{ ok: boolean; listening?: boolean; recognizer?: string; error?: string }>
  stopListen: () => Promise<{ ok: boolean; listening?: boolean }>
  onEvent: (cb: (event: PetVoiceEventPayload) => void) => () => void
}

export type ElectronAPI = {
  killSidecar: () => Promise<void>
  installCli: () => Promise<string>
  awaitInitialization: () => Promise<ServerReadyData>
  wslServers: WslServersAPI
  updater: UpdaterAPI
  consumeInitialDeepLinks: () => Promise<string[]>
  getDefaultServerUrl: () => Promise<string | null>
  setDefaultServerUrl: (url: string | null) => Promise<void>
  isFirstLaunchOnboardingPending: () => Promise<boolean>
  finishFirstLaunchOnboarding: (createDefaultProject: boolean) => Promise<string | null>
  isOldLayoutEligible: () => Promise<boolean>
  getDisplayBackend: () => Promise<LinuxDisplayBackend | null>
  setDisplayBackend: (backend: LinuxDisplayBackend | null) => Promise<void>
  checkAppExists: (appName: string) => Promise<boolean>
  resolveAppPath: (appName: string) => Promise<string | null>
  storeGet: (name: string, key: string) => Promise<string | null>
  storeSet: (name: string, key: string, value: string) => Promise<void>
  storeDelete: (name: string, key: string) => Promise<void>
  storeClear: (name: string) => Promise<void>
  storeKeys: (name: string) => Promise<string[]>
  storeLength: (name: string) => Promise<number>
  draftGet: (key: string) => Promise<string | null>
  draftSet: (key: string, value: string) => Promise<void>
  draftDelete: (key: string) => Promise<void>
  draftBlobPut: (data: ArrayBuffer) => Promise<string>
  draftBlobGet: (id: string) => Promise<ArrayBuffer | null>

  getWindowID: () => Promise<string>
  onMenuCommand: (cb: (id: string) => void) => () => void
  onDeepLink: (cb: (urls: string[]) => void) => () => void

  openDirectoryPicker: (opts?: {
    multiple?: boolean
    title?: string
    defaultPath?: string
  }) => Promise<string | string[] | null>
  openFilePicker: (opts?: {
    multiple?: boolean
    title?: string
    defaultPath?: string
    extensions?: string[]
  }) => Promise<{ token: string; files: { path: string; name: string; size: number }[] } | null>
  readPickedFile: (token: string, path: string) => Promise<ArrayBuffer>
  releasePickedFiles: (token: string) => Promise<void>
  getPathForFile: (file: File) => string
  saveFilePicker: (opts?: { title?: string; defaultPath?: string }) => Promise<string | null>
  openExternal: (url: string) => void
  openExternalDirect: (url: string) => void
  openLocalFile: (url: string) => void
  openPath: (path: string, app?: string) => Promise<void>
  revealPath: (path: string) => Promise<boolean>
  readClipboardImage: () => Promise<{ buffer: ArrayBuffer; width: number; height: number } | null>
  getWindowFocused: () => Promise<boolean>
  getWindowFullscreen: () => Promise<boolean>
  onWindowFullscreenChanged: (cb: (fullscreen: boolean) => void) => () => void
  setWindowFocus: () => Promise<void>
  showWindow: () => Promise<void>
  relaunch: () => void
  getZoomFactor: () => Promise<number>
  setZoomFactor: (factor: number) => Promise<void>
  getPinchZoomEnabled: () => Promise<boolean>
  setPinchZoomEnabled: (enabled: boolean) => Promise<void>
  onPinchZoomEnabledChanged: (cb: (enabled: boolean) => void) => () => void
  onZoomFactorChanged: (cb: (factor: number) => void) => () => void
  setTitlebar: (theme: TitlebarTheme) => Promise<void>
  runDesktopMenuAction: (action: DesktopMenuAction) => Promise<void>
  setBackgroundColor: (color: string) => Promise<void>
  exportDebugLogs: () => Promise<string>
  setForceFocus: (enabled: boolean) => Promise<void>
  recordFatalRendererError: (error: FatalRendererError) => Promise<void>
  setNativeTranslations: (bundle: DesktopNativeBundle) => Promise<void>
  computerUse: {
    status: () => Promise<ComputerUseStatus>
    start: () => Promise<unknown>
    stop: () => Promise<void>
    pause: (reason?: string) => Promise<unknown>
    resume: () => Promise<unknown>
    clearAudit: () => Promise<unknown>
    capturePreview: () => Promise<unknown>
    captureLiveFrame: (
      maxWidth?: number,
      quality?: number,
    ) => Promise<{
      ok: boolean
      mime?: string
      base64?: string
      width?: number
      height?: number
      imageWidth?: number
      imageHeight?: number
      cursorX?: number
      cursorY?: number
    }>
    executeLiveTool: (name: string, args?: Record<string, unknown>) => Promise<Record<string, unknown>>
  }
  pet: PetDesktopAPI
  petVoice: PetVoiceDesktopAPI
  agentMemory: {
    get: () => Promise<AgentMemoryPayload>
    upsert: (input: {
      kind: "observation" | "mistake" | "upgrade"
      item: Record<string, unknown>
    }) => Promise<AgentMemoryPayload>
    remove: (input: { kind: "observation" | "mistake" | "upgrade"; id: string }) => Promise<AgentMemoryPayload>
    clear: () => Promise<AgentMemoryPayload>
    searchChatRag: (query: string, limit?: number) => Promise<ChatRagSearchHit[]>
  }
  tokenAnalytics: {
    global: () => Promise<GlobalTokenAnalytics>
  }
  inbuiltBrowser: {
    clearData: () => Promise<void>
    getCookieCount: (url?: string) => Promise<number>
    listCookies: (input?: { url?: string; domain?: string }) => Promise<
      Array<{
        name: string
        value: string
        domain: string
        path: string
        secure: boolean
        httpOnly: boolean
        sameSite: string
        expirationDate?: number
      }>
    >
    setCookie: (input: {
      url?: string
      name: string
      value: string
      domain?: string
      path?: string
      secure?: boolean
      httpOnly?: boolean
      sameSite?: "unspecified" | "no_restriction" | "lax" | "strict"
      expirationDate?: number
    }) => Promise<void>
    deleteCookie: (url: string, name: string) => Promise<void>
    importCookiesText: (raw: string) => Promise<{ imported: number; skipped: number }>
    detectProfiles: () => Promise<
      Array<{
        id: string
        browserId: "chrome" | "edge" | "brave" | "arc" | "vivaldi" | "chromium"
        browserName: string
        profileDir: string
        profileName: string
        accountEmail?: string
        profilePath: string
        hasBookmarks: boolean
        hasHistory: boolean
        executablePath?: string
      }>
    >
    importProfile: (profilePath: string) => Promise<{
      bookmarks: Array<{ url: string; title: string; folder?: string; createdAt: number }>
      history: Array<{ url: string; title: string; visitedAt: number }>
    }>
    detectCdp: () => Promise<{ port: number; browser?: string; wsUrl?: string } | null>
    syncCdpCookies: (port?: number) => Promise<{
      ok: boolean
      imported: number
      skipped: number
      browser?: string
      googleAccountsDetected?: boolean
      error?: string
    }>
    launchCdpSync: (input: {
      executablePath?: string
      profileDir?: string
      port?: number
    }) => Promise<{ ok: boolean; port: number; message: string }>
    registerTabs: (payload: {
      tabs: Array<{ tabId: string; webContentsId?: number; url: string; title: string; active: boolean }>
      activeTabId?: string
      activeWebContentsId?: number
    }) => void
    onOpenUrl: (cb: (payload: { url: string; newTab?: boolean }) => void) => () => void
    onAgentCommand: (
      cb: (payload: { type: "open" | "tabs" | "ensure-open"; url?: string; newTab?: boolean; tabAction?: string; tabId?: string }) => void,
    ) => () => void
    onAgentStatus: (cb: (payload: { active: boolean; label: string }) => void) => () => void
    onDownload: (
      cb: (payload: {
        id: string
        filename: string
        url: string
        totalBytes: number
        receivedBytes: number
        savePath?: string
        state: string
      }) => void,
    ) => () => void
  }
}
