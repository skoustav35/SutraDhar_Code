import { createSimpleContext } from "@sutradhar/ui/context"
import type { AsyncStorage, SyncStorage } from "@solid-primitives/storage"
import type { Accessor } from "solid-js"
import type { DesktopMenuAction } from "../desktop-menu"
import { ServerConnection } from "./server"
import type { WslServersPlatform } from "../wsl/types"
import type { UpdaterPlatform } from "../updater"
import type { DraftStore } from "@/utils/draft-store"

type PickerPaths = string | string[] | null
type OpenDirectoryPickerOptions = { title?: string; multiple?: boolean }
type OpenAttachmentPickerOptions = {
  title?: string
  multiple?: boolean
  accept?: string[]
  extensions?: string[]
  defaultPath?: string
}
type SaveFilePickerOptions = { title?: string; defaultPath?: string }
type PlatformName = "web" | "desktop"
type DesktopOS = "macos" | "windows" | "linux"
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
  auditLog?: ComputerUseAuditEntry[]
}

export type FatalRendererErrorLog = {
  error: string
  url: string
  version?: string
  platform: PlatformName
  os?: DesktopOS
}

type PlatformBase = {
  /** App version */
  version?: string

  /** Open a web or mail URL (opens web links in inbuilt browser when active) */
  openExternal(url: string): void

  /** Explicitly open a URL in the external OS browser */
  openExternalDirect?(url: string): void

  /** Open a local path in a local app (desktop only) */
  openPath?(path: string, app?: string): Promise<void>

  /** Open a local file URL in its default app (desktop only) */
  openLocalFile?(url: string): void

  /** Reveal a local path in the system file manager; false when the path does not exist (desktop only) */
  revealPath?(path: string): Promise<boolean>

  /** Restart the app  */
  restart(): Promise<void>

  /** Send a system notification */
  notify(title: string, description?: string, onClick?: () => void): Promise<void>

  /** Open a native attachment picker and read selected files sequentially (desktop only) */
  openAttachmentPickerDialog?(
    opts: OpenAttachmentPickerOptions,
    onFile: (file: File) => Promise<unknown>,
  ): Promise<void>

  /** Resolve the native source path for a desktop File. */
  getPathForFile?(file: File): string

  /** Open a native save file picker dialog (desktop only) */
  saveFilePickerDialog?(opts?: SaveFilePickerOptions): Promise<string | null>

  /** Storage mechanism, defaults to localStorage */
  storage?: (name?: string) => SyncStorage | AsyncStorage

  /** Prompt drafts, history, and their blobs. */
  draftStore?: DraftStore

  /** Stable platform window identity for window-scoped persistence */
  windowID?: string

  /** Application-global desktop updater */
  updater?: UpdaterPlatform

  /** Fetch override */
  fetch?: typeof fetch

  /** Get the configured default server URL (platform-specific) */
  getDefaultServer?(): Promise<ServerConnection.Key | null>

  /** Set the default server URL to use on app startup (platform-specific) */
  setDefaultServer?(url: ServerConnection.Key | null): Promise<void> | void

  /** Manage WSL sidecar servers (Electron on Windows only) */
  wslServers?: WslServersPlatform

  /** Get the preferred display backend (desktop only) */
  getDisplayBackend?(): Promise<DisplayBackend | null> | DisplayBackend | null

  /** Set the preferred display backend (desktop only) */
  setDisplayBackend?(backend: DisplayBackend): Promise<void>

  /** Webview zoom level (desktop only) */
  webviewZoom?: Accessor<number>

  /** Whether the native desktop window is fullscreen */
  windowFullscreen?: Accessor<boolean>

  /** Get whether native pinch/Ctrl-scroll zoom gestures are enabled (desktop only) */
  getPinchZoomEnabled?(): Promise<boolean> | boolean

  /** Allow native pinch/Ctrl-scroll zoom gestures (desktop only) */
  setPinchZoomEnabled?(enabled: boolean): Promise<void> | void

  /** Run a desktop-only menu action from the app chrome */
  runDesktopMenuAction?(action: DesktopMenuAction): Promise<void> | void

  /** Check if an editor app exists (desktop only) */
  checkAppExists?(appName: string): Promise<boolean>

  /** Read image from clipboard (desktop only) */
  readClipboardImage?(): Promise<File | null>

  /** Export collected diagnostic logs (desktop only) */
  exportDebugLogs?(): Promise<string>

  /** Force focus styles on interactive elements through desktop devtools (desktop only) */
  setForceFocus?(enabled: boolean): Promise<void>

  /** Record a fatal renderer error in platform logs (desktop only) */
  recordFatalRendererError?(error: FatalRendererErrorLog): Promise<void>

  computerUse?: {
    status(): Promise<ComputerUseStatus>
    start(): Promise<unknown>
    stop(): Promise<void>
    pause?(reason?: string): Promise<unknown>
    resume?(): Promise<unknown>
    clearAudit?(): Promise<unknown>
    capturePreview?(): Promise<unknown>
  }

  agentMemory?: {
    get(): Promise<AgentMemoryPayload>
    upsert(input: {
      kind: "observation" | "mistake" | "upgrade"
      item: Record<string, unknown>
    }): Promise<AgentMemoryPayload>
    remove(input: { kind: "observation" | "mistake" | "upgrade"; id: string }): Promise<AgentMemoryPayload>
    clear(): Promise<AgentMemoryPayload>
    searchChatRag(query: string, limit?: number): Promise<ChatRagSearchHit[]>
  }

  tokenAnalytics?: {
    global(): Promise<GlobalTokenAnalytics>
  }

  inbuiltBrowser?: {
    clearData(): Promise<void>
    getCookieCount(url?: string): Promise<number>
    listCookies?(input?: { url?: string; domain?: string }): Promise<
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
    setCookie?(input: {
      url?: string
      name: string
      value: string
      domain?: string
      path?: string
      secure?: boolean
      httpOnly?: boolean
      sameSite?: "unspecified" | "no_restriction" | "lax" | "strict"
      expirationDate?: number
    }): Promise<void>
    deleteCookie?(url: string, name: string): Promise<void>
    importCookiesText?(raw: string): Promise<{ imported: number; skipped: number }>
    detectProfiles?(): Promise<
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
    importProfile?(profilePath: string): Promise<{
      bookmarks: Array<{ url: string; title: string; folder?: string; createdAt: number }>
      history: Array<{ url: string; title: string; visitedAt: number }>
    }>
    detectCdp?(): Promise<{ port: number; browser?: string; wsUrl?: string } | null>
    syncCdpCookies?(port?: number): Promise<{
      ok: boolean
      imported: number
      skipped: number
      browser?: string
      googleAccountsDetected?: boolean
      error?: string
    }>
    launchCdpSync?(input: {
      executablePath?: string
      profileDir?: string
      port?: number
    }): Promise<{ ok: boolean; port: number; message: string }>
    registerTabs?(payload: {
      tabs: Array<{ tabId: string; webContentsId?: number; url: string; title: string; active: boolean }>
      activeTabId?: string
      activeWebContentsId?: number
    }): void
    onOpenUrl(cb: (payload: { url: string; newTab?: boolean }) => void): () => void
    onAgentCommand?(
      cb: (payload: {
        type: "open" | "tabs" | "ensure-open"
        url?: string
        newTab?: boolean
        tabAction?: string
        tabId?: string
      }) => void,
    ): () => void
    onAgentStatus?(cb: (payload: { active: boolean; label: string }) => void): () => void
    onDownload?(
      cb: (payload: {
        id: string
        filename: string
        url: string
        totalBytes: number
        receivedBytes: number
        savePath?: string
        state: string
      }) => void,
    ): () => void
  }
}

export type Platform = PlatformBase &
  (
    | { platform: "web"; os?: never }
    | {
        platform: "desktop"
        os?: DesktopOS
        openDirectoryPickerDialog(opts?: OpenDirectoryPickerOptions): Promise<PickerPaths>
      }
  )

export type DisplayBackend = "auto" | "wayland"

export const { use: usePlatform, provider: PlatformProvider } = createSimpleContext({
  name: "Platform",
  init: (props: { value: Platform }) => {
    return props.value
  },
})
