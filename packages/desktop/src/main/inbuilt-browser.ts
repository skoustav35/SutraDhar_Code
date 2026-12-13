import { spawn } from "node:child_process"
import { copyFileSync, existsSync, readFileSync, rmSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import {
  app,
  BrowserWindow,
  nativeTheme,
  session,
  shell,
  webContents,
  type Cookie,
  type CookiesSetDetails,
  type WebContents,
} from "electron"
import { resolveExternalURL } from "./external-url"

export const INBUILT_BROWSER_PARTITION = "persist:sutradhar-browser"

export type DetectedBrowserProfile = {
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
}

export type ImportedBookmark = {
  url: string
  title: string
  folder?: string
  createdAt: number
}

export type ImportedHistoryEntry = {
  url: string
  title: string
  visitedAt: number
}

export type BrowserConsoleEntry = {
  level: "log" | "info" | "warn" | "error"
  message: string
  sourceId?: string
  line?: number
  timestamp: number
}

export type BrowserCookieSummary = {
  name: string
  value: string
  domain: string
  path: string
  secure: boolean
  httpOnly: boolean
  sameSite: string
  expirationDate?: number
}

export type InbuiltBrowserTabInfo = {
  tabId: string
  webContentsId?: number
  url: string
  title: string
  active: boolean
}

type RendererTabRegistry = {
  tabs: InbuiltBrowserTabInfo[]
  activeTabId?: string
  activeWebContentsId?: number
}

export type BrowserNetworkErrorEntry = {
  url: string
  method: string
  statusCode?: number
  error?: string
  resourceType?: string
  timestamp: number
}

const MAX_CONSOLE_ENTRIES = 160
const MAX_NETWORK_ERRORS = 120
const consoleLogsByWebContents = new Map<number, BrowserConsoleEntry[]>()
const networkErrorsByWebContents = new Map<number, BrowserNetworkErrorEntry[]>()
const trackedWebviews = new Set<number>()
let browserSessionConfigured = false
let rendererRegistry: RendererTabRegistry = { tabs: [] }

function getChromeUserAgent(): string {
  const chromeVersion = process.versions.chrome || "136.0.0.0"
  if (process.platform === "darwin") {
    return `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`
  }
  if (process.platform === "linux") {
    return `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`
  }
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`
}

function mapConsoleLevel(level: number): BrowserConsoleEntry["level"] {
  if (level >= 3) return "error"
  if (level === 2) return "warn"
  if (level === 1) return "info"
  return "log"
}

export function ensureInbuiltBrowserSession() {
  const browserSession = session.fromPartition(INBUILT_BROWSER_PARTITION)
  if (browserSessionConfigured) return browserSession
  browserSessionConfigured = true

  // Always force Light Mode for Google & all web pages rendered inside the inbuilt browser
  try {
    nativeTheme.themeSource = "light"
  } catch {
    // Ignore if unavailable
  }

  browserSession.setUserAgent(getChromeUserAgent())

  // Send Sec-CH-Prefers-Color-Scheme: light on every request so Google & SSR sites render light mode on first byte
  browserSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const requestHeaders = {
      ...details.requestHeaders,
      "Sec-CH-Prefers-Color-Scheme": "light",
    }
    callback({ requestHeaders })
  })

  const recordNetworkIssue = (wcId: number | undefined, entry: BrowserNetworkErrorEntry) => {
    if (!wcId || wcId <= 0) return
    const list = networkErrorsByWebContents.get(wcId) ?? []
    list.push(entry)
    if (list.length > MAX_NETWORK_ERRORS) list.splice(0, list.length - MAX_NETWORK_ERRORS)
    networkErrorsByWebContents.set(wcId, list)
  }

  browserSession.webRequest.onCompleted((details) => {
    if (details.statusCode >= 400) {
      recordNetworkIssue(details.webContentsId, {
        url: details.url.slice(0, 400),
        method: details.method,
        statusCode: details.statusCode,
        resourceType: details.resourceType,
        timestamp: Date.now(),
      })
    }
  })

  browserSession.webRequest.onErrorOccurred((details) => {
    if (details.error === "net::ERR_ABORTED") return
    recordNetworkIssue(details.webContentsId, {
      url: details.url.slice(0, 400),
      method: details.method,
      error: details.error,
      resourceType: details.resourceType,
      timestamp: Date.now(),
    })
  })

  // Track downloads inside the inbuilt browser session and notify renderer
  browserSession.on("will-download", (_event, item) => {
    const filename = item.getFilename()
    const totalBytes = item.getTotalBytes()
    const url = item.getURL()
    const id = `dl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    broadcastToWindows("inbuilt-browser-download", {
      id,
      filename,
      url,
      totalBytes,
      receivedBytes: 0,
      state: "progressing",
    })
    item.on("updated", (_ev, state) => {
      broadcastToWindows("inbuilt-browser-download", {
        id,
        filename,
        url,
        totalBytes: item.getTotalBytes(),
        receivedBytes: item.getReceivedBytes(),
        state: state === "interrupted" ? "interrupted" : "progressing",
      })
    })
    item.once("done", (_ev, state) => {
      broadcastToWindows("inbuilt-browser-download", {
        id,
        filename,
        url,
        totalBytes: item.getTotalBytes(),
        receivedBytes: item.getReceivedBytes(),
        savePath: item.getSavePath(),
        state,
      })
    })
  })

  app.on("web-contents-created", (_event, contents) => {
    if (contents.getType() !== "webview") return
    if (contents.session !== browserSession) return
    attachWebviewListeners(contents)
  })

  return browserSession
}

function attachWebviewListeners(contents: WebContents) {
  if (trackedWebviews.has(contents.id)) return
  trackedWebviews.add(contents.id)

  const enforceLightMode = () => {
    if (contents.isDestroyed()) return
    void contents.insertCSS(":root { color-scheme: light !important; }").catch(() => undefined)
  }
  contents.on("dom-ready", enforceLightMode)
  contents.on("did-finish-load", enforceLightMode)

  contents.setWindowOpenHandler(({ url }) => {
    const resolved = resolveExternalURL(url)
    if (resolved && (resolved.startsWith("http://") || resolved.startsWith("https://"))) {
      const host = contents.hostWebContents
      if (host && !host.isDestroyed()) {
        host.send("inbuilt-browser-open-url", { url: resolved, newTab: true })
      }
    } else if (resolved) {
      void shell.openExternal(resolved)
    }
    return { action: "deny" }
  })

  contents.on("console-message", (_event, level, message, line, sourceId) => {
    const list = consoleLogsByWebContents.get(contents.id) ?? []
    list.push({
      level: mapConsoleLevel(level),
      message: String(message ?? "").slice(0, 2000),
      sourceId: sourceId || undefined,
      line: line || undefined,
      timestamp: Date.now(),
    })
    if (list.length > MAX_CONSOLE_ENTRIES) {
      list.splice(0, list.length - MAX_CONSOLE_ENTRIES)
    }
    consoleLogsByWebContents.set(contents.id, list)
  })

  contents.once("destroyed", () => {
    trackedWebviews.delete(contents.id)
    consoleLogsByWebContents.delete(contents.id)
    networkErrorsByWebContents.delete(contents.id)
  })
}

function broadcastToWindows(channel: string, payload: unknown) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, payload)
    }
  }
}

export function registerInbuiltBrowserTabs(payload: RendererTabRegistry) {
  rendererRegistry = {
    tabs: Array.isArray(payload.tabs) ? payload.tabs : [],
    activeTabId: payload.activeTabId,
    activeWebContentsId: payload.activeWebContentsId,
  }
}

export async function clearInbuiltBrowserData() {
  const browserSession = ensureInbuiltBrowserSession()
  await browserSession.clearStorageData()
  await browserSession.clearCache()
}

export async function getInbuiltBrowserCookieCount(url?: string) {
  const browserSession = ensureInbuiltBrowserSession()
  const filter = url && (url.startsWith("http://") || url.startsWith("https://")) ? { url } : {}
  const cookies = await browserSession.cookies.get(filter).catch(() => [])
  return cookies.length
}

export async function listInbuiltBrowserCookies(input?: { url?: string; domain?: string }): Promise<BrowserCookieSummary[]> {
  const browserSession = ensureInbuiltBrowserSession()
  const filter: Electron.CookiesGetFilter = {}
  if (input?.url && /^https?:\/\//i.test(input.url)) filter.url = input.url
  if (input?.domain) filter.domain = input.domain
  const cookies = await browserSession.cookies.get(filter).catch(() => [] as Cookie[])
  return cookies.map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain ?? "",
    path: c.path ?? "/",
    secure: Boolean(c.secure),
    httpOnly: Boolean(c.httpOnly),
    sameSite: c.sameSite ?? "unspecified",
    expirationDate: c.expirationDate,
  }))
}

export async function setInbuiltBrowserCookie(input: {
  url?: string
  name: string
  value: string
  domain?: string
  path?: string
  secure?: boolean
  httpOnly?: boolean
  sameSite?: "unspecified" | "no_restriction" | "lax" | "strict"
  expirationDate?: number
}) {
  const browserSession = ensureInbuiltBrowserSession()
  const cleanDomain = (input.domain ?? "").replace(/^\./, "")
  const resolvedUrl =
    input.url && /^https?:\/\//i.test(input.url)
      ? input.url
      : cleanDomain
        ? `${input.secure !== false ? "https" : "http"}://${cleanDomain}${input.path || "/"}`
        : "https://localhost/"
  const details: CookiesSetDetails = {
    url: resolvedUrl,
    name: input.name,
    value: input.value,
    path: input.path || "/",
    secure: input.secure,
    httpOnly: input.httpOnly,
    sameSite: input.sameSite,
    expirationDate: input.expirationDate,
  }
  if (input.domain && !input.name.startsWith("__Host-")) {
    details.domain = input.domain
  }
  await browserSession.cookies.set(details)
}

export async function deleteInbuiltBrowserCookie(url: string, name: string) {
  const browserSession = ensureInbuiltBrowserSession()
  await browserSession.cookies.remove(url, name)
}

export async function importInbuiltBrowserCookies(
  rawCookies: Array<{
    name: string
    value: string
    domain?: string
    url?: string
    path?: string
    secure?: boolean
    httpOnly?: boolean
    sameSite?: string
    expirationDate?: number
  }>,
) {
  let imported = 0
  let skipped = 0
  for (const item of rawCookies) {
    if (!item?.name || (!item.domain && !item.url)) {
      skipped++
      continue
    }
    const normalizedSameSite = normalizeSameSite(item.sameSite)
    try {
      await setInbuiltBrowserCookie({
        url: item.url,
        name: item.name,
        value: item.value ?? "",
        domain: item.domain,
        path: item.path || "/",
        secure: Boolean(item.secure),
        httpOnly: Boolean(item.httpOnly),
        sameSite: normalizedSameSite,
        expirationDate:
          typeof item.expirationDate === "number" && Number.isFinite(item.expirationDate) && item.expirationDate > 0
            ? item.expirationDate
            : undefined,
      })
      imported++
    } catch {
      skipped++
    }
  }
  return { imported, skipped }
}

function normalizeSameSite(raw?: string): "unspecified" | "no_restriction" | "lax" | "strict" {
  const s = String(raw ?? "").toLowerCase()
  if (s === "none" || s === "no_restriction") return "no_restriction"
  if (s === "strict") return "strict"
  if (s === "lax") return "lax"
  return "unspecified"
}

export function parseCookieTextOrJson(raw: string) {
  const trimmed = raw.trim()
  if (!trimmed) return []
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const parsed = JSON.parse(trimmed)
    const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.cookies) ? parsed.cookies : [parsed]
    return list.filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
  }
  // Netscape cookies.txt format: domain \t includeSubdomains \t path \t secure \t expires \t name \t value
  const out: Array<Record<string, unknown>> = []
  for (const line of trimmed.split(/\r?\n/)) {
    const clean = line.trim()
    if (!clean || clean.startsWith("#")) continue
    const parts = clean.split("\t")
    if (parts.length < 7) continue
    const [domain, , cookiePath, secureStr, expStr, name, ...rest] = parts
    const exp = Number(expStr)
    out.push({
      domain,
      path: cookiePath || "/",
      secure: secureStr.toUpperCase() === "TRUE",
      expirationDate: Number.isFinite(exp) && exp > 0 ? exp : undefined,
      name,
      value: rest.join("\t"),
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// Default Browser Detection, Bookmarks/History Import & Live CDP Cookie Sync
// ---------------------------------------------------------------------------

type BrowserCandidate = {
  id: DetectedBrowserProfile["browserId"]
  name: string
  userDataDirs: string[]
  executables: string[]
}

function getBrowserCandidates(): BrowserCandidate[] {
  const home = homedir()
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA || join(home, "AppData", "Local")
    const programFiles = process.env.PROGRAMFILES || "C:\\Program Files"
    const programFilesX86 = process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)"
    return [
      {
        id: "chrome",
        name: "Google Chrome",
        userDataDirs: [join(localAppData, "Google", "Chrome", "User Data")],
        executables: [
          join(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
          join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
          join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
        ],
      },
      {
        id: "edge",
        name: "Microsoft Edge",
        userDataDirs: [join(localAppData, "Microsoft", "Edge", "User Data")],
        executables: [
          join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"),
          join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
        ],
      },
      {
        id: "brave",
        name: "Brave Browser",
        userDataDirs: [join(localAppData, "BraveSoftware", "Brave-Browser", "User Data")],
        executables: [
          join(programFiles, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
          join(localAppData, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
        ],
      },
      {
        id: "vivaldi",
        name: "Vivaldi",
        userDataDirs: [join(localAppData, "Vivaldi", "User Data")],
        executables: [join(localAppData, "Vivaldi", "Application", "vivaldi.exe")],
      },
      {
        id: "arc",
        name: "Arc",
        userDataDirs: [join(localAppData, "Packages", "TheBrowserCompany.Arc_ttt1ap7aakyb4", "LocalCache", "Local", "Arc", "User Data")],
        executables: [],
      },
    ]
  }
  if (process.platform === "darwin") {
    const appSupport = join(home, "Library", "Application Support")
    return [
      {
        id: "chrome",
        name: "Google Chrome",
        userDataDirs: [join(appSupport, "Google", "Chrome")],
        executables: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
      },
      {
        id: "edge",
        name: "Microsoft Edge",
        userDataDirs: [join(appSupport, "Microsoft Edge")],
        executables: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
      },
      {
        id: "brave",
        name: "Brave Browser",
        userDataDirs: [join(appSupport, "BraveSoftware", "Brave-Browser")],
        executables: ["/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"],
      },
      {
        id: "arc",
        name: "Arc",
        userDataDirs: [join(appSupport, "Arc", "User Data")],
        executables: ["/Applications/Arc.app/Contents/MacOS/Arc"],
      },
    ]
  }
  const configDir = process.env.XDG_CONFIG_HOME || join(home, ".config")
  return [
    {
      id: "chrome",
      name: "Google Chrome",
      userDataDirs: [join(configDir, "google-chrome")],
      executables: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"],
    },
    {
      id: "edge",
      name: "Microsoft Edge",
      userDataDirs: [join(configDir, "microsoft-edge")],
      executables: ["/usr/bin/microsoft-edge"],
    },
    {
      id: "brave",
      name: "Brave Browser",
      userDataDirs: [join(configDir, "BraveSoftware", "Brave-Browser")],
      executables: ["/usr/bin/brave-browser"],
    },
    {
      id: "chromium",
      name: "Chromium",
      userDataDirs: [join(configDir, "chromium")],
      executables: ["/usr/bin/chromium", "/usr/bin/chromium-browser"],
    },
  ]
}

export function detectDefaultBrowserProfiles(): DetectedBrowserProfile[] {
  const results: DetectedBrowserProfile[] = []
  for (const candidate of getBrowserCandidates()) {
    const executablePath = candidate.executables.find((exe) => existsSync(exe))
    for (const userDataDir of candidate.userDataDirs) {
      if (!existsSync(userDataDir)) continue
      const localStatePath = join(userDataDir, "Local State")
      let infoCache: Record<string, { name?: string; user_name?: string; gaia_name?: string }> = {}
      if (existsSync(localStatePath)) {
        try {
          const parsed = JSON.parse(readFileSync(localStatePath, "utf8"))
          if (parsed?.profile?.info_cache && typeof parsed.profile.info_cache === "object") {
            infoCache = parsed.profile.info_cache
          }
        } catch {
          // Fallback to Default profile
        }
      }

      const profileDirs = Object.keys(infoCache)
      if (profileDirs.length === 0 && existsSync(join(userDataDir, "Default"))) {
        profileDirs.push("Default")
      }

      for (const profileDir of profileDirs) {
        const profilePath = join(userDataDir, profileDir)
        if (!existsSync(profilePath)) continue
        const meta = infoCache[profileDir] ?? {}
        const hasBookmarks = existsSync(join(profilePath, "Bookmarks"))
        const hasHistory = existsSync(join(profilePath, "History"))
        if (!hasBookmarks && !hasHistory) continue
        results.push({
          id: `${candidate.id}:${profileDir}`,
          browserId: candidate.id,
          browserName: candidate.name,
          profileDir,
          profileName: meta.name || meta.gaia_name || profileDir,
          accountEmail: meta.user_name || undefined,
          profilePath,
          hasBookmarks,
          hasHistory,
          executablePath,
        })
      }
    }
  }
  return results
}

function collectChromiumBookmarks(node: unknown, out: ImportedBookmark[], folder?: string) {
  if (!node || typeof node !== "object" || out.length >= 250) return
  const rec = node as Record<string, unknown>
  if (rec.type === "url" && typeof rec.url === "string" && /^https?:\/\//i.test(rec.url)) {
    out.push({
      url: rec.url,
      title: typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : rec.url,
      folder,
      createdAt: Date.now(),
    })
    return
  }
  if (Array.isArray(rec.children)) {
    const nextFolder = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : folder
    for (const child of rec.children) {
      collectChromiumBookmarks(child, out, nextFolder)
      if (out.length >= 250) break
    }
  }
}

export function importProfileBookmarksAndHistory(profilePath: string): {
  bookmarks: ImportedBookmark[]
  history: ImportedHistoryEntry[]
} {
  const bookmarks: ImportedBookmark[] = []
  const history: ImportedHistoryEntry[] = []

  // 1. Import Bookmarks JSON
  const bookmarksFile = join(profilePath, "Bookmarks")
  if (existsSync(bookmarksFile)) {
    try {
      const parsed = JSON.parse(readFileSync(bookmarksFile, "utf8"))
      const roots = parsed?.roots ?? {}
      for (const key of ["bookmark_bar", "other", "synced"]) {
        if (roots[key]) collectChromiumBookmarks(roots[key], bookmarks)
      }
    } catch {
      // Ignore malformed bookmarks
    }
  }

  // 2. Import History SQLite via safe temp copy (works even if Chrome/Edge holds a lock)
  const historyFile = join(profilePath, "History")
  if (existsSync(historyFile)) {
    const tempCopy = join(tmpdir(), `sutradhar-history-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.sqlite`)
    let db: DatabaseSync | undefined
    try {
      copyFileSync(historyFile, tempCopy)
      db = new DatabaseSync(tempCopy, { readOnly: true })
      const rows = db
        .prepare("SELECT url, title, last_visit_time FROM urls WHERE url LIKE 'http%' ORDER BY last_visit_time DESC LIMIT 200")
        .all() as Array<{ url?: string; title?: string; last_visit_time?: number }>
      for (const row of rows) {
        if (!row.url) continue
        // Chromium timestamps are microseconds since Jan 1, 1601
        const chromiumMicros = Number(row.last_visit_time || 0)
        const unixMs = chromiumMicros > 11644473600000000 ? Math.floor(chromiumMicros / 1000 - 11644473600000) : Date.now()
        history.push({
          url: row.url,
          title: (row.title || "").trim() || row.url,
          visitedAt: unixMs,
        })
      }
    } catch {
      // Ignore if DB locked exclusively
    } finally {
      try {
        db?.close()
      } catch {}
      try {
        rmSync(tempCopy, { force: true })
      } catch {}
    }
  }

  return { bookmarks, history }
}

export async function detectCdpEndpoint(ports = [9222, 9223, 9229]): Promise<{ port: number; browser?: string; wsUrl?: string } | null> {
  for (const port of ports) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(800) })
      if (!res.ok) continue
      const data = (await res.json()) as { Browser?: string; webSocketDebuggerUrl?: string }
      if (data?.webSocketDebuggerUrl) {
        return { port, browser: data.Browser, wsUrl: data.webSocketDebuggerUrl }
      }
    } catch {
      // Port not open
    }
  }
  return null
}

async function fetchCdpCookiesOverWebSocket(wsUrl: string): Promise<Array<Record<string, unknown>>> {
  return new Promise((resolve, reject) => {
    const WS = globalThis.WebSocket
    if (!WS) {
      reject(new Error("WebSocket client unavailable in Electron runtime"))
      return
    }
    const ws = new WS(wsUrl)
    const timer = setTimeout(() => {
      try {
        ws.close()
      } catch {}
      reject(new Error("Timed out reading cookies from browser CDP bridge"))
    }, 10_000)

    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({ id: 1, method: "Storage.getCookies" }))
    })
    ws.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(String(event.data))
        if (msg.id === 1) {
          if (Array.isArray(msg.result?.cookies)) {
            clearTimeout(timer)
            ws.close()
            resolve(msg.result.cookies)
            return
          }
          // Fallback to Network.getAllCookies on page targets
          ws.send(JSON.stringify({ id: 2, method: "Network.getAllCookies" }))
        } else if (msg.id === 2) {
          clearTimeout(timer)
          ws.close()
          resolve(Array.isArray(msg.result?.cookies) ? msg.result.cookies : [])
        }
      } catch (err) {
        clearTimeout(timer)
        ws.close()
        reject(err)
      }
    })
    ws.addEventListener("error", () => {
      clearTimeout(timer)
      reject(new Error("Failed to connect to browser CDP WebSocket"))
    })
  })
}

export async function syncCookiesFromCdp(port = 9222): Promise<{
  ok: boolean
  imported: number
  skipped: number
  browser?: string
  googleAccountsDetected?: boolean
  error?: string
}> {
  try {
    let wsUrl: string | undefined
    let browserName: string | undefined

    const versionRes = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2000) }).catch(() => null)
    if (versionRes?.ok) {
      const meta = (await versionRes.json()) as { Browser?: string; webSocketDebuggerUrl?: string }
      wsUrl = meta.webSocketDebuggerUrl
      browserName = meta.Browser
    }

    if (!wsUrl) {
      const listRes = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) }).catch(() => null)
      if (listRes?.ok) {
        const pages = (await listRes.json()) as Array<{ webSocketDebuggerUrl?: string }>
        wsUrl = pages.find((p) => p.webSocketDebuggerUrl)?.webSocketDebuggerUrl
      }
    }

    if (!wsUrl) {
      return {
        ok: false,
        imported: 0,
        skipped: 0,
        error: `No browser DevTools sync bridge listening on port ${port}. Click "Launch Sync Bridge" first or start Chrome/Edge with --remote-debugging-port=${port}.`,
      }
    }

    const cookies = await fetchCdpCookiesOverWebSocket(wsUrl)
    const mapped = cookies.map((c) => ({
      name: String(c.name ?? ""),
      value: String(c.value ?? ""),
      domain: typeof c.domain === "string" ? c.domain : undefined,
      path: typeof c.path === "string" ? c.path : "/",
      secure: Boolean(c.secure),
      httpOnly: Boolean(c.httpOnly),
      sameSite: typeof c.sameSite === "string" ? c.sameSite : "unspecified",
      expirationDate: typeof c.expires === "number" && c.expires > 0 ? c.expires : undefined,
    }))
    const { imported, skipped } = await importInbuiltBrowserCookies(mapped)
    const googleAccountsDetected = mapped.some(
      (c) =>
        (c.domain?.includes("google.com") || c.domain?.includes("accounts.google")) &&
        (c.name === "SID" || c.name === "SAPISID" || c.name === "__Secure-1PSID"),
    )
    return { ok: true, imported, skipped, browser: browserName, googleAccountsDetected }
  } catch (err) {
    return {
      ok: false,
      imported: 0,
      skipped: 0,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}

export async function launchBrowserForCdpSync(input: {
  executablePath?: string
  profileDir?: string
  port?: number
}): Promise<{ ok: boolean; port: number; message: string }> {
  const port = input.port ?? 9222
  const profiles = detectDefaultBrowserProfiles()
  const exe = input.executablePath || profiles.find((p) => p.executablePath)?.executablePath
  if (!exe || !existsSync(exe)) {
    return {
      ok: false,
      port,
      message: "Could not locate Chrome, Edge, or Brave executable on this system.",
    }
  }
  const args = [`--remote-debugging-port=${port}`, "--no-first-run"]
  if (input.profileDir) {
    args.push(`--profile-directory=${input.profileDir}`)
  }
  try {
    const child = spawn(exe, args, { detached: true, stdio: "ignore" })
    child.unref()
    return {
      ok: true,
      port,
      message: `Launched browser with sync bridge on port ${port}. Wait 2 seconds, then click "Sync Cookies Now". (Note: close existing instances of that browser first if port ${port} does not activate.)`,
    }
  } catch (err) {
    return {
      ok: false,
      port,
      message: err instanceof Error ? err.message : String(err),
    }
  }
}

// ---------------------------------------------------------------------------
// Live Right-Pane Webview Human-Like Agent Controller
// ---------------------------------------------------------------------------

function getInbuiltBrowserWebviews(): WebContents[] {
  const browserSession = ensureInbuiltBrowserSession()
  return webContents
    .getAllWebContents()
    .filter((wc) => !wc.isDestroyed() && wc.getType() === "webview" && wc.session === browserSession)
}

function getActiveWebview(): WebContents | undefined {
  const all = getInbuiltBrowserWebviews()
  if (all.length === 0) return undefined
  if (rendererRegistry.activeWebContentsId) {
    const exact = all.find((wc) => wc.id === rendererRegistry.activeWebContentsId)
    if (exact) return exact
  }
  return all[all.length - 1]
}

async function waitForWebview(timeoutMs = 5000): Promise<WebContents> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const active = getActiveWebview()
    if (active && !active.isDestroyed()) return active
    await delay(120)
  }
  throw new Error("Inbuilt browser viewport did not become ready. Ensure the desktop app window is open.")
}

async function waitForLoadSettle(wc: WebContents, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline && !wc.isDestroyed()) {
    if (!wc.isLoadingMainFrame()) {
      await delay(180)
      return
    }
    await delay(120)
  }
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

let agentStatusClearTimer: ReturnType<typeof setTimeout> | undefined

function setAgentActivity(active: boolean, label?: string) {
  if (agentStatusClearTimer) {
    clearTimeout(agentStatusClearTimer)
    agentStatusClearTimer = undefined
  }
  if (active) {
    broadcastToWindows("inbuilt-browser-agent-status", { active: true, label: label ?? "" })
    return
  }
  // Linger briefly so consecutive agent steps read smoothly to the user instead of flickering
  agentStatusClearTimer = setTimeout(() => {
    agentStatusClearTimer = undefined
    broadcastToWindows("inbuilt-browser-agent-status", { active: false, label: "" })
  }, 950)
}

function normalizeUrlCompare(raw: string): string {
  try {
    const u = new URL(raw)
    return `${u.origin}${u.pathname.replace(/\/+$/, "") || "/"}${u.search}`
  } catch {
    return raw.trim().replace(/\/+$/, "")
  }
}

const DOM_ENGINE_BOOTSTRAP = `(() => {
  if (window.__sutradharDom && window.__sutradharDom.version === 3) return;
  const INTERACTIVE_TAGS = new Set(['a', 'button', 'input', 'textarea', 'select', 'summary', 'option']);
  const INTERACTIVE_ROLES = new Set([
    'button', 'link', 'textbox', 'searchbox', 'combobox', 'listbox', 'option',
    'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox',
    'menuitemradio', 'treeitem', 'slider', 'spinbutton'
  ]);
  const INPUT_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton']);
  const SKIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'meta', 'link', 'head', 'br', 'hr']);

  const norm = (s) => String(s || '')
    .toLowerCase()
    .replace(/[\\u2018\\u2019]/g, "'")
    .replace(/[\\u201c\\u201d]/g, '"')
    .replace(/[^a-z0-9@._/+ -]+/g, ' ')
    .replace(/\\s+/g, ' ')
    .trim();

  const collapse = (s, max = 140) => String(s || '').replace(/\\s+/g, ' ').trim().slice(0, max);

  const getWindowOf = (doc) => doc?.defaultView || window;

  const isVisibleEl = (el, win) => {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' && el.type === 'hidden') return false;
    const style = win.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    if (Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width >= 2 && rect.height >= 2;
  };

  const getAccessibleName = (el, doc) => {
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const parts = labelledBy.split(/\\s+/).map((id) => doc.getElementById(id)?.innerText || doc.getElementById(id)?.textContent || '').filter(Boolean);
      if (parts.length) return collapse(parts.join(' '));
    }
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.trim()) return collapse(ariaLabel);

    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      if (el.labels && el.labels.length > 0) {
        const lbl = Array.from(el.labels).map((l) => l.innerText || l.textContent || '').join(' ');
        if (lbl.trim()) return collapse(lbl);
      }
      if (el.id) {
        try {
          const explicit = doc.querySelector('label[for="' + CSS.escape(el.id) + '"]');
          if (explicit && (explicit.innerText || explicit.textContent)) return collapse(explicit.innerText || explicit.textContent);
        } catch {}
      }
      const parentLabel = el.closest('label');
      if (parentLabel) {
        const cloneText = (parentLabel.innerText || parentLabel.textContent || '').trim();
        if (cloneText) return collapse(cloneText);
      }
    }

    const placeholder = el.getAttribute('placeholder');
    if (placeholder && placeholder.trim()) return collapse(placeholder);
    const title = el.getAttribute('title');
    if (title && title.trim()) return collapse(title);
    const alt = el.getAttribute('alt');
    if (alt && alt.trim()) return collapse(alt);

    const ownText = collapse(el.innerText || el.textContent || '');
    if (ownText) return ownText;

    const img = el.querySelector && el.querySelector('img[alt], svg[aria-label], svg title');
    if (img) {
      const imgTxt = collapse(img.getAttribute?.('alt') || img.getAttribute?.('aria-label') || img.textContent || '');
      if (imgTxt) return imgTxt;
    }

    if ((tag === 'input' && ['button', 'submit', 'reset'].includes((el.type || '').toLowerCase())) && el.value) {
      return collapse(el.value);
    }
    return collapse(el.getAttribute('name') || el.getAttribute('data-testid') || '');
  };

  const getLandmark = (el) => {
    let cur = el;
    let inModal = false;
    let landmark = '';
    let steps = 0;
    while (cur && steps++ < 25) {
      if (cur.nodeType === 1) {
        const tag = cur.tagName.toLowerCase();
        const role = (cur.getAttribute('role') || '').toLowerCase();
        if (role === 'dialog' || role === 'alertdialog' || cur.getAttribute('aria-modal') === 'true' || (tag === 'dialog' && cur.hasAttribute('open'))) {
          inModal = true;
          if (!landmark) landmark = 'dialog';
        } else if (!landmark) {
          if (tag === 'header' || role === 'banner') landmark = 'header';
          else if (tag === 'nav' || role === 'navigation') landmark = 'nav';
          else if (tag === 'main' || role === 'main') landmark = 'main';
          else if (tag === 'aside' || role === 'complementary') landmark = 'aside';
          else if (tag === 'footer' || role === 'contentinfo') landmark = 'footer';
          else if (tag === 'form' || role === 'form') landmark = 'form';
        }
      }
      if (cur.parentElement) cur = cur.parentElement;
      else if (cur.getRootNode && cur.getRootNode() instanceof ShadowRoot) cur = cur.getRootNode().host;
      else break;
    }
    return { landmark: landmark || undefined, inModal };
  };

  const getRole = (el) => {
    const explicit = (el.getAttribute('role') || '').trim().toLowerCase();
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') return 'link';
    if (tag === 'button' || tag === 'summary') return 'button';
    if (tag === 'select') return 'combobox';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'input') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (t === 'submit' || t === 'button' || t === 'reset') return 'button';
      if (t === 'checkbox') return 'checkbox';
      if (t === 'radio') return 'radio';
      if (t === 'search') return 'searchbox';
      if (t === 'range') return 'slider';
      return 'textbox';
    }
    if (el.isContentEditable) return 'textbox';
    return 'button';
  };

  const isInputEl = (el) => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'textarea' || tag === 'select' || el.isContentEditable) return true;
    if (tag === 'input') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      return !['button', 'submit', 'reset', 'checkbox', 'radio', 'hidden', 'image'].includes(t);
    }
    const role = (el.getAttribute('role') || '').toLowerCase();
    return INPUT_ROLES.has(role);
  };

  const isInteractiveEl = (el, style) => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') return Boolean(el.getAttribute('href') || el.hasAttribute('onclick') || el.getAttribute('role') || style.cursor === 'pointer');
    if (INTERACTIVE_TAGS.has(tag)) return true;
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (INTERACTIVE_ROLES.has(role)) return true;
    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true' || el.getAttribute('contenteditable') === 'plaintext-only') return true;
    if (tag === 'label' && el.getAttribute('for')) return true;
    if (el.hasAttribute('onclick') || el.hasAttribute('ng-click') || el.hasAttribute('data-action')) return true;
    const tabIdx = el.getAttribute('tabindex');
    if (tabIdx !== null && tabIdx !== '' && Number(tabIdx) >= 0) return true;
    // Detect React/Tailwind clickable divs/spans with cursor:pointer that aren't huge wrappers
    if (style.cursor === 'pointer' && (tag === 'div' || tag === 'span' || tag === 'li' || tag === 'article' || tag === 'img' || tag === 'svg')) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 680 && rect.height <= 260 && rect.width >= 10 && rect.height >= 10) {
        // Avoid duplicating if direct child/parent is already a semantic button/link
        const hasNestedInteractive = el.querySelector && el.querySelector('a[href], button, input, textarea, select, [role="button"], [role="link"]');
        if (!hasNestedInteractive) {
          const parentInteractive = el.parentElement && el.parentElement.closest && el.parentElement.closest('a[href], button, [role="button"], [role="link"], label');
          if (!parentInteractive) return true;
        }
      }
    }
    return false;
  };

  const collectInteractive = () => {
    const results = [];
    const seen = new Set();
    let hasOpenDialog = false;

    const visitRoot = (root, doc, win, ox, oy, depth) => {
      if (!root || depth > 8 || results.length >= 600) return;
      const children = root.children || [];
      for (let i = 0; i < children.length; i++) {
        const el = children[i];
        if (!el || el.nodeType !== 1) continue;
        const tag = el.tagName.toLowerCase();
        if (SKIP_TAGS.has(tag) || el.id === '__sutradhar_agent_live_root__') continue;

        const style = win.getComputedStyle(el);
        if (!style || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') continue;

        const roleAttr = (el.getAttribute('role') || '').toLowerCase();
        if (roleAttr === 'dialog' || roleAttr === 'alertdialog' || el.getAttribute('aria-modal') === 'true' || (tag === 'dialog' && el.hasAttribute('open'))) {
          const dr = el.getBoundingClientRect();
          if (dr.width > 40 && dr.height > 40 && Number(style.opacity) > 0) hasOpenDialog = true;
        }

        if (!seen.has(el) && isInteractiveEl(el, style) && isVisibleEl(el, win)) {
          seen.add(el);
          const r = el.getBoundingClientRect();
          const vx = r.left + ox;
          const vy = r.top + oy;
          const { landmark, inModal } = getLandmark(el);
          results.push({
            el,
            doc,
            win,
            ox,
            oy,
            rect: { x: Math.round(vx), y: Math.round(vy), width: Math.round(r.width), height: Math.round(r.height) },
            inViewport: vy + r.height > 0 && vy < window.innerHeight && vx + r.width > 0 && vx < window.innerWidth,
            landmark,
            inModal,
            inFrame: ox !== 0 || oy !== 0,
            inShadow: Boolean(el.getRootNode && el.getRootNode() instanceof ShadowRoot),
          });
        }

        if (el.shadowRoot) {
          visitRoot(el.shadowRoot, doc, win, ox, oy, depth + 1);
        }
        if (tag === 'iframe') {
          try {
            const subDoc = el.contentDocument;
            const subWin = el.contentWindow;
            if (subDoc && subDoc.body && subWin) {
              const fr = el.getBoundingClientRect();
              if (fr.width >= 20 && fr.height >= 20) {
                visitRoot(subDoc.body, subDoc, subWin, ox + fr.left, oy + fr.top, depth + 1);
              }
            }
          } catch {}
        } else if (el.children && el.children.length > 0) {
          visitRoot(el, doc, win, ox, oy, depth);
        }
      }
    };

    visitRoot(document.body || document.documentElement, document, window, 0, 0, 0);
    return { items: results, hasOpenDialog };
  };

  const querySelectorDeep = (selector) => {
    const queue = [document];
    let guard = 0;
    while (queue.length > 0 && guard++ < 400) {
      const root = queue.shift();
      try {
        const hit = root.querySelector(selector);
        if (hit) return { el: hit, doc: root.ownerDocument || (root.nodeType === 9 ? root : document), ox: 0, oy: 0 };
      } catch {}
      const all = root.querySelectorAll ? root.querySelectorAll('*') : [];
      for (let i = 0; i < all.length; i++) {
        const n = all[i];
        if (n.shadowRoot) queue.push(n.shadowRoot);
        if (n.tagName === 'IFRAME') {
          try { if (n.contentDocument) queue.push(n.contentDocument); } catch {}
        }
      }
    }
    return null;
  };

  const computeFrameOffset = (el) => {
    let ox = 0;
    let oy = 0;
    let win = el.ownerDocument?.defaultView || window;
    let guard = 0;
    while (win && win !== window && guard++ < 6) {
      try {
        const fe = win.frameElement;
        if (!fe) break;
        const fr = fe.getBoundingClientRect();
        ox += fr.left;
        oy += fr.top;
        win = win.parent;
      } catch { break; }
    }
    return { ox, oy };
  };

  const findBestHitPoint = (el, doc, ox, oy) => {
    const rect = el.getBoundingClientRect();
    const probes = [
      [0.5, 0.5],
      [0.25, 0.5],
      [0.75, 0.5],
      [0.5, 0.25],
      [0.5, 0.75],
    ];
    const rootNode = el.getRootNode ? el.getRootNode() : doc;
    let bestLocalX = rect.left + rect.width / 2;
    let bestLocalY = rect.top + rect.height / 2;
    let occluded = true;

    for (const [fx, fy] of probes) {
      const lx = rect.left + rect.width * fx;
      const ly = rect.top + rect.height * fy;
      if (lx < 0 || ly < 0) continue;
      let hit = null;
      try {
        hit = typeof rootNode.elementFromPoint === 'function' ? rootNode.elementFromPoint(lx, ly) : doc.elementFromPoint(lx, ly);
      } catch {}
      if (!hit) continue;
      if (hit === el || el.contains(hit) || (hit.contains && hit.contains(el))) {
        bestLocalX = lx;
        bestLocalY = ly;
        occluded = false;
        break;
      }
    }

    return {
      x: Math.round(bestLocalX + ox),
      y: Math.round(bestLocalY + oy),
      left: Math.round(rect.left + ox),
      top: Math.round(rect.top + oy),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      occluded,
    };
  };

  const resolveInputTarget = (el, doc) => {
    if (!el) return el;
    if (el.tagName.toLowerCase() === 'label') {
      const forId = el.getAttribute('for');
      if (forId) {
        const linked = doc.getElementById(forId);
        if (linked) return linked;
      }
      const nested = el.querySelector('input, textarea, select, [contenteditable="true"], [role="textbox"]');
      if (nested) return nested;
    }
    return el;
  };

  const scoreItem = (item, queryRaw, opts) => {
    const query = norm(queryRaw);
    if (!query) return 0;
    const qTokens = query.split(' ').filter(Boolean);
    const el = item.el;
    const role = getRole(el);
    const accName = norm(getAccessibleName(el, item.doc));
    const placeholder = norm(el.getAttribute('placeholder'));
    const ariaLabel = norm(el.getAttribute('aria-label'));
    const testId = norm(el.getAttribute('data-testid') || el.getAttribute('name') || el.id);
    const href = norm(el.getAttribute('href'));

    let textScore = 0;
    const evalField = (field, weight) => {
      if (!field) return;
      if (field === query) { textScore = Math.max(textScore, 120 * weight); return; }
      if (field.startsWith(query + ' ') || field.endsWith(' ' + query) || field.includes(' ' + query + ' ')) {
        textScore = Math.max(textScore, 96 * weight); return;
      }
      if (field.startsWith(query)) { textScore = Math.max(textScore, 84 * weight); return; }
      if (field.includes(query)) {
        const ratio = Math.min(1, query.length / Math.max(query.length, field.length));
        textScore = Math.max(textScore, (58 + ratio * 24) * weight); return;
      }
      if (qTokens.length > 0) {
        const fSet = new Set(field.split(' '));
        let exact = 0;
        let partial = 0;
        for (const t of qTokens) {
          if (fSet.has(t)) exact++;
          else if (t.length >= 2 && field.includes(t)) partial++;
        }
        const cov = (exact + partial * 0.6) / qTokens.length;
        if (cov >= 0.6) textScore = Math.max(textScore, (42 + cov * 36) * weight);
      }
    };

    evalField(accName, 1.0);
    evalField(ariaLabel, 1.0);
    evalField(placeholder, opts.preferInput ? 1.0 : 0.85);
    evalField(testId, 0.82);
    if (!opts.preferInput) evalField(href, 0.45);
    if (textScore <= 0) return 0;

    let bonus = 0;
    if (opts.role) {
      const wantRole = norm(opts.role);
      if (role === wantRole || role.includes(wantRole) || wantRole.includes(role)) bonus += 36;
      else bonus -= 24;
    }
    if (opts.preferInput) {
      if (isInputEl(el)) bonus += 38;
      else if (el.tagName.toLowerCase() === 'label') bonus += 24;
      else bonus -= 24;
    } else {
      if (role === 'button' || role === 'link' || role === 'tab' || role === 'menuitem') bonus += 16;
    }
    if (item.inModal) bonus += 28;
    if (item.inViewport) bonus += 16;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') bonus -= 45;
    if (item.rect.width > 800 && item.rect.height > 400 && !isInputEl(el)) bonus -= 30;
    return Math.max(0, Math.round(textScore + bonus));
  };

  window.__sutradharRefMap = window.__sutradharRefMap || new Map();

  window.__sutradharDom = {
    version: 3,
    snapshot: () => {
      const { items, hasOpenDialog } = collectInteractive();
      // Prioritize open dialog controls, then in-viewport controls, then offscreen
      items.sort((a, b) => {
        if (a.inModal !== b.inModal) return a.inModal ? -1 : 1;
        if (a.inViewport !== b.inViewport) return a.inViewport ? -1 : 1;
        if (Math.abs(a.rect.y - b.rect.y) > 12) return a.rect.y - b.rect.y;
        return a.rect.x - b.rect.x;
      });

      const refMap = new Map();
      const elements = [];
      let idx = 0;
      const activeEl = document.activeElement;

      for (const item of items) {
        if (elements.length >= 220) break;
        const el = item.el;
        const ref = 'e' + (++idx);
        refMap.set(ref, { el, doc: item.doc, ox: item.ox, oy: item.oy });
        try { el.setAttribute('data-sutradhar-ref', ref); } catch {}
        const tag = el.tagName.toLowerCase();
        const role = getRole(el);
        const labelText = getAccessibleName(el, item.doc).slice(0, 120);
        const isPassword = tag === 'input' && (el.type || '').toLowerCase() === 'password';
        let value = undefined;
        if (!isPassword) {
          if ('value' in el && typeof el.value === 'string' && el.value) value = el.value.slice(0, 120);
          else if (el.isContentEditable) value = collapse(el.innerText || el.textContent || '', 120) || undefined;
        }
        const checked = 'checked' in el && typeof el.checked === 'boolean'
          ? el.checked
          : el.getAttribute('aria-checked') === 'true' ? true
          : el.getAttribute('aria-checked') === 'false' ? false : undefined;
        const expanded = el.getAttribute('aria-expanded') === 'true' ? true
          : el.getAttribute('aria-expanded') === 'false' ? false : undefined;
        const selected = el.getAttribute('aria-selected') === 'true' ? true : undefined;
        const focused = el === activeEl;

        elements.push({
          ref: '@' + ref,
          tag,
          role,
          text: labelText,
          landmark: item.landmark,
          inModal: item.inModal || undefined,
          inShadow: item.inShadow || undefined,
          inFrame: item.inFrame || undefined,
          name: el.getAttribute('name') || undefined,
          placeholder: el.getAttribute('placeholder') || undefined,
          href: tag === 'a' ? (el.getAttribute('href') || undefined) : undefined,
          value,
          checked,
          expanded,
          selected,
          focused: focused || undefined,
          disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
          inViewport: item.inViewport,
          rect: item.rect,
        });
      }
      window.__sutradharRefMap = refMap;

      const activeInfo = activeEl && activeEl !== document.body && activeEl !== document.documentElement
        ? {
            ref: activeEl.getAttribute?.('data-sutradhar-ref') ? '@' + activeEl.getAttribute('data-sutradhar-ref') : undefined,
            tag: activeEl.tagName?.toLowerCase(),
            role: getRole(activeEl),
            text: getAccessibleName(activeEl, document).slice(0, 80),
          }
        : undefined;

      const text = (document.body?.innerText || '').replace(/[ \\t]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n').trim().slice(0, 14000);
      return {
        url: location.href,
        title: document.title,
        readyState: document.readyState,
        hasOpenDialog,
        activeElement: activeInfo,
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
          scrollX: Math.round(window.scrollX),
          scrollY: Math.round(window.scrollY),
          scrollHeight: document.documentElement.scrollHeight,
        },
        totalInteractive: items.length,
        elements,
        text,
      };
    },

    locate: (opts) => {
      const ref = (opts.ref || '').replace(/^@/, '');
      const selector = opts.selector || '';
      const text = opts.text || '';
      const role = opts.role || '';
      const preferInput = Boolean(opts.preferInput);
      const matchIndex = typeof opts.index === 'number' && opts.index >= 1 ? Math.floor(opts.index) - 1 : 0;

      let el = null;
      let doc = document;
      let via = 'ref';

      if (ref) {
        const entry = window.__sutradharRefMap?.get(ref);
        if (entry && entry.el && entry.el.isConnected) {
          el = entry.el;
          doc = entry.doc || entry.el.ownerDocument || document;
          via = 'ref-map';
        } else {
          const hit = querySelectorDeep('[data-sutradhar-ref="' + CSS.escape(ref) + '"]');
          if (hit) { el = hit.el; doc = hit.doc; via = 'ref-attr'; }
        }
      }
      if (!el && selector) {
        const hit = querySelectorDeep(selector);
        if (hit) { el = hit.el; doc = hit.doc; via = 'selector'; }
      }
      if (!el && text) {
        const { items } = collectInteractive();
        const scored = [];
        for (const item of items) {
          const score = scoreItem(item, text, { role, preferInput });
          if (score >= 42) scored.push({ item, score });
        }
        scored.sort((a, b) => b.score - a.score);
        if (scored.length > 0) {
          const picked = scored[Math.min(matchIndex, scored.length - 1)];
          el = picked.item.el;
          doc = picked.item.doc;
          via = 'semantic';
        }
      }

      if (!el) return null;
      if (preferInput) el = resolveInputTarget(el, doc);

      try { el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'center' }); } catch {
        try { el.scrollIntoView(); } catch {}
      }

      const { ox, oy } = computeFrameOffset(el);
      const hit = findBestHitPoint(el, doc, ox, oy);

      window.__sutradharLastTarget = { el, doc, ox, oy };
      window.__sutradharClickReceived = 0;
      const onProbe = () => { window.__sutradharClickReceived = (window.__sutradharClickReceived || 0) + 1; };
      el.addEventListener('click', onProbe, { once: true, capture: true });
      el.addEventListener('mousedown', onProbe, { once: true, capture: true });
      setTimeout(() => {
        try { el.removeEventListener('click', onProbe, true); el.removeEventListener('mousedown', onProbe, true); } catch {}
      }, 1800);

      return {
        ...hit,
        via,
        tag: el.tagName.toLowerCase(),
        role: getRole(el),
        isInput: isInputEl(el),
        isContentEditable: Boolean(el.isContentEditable),
        text: getAccessibleName(el, doc).slice(0, 100),
      };
    },

    fallbackClickLast: (button, clickCount) => {
      const target = window.__sutradharLastTarget;
      if (!target || !target.el || !target.el.isConnected) return false;
      const el = target.el;
      const win = el.ownerDocument?.defaultView || window;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const btnNum = button === 'right' ? 2 : button === 'middle' ? 1 : 0;
      const common = { bubbles: true, cancelable: true, view: win, clientX: cx, clientY: cy, button: btnNum };
      try { el.focus({ preventScroll: true }); } catch {}
      try {
        el.dispatchEvent(new PointerEvent('pointerdown', { ...common, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
        el.dispatchEvent(new MouseEvent('mousedown', common));
        el.dispatchEvent(new PointerEvent('pointerup', { ...common, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
        el.dispatchEvent(new MouseEvent('mouseup', common));
        if (btnNum === 0) {
          if (typeof el.click === 'function') el.click();
          else el.dispatchEvent(new MouseEvent('click', common));
          if (clickCount >= 2) el.dispatchEvent(new MouseEvent('dblclick', { ...common, detail: 2 }));
        } else if (btnNum === 2) {
          el.dispatchEvent(new MouseEvent('contextmenu', common));
        }
        return true;
      } catch {
        try { if (typeof el.click === 'function') { el.click(); return true; } } catch {}
        return false;
      }
    },

    readLastInputValue: () => {
      const el = window.__sutradharLastTarget?.el || document.activeElement;
      if (!el) return null;
      if ('value' in el && typeof el.value === 'string') return el.value;
      if (el.isContentEditable) return (el.innerText || el.textContent || '').trim();
      return null;
    },

    forceSetLastInputValue: (val) => {
      const el = window.__sutradharLastTarget?.el || document.activeElement;
      if (!el) return false;
      try { el.focus({ preventScroll: true }); } catch {}
      if ('value' in el) {
        const tag = el.tagName;
        const proto = tag === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, val);
        else el.value = val;
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: val }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
      if (el.isContentEditable) {
        try {
          document.execCommand('selectAll', false);
          document.execCommand('insertText', false, val);
          return true;
        } catch {
          el.textContent = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          return true;
        }
      }
      return false;
    },
  };
})();`

const SNAPSHOT_SCRIPT = `${DOM_ENGINE_BOOTSTRAP} window.__sutradharDom.snapshot();`

function buildLocateElementScript(target: {
  ref?: string
  selector?: string
  text?: string
  role?: string
  index?: number
  preferInput?: boolean
}) {
  return `${DOM_ENGINE_BOOTSTRAP} window.__sutradharDom.locate(${JSON.stringify({
    ref: target.ref ? target.ref.replace(/^@/, "") : "",
    selector: target.selector ?? "",
    text: target.text ?? "",
    role: target.role ?? "",
    index: target.index,
    preferInput: Boolean(target.preferInput),
  })});`
}

function buildAgentVisualOverlayScript(input: {
  x: number
  y: number
  label: string
  rect?: { left: number; top: number; width: number; height: number }
  ripple?: boolean
}) {
  const x = Math.round(input.x)
  const y = Math.round(input.y)
  const label = JSON.stringify(input.label.slice(0, 64))
  const rect = input.rect ? JSON.stringify(input.rect) : "null"
  const ripple = Boolean(input.ripple)
  return `(() => {
    const ROOT_ID = '__sutradhar_agent_live_root__';
    let root = document.getElementById(ROOT_ID);
    if (!root) {
      root = document.createElement('div');
      root.id = ROOT_ID;
      root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;overflow:hidden;';
      document.documentElement.appendChild(root);
    }

    let box = document.getElementById('__sutradhar_agent_box__');
    if (!box) {
      box = document.createElement('div');
      box.id = '__sutradhar_agent_box__';
      box.style.cssText = 'position:fixed;border-radius:10px;border:2px solid #0284c7;background:rgba(14,165,233,0.11);box-shadow:0 0 0 4px rgba(56,189,248,0.22);pointer-events:none;transition:all 220ms cubic-bezier(0.22,1,0.36,1),opacity 300ms ease;opacity:0;';
      root.appendChild(box);
    }
    const r = ${rect};
    if (r && r.width > 0 && r.height > 0) {
      box.style.left = Math.max(0, r.left - 3) + 'px';
      box.style.top = Math.max(0, r.top - 3) + 'px';
      box.style.width = (r.width + 6) + 'px';
      box.style.height = (r.height + 6) + 'px';
      box.style.opacity = '1';
    } else {
      box.style.opacity = '0';
    }

    let cursor = document.getElementById('__sutradhar_agent_cursor__');
    if (!cursor) {
      cursor = document.createElement('div');
      cursor.id = '__sutradhar_agent_cursor__';
      cursor.style.cssText = 'position:fixed;left:0;top:0;display:flex;align-items:flex-start;gap:6px;pointer-events:none;transition:transform 260ms cubic-bezier(0.22,1,0.36,1),opacity 260ms ease;will-change:transform;';
      cursor.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" style="filter:drop-shadow(0 3px 6px rgba(2,132,199,0.45));flex-shrink:0;"><path d="M5 3l14 9-6.5 1.8L9 20.5 5 3z" fill="#0284c7" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/></svg><span id="__sutradhar_agent_badge__" style="margin-top:14px;padding:3px 9px;border-radius:999px;background:rgba(15,23,42,0.88);color:#f8fafc;font:600 11px/1.3 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;white-space:nowrap;box-shadow:0 6px 16px rgba(15,23,42,0.28);border:1px solid rgba(56,189,248,0.45);"></span>';
      root.appendChild(cursor);
    }
    const badge = document.getElementById('__sutradhar_agent_badge__');
    if (badge) badge.textContent = ${label};
    cursor.style.opacity = '1';
    cursor.style.transform = 'translate3d(${x}px, ${y}px, 0)';

    if (${ripple}) {
      const dot = document.createElement('div');
      dot.style.cssText = 'position:fixed;left:${x}px;top:${y}px;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:999px;border:2.5px solid #0284c7;background:rgba(14,165,233,0.24);pointer-events:none;transform:scale(0.45);opacity:1;transition:transform 320ms ease-out,opacity 320ms ease-out;';
      root.appendChild(dot);
      requestAnimationFrame(() => { dot.style.transform = 'scale(1.85)'; dot.style.opacity = '0'; });
      setTimeout(() => dot.remove(), 360);
    }

    clearTimeout(window.__sutradharAgentFadeTimer__);
    window.__sutradharAgentFadeTimer__ = setTimeout(() => {
      if (cursor) cursor.style.opacity = '0';
      if (box) box.style.opacity = '0';
    }, 2200);
  })()`
}

export async function executeInbuiltBrowserAgentCommand(
  action: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  ensureInbuiltBrowserSession()

  // Handle commands that don't require an already-mounted webview first
  if (action === "open" || action === "navigate") {
    const url = typeof payload.url === "string" ? payload.url.trim() : ""
    if (!url) throw new Error("url is required")
    const newTab = Boolean(payload.newTab)
    setAgentActivity(true, `Opening ${url}`)
    try {
      broadcastToWindows("inbuilt-browser-agent-command", { type: "open", url, newTab })
      await delay(350)
      const wc = await waitForWebview(6000)
      if (!newTab && !wc.isLoadingMainFrame() && normalizeUrlCompare(wc.getURL()) !== normalizeUrlCompare(url)) {
        await wc.loadURL(url).catch(() => undefined)
      }
      await waitForLoadSettle(wc, 8000)
      const snapshot = await wc.executeJavaScript(SNAPSHOT_SCRIPT).catch(() => ({ url: wc.getURL(), title: wc.getTitle() }))
      return { ok: true, action, url: wc.getURL(), title: wc.getTitle(), snapshot }
    } finally {
      setAgentActivity(false)
    }
  }

  if (action === "tabs") {
    const tabAction = String(payload.action || "list")
    if (tabAction === "list") {
      const live = getInbuiltBrowserWebviews()
      return {
        ok: true,
        activeTabId: rendererRegistry.activeTabId,
        tabs:
          rendererRegistry.tabs.length > 0
            ? rendererRegistry.tabs
            : live.map((wc, i) => ({
                tabId: `wv_${wc.id}`,
                webContentsId: wc.id,
                url: wc.getURL(),
                title: wc.getTitle(),
                active: i === live.length - 1,
              })),
      }
    }
    setAgentActivity(true, `Tabs: ${tabAction}`)
    try {
      broadcastToWindows("inbuilt-browser-agent-command", {
        type: "tabs",
        tabAction,
        tabId: typeof payload.tabId === "string" ? payload.tabId : undefined,
        url: typeof payload.url === "string" ? payload.url : undefined,
      })
      await delay(350)
      return { ok: true, action: tabAction, tabs: rendererRegistry.tabs, activeTabId: rendererRegistry.activeTabId }
    } finally {
      setAgentActivity(false)
    }
  }

  if (action === "cookies") {
    const cookieAction = String(payload.action || "list")
    if (cookieAction === "list") {
      const cookies = await listInbuiltBrowserCookies({
        url: typeof payload.url === "string" ? payload.url : undefined,
        domain: typeof payload.domain === "string" ? payload.domain : undefined,
      })
      return {
        ok: true,
        count: cookies.length,
        cookies: cookies.slice(0, 80).map((c) => ({
          name: c.name,
          domain: c.domain,
          path: c.path,
          secure: c.secure,
          httpOnly: c.httpOnly,
          sameSite: c.sameSite,
          hasValue: c.value.length > 0,
        })),
      }
    }
    if (cookieAction === "set") {
      await setInbuiltBrowserCookie({
        url: typeof payload.url === "string" ? payload.url : undefined,
        name: String(payload.name || ""),
        value: String(payload.value || ""),
        domain: typeof payload.domain === "string" ? payload.domain : undefined,
        path: typeof payload.path === "string" ? payload.path : "/",
        secure: typeof payload.secure === "boolean" ? payload.secure : undefined,
        httpOnly: typeof payload.httpOnly === "boolean" ? payload.httpOnly : undefined,
      })
      return { ok: true, set: true }
    }
    if (cookieAction === "delete") {
      const url = String(payload.url || "")
      const name = String(payload.name || "")
      if (!url || !name) throw new Error("url and name are required to delete a cookie")
      await deleteInbuiltBrowserCookie(url, name)
      return { ok: true, deleted: true }
    }
    throw new Error(`Unsupported cookie action: ${cookieAction}`)
  }

  // Always reveal the docked right-pane browser so the user watches the agent live
  broadcastToWindows("inbuilt-browser-agent-command", { type: "ensure-open" })
  let wc = getActiveWebview()
  if (!wc) {
    wc = await waitForWebview(5000)
  }

  const initialLabel =
    action === "snapshot"
      ? "Reading interactive page elements"
      : action === "screenshot"
        ? "Inspecting visual screenshot"
        : action === "scroll"
          ? `Scrolling ${String(payload.direction || "down")}`
          : action === "click"
            ? `Clicking ${String(payload.text || payload.ref || payload.selector || "element")}`
            : action === "type"
              ? `Typing into ${String(payload.targetText || payload.ref || payload.selector || "field")}`
              : action === "hover"
                ? `Hovering ${String(payload.text || payload.ref || payload.selector || "element")}`
                : `Browser: ${action}`

  setAgentActivity(true, initialLabel)
  try {
    const safeSnapshot = async () =>
      wc.executeJavaScript(SNAPSHOT_SCRIPT).catch(() => ({ url: wc.getURL(), title: wc.getTitle(), elements: [] }))

    const visibleElementHints = async () => {
      try {
        const snap = (await safeSnapshot()) as { elements?: Array<{ ref?: string; role?: string; text?: string }> }
        const list = Array.isArray(snap?.elements) ? snap.elements : []
        return list
          .filter((e) => e.text)
          .slice(0, 10)
          .map((e) => `${e.ref}[${e.role || "el"}:"${String(e.text).slice(0, 30)}"]`)
          .join(", ")
      } catch {
        return ""
      }
    }

    if (action === "history_nav") {
      const nav = String(payload.action || "reload")
      setAgentActivity(true, nav === "back" ? "Going back" : nav === "forward" ? "Going forward" : "Reloading page")
      if (nav === "back" && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
      else if (nav === "forward" && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward()
      else if (nav === "hard_reload") wc.reloadIgnoringCache()
      else wc.reload()
      await waitForLoadSettle(wc, 6000)
      const snapshot = payload.skipSnapshot ? undefined : await safeSnapshot()
      return { ok: true, action: nav, url: wc.getURL(), title: wc.getTitle(), snapshot }
    }

    if (action === "snapshot") {
      const snapshot = await wc.executeJavaScript(SNAPSHOT_SCRIPT)
      return { ok: true, snapshot }
    }

    if (action === "screenshot" || action === "som_screenshot") {
      const annotate = action === "som_screenshot" || Boolean(payload.annotate)
      let snapshot: unknown = undefined
      if (annotate) {
        snapshot = await wc
          .executeJavaScript(`${DOM_ENGINE_BOOTSTRAP} (() => {
            const snap = window.__sutradharDom.snapshot();
            const ROOT_ID = '__sutradhar_som_overlay__';
            document.getElementById(ROOT_ID)?.remove();
            const root = document.createElement('div');
            root.id = ROOT_ID;
            root.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;overflow:hidden;';
            const els = Array.isArray(snap.elements) ? snap.elements : [];
            for (const item of els.slice(0, 85)) {
              if (!item || typeof item.left !== 'number' || typeof item.top !== 'number') continue;
              if (item.width <= 0 || item.height <= 0) continue;
              if (item.top > window.innerHeight || item.top + item.height < 0) continue;
              const box = document.createElement('div');
              box.style.cssText = 'position:fixed;left:' + item.left + 'px;top:' + item.top + 'px;width:' + item.width + 'px;height:' + item.height + 'px;border:1.5px solid #0284c7;background:rgba(2,132,199,0.06);box-sizing:border-box;border-radius:3px;';
              const tag = document.createElement('span');
              tag.textContent = item.ref;
              tag.style.cssText = 'position:absolute;left:-1px;top:-15px;padding:0 4px;border-radius:3px;background:#0284c7;color:#fff;font:700 10px/14px Consolas,monospace;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,0.35);';
              box.appendChild(tag);
              root.appendChild(box);
            }
            document.documentElement.appendChild(root);
            return snap;
          })()`)
          .catch(() => undefined)
        await delay(65)
      }

      const vp = await wc
        .executeJavaScript(
          "({ viewportWidth: Math.max(1, Math.round(window.innerWidth)), viewportHeight: Math.max(1, Math.round(window.innerHeight)), dpr: Number(window.devicePixelRatio || 1) })",
        )
        .catch(() => ({ viewportWidth: 0, viewportHeight: 0, dpr: 1 }))

      let image = await wc.capturePage()
      if (annotate) {
        await wc.executeJavaScript("document.getElementById('__sutradhar_som_overlay__')?.remove()").catch(() => undefined)
      }

      // Normalize captured image to 1:1 CSS viewport pixel space so screenshot (x, y) == browser_click (x, y) at any DPI!
      const rawSize = image.getSize()
      if (
        vp.viewportWidth > 0 &&
        vp.viewportHeight > 0 &&
        (Math.abs(rawSize.width - vp.viewportWidth) > 2 || Math.abs(rawSize.height - vp.viewportHeight) > 2)
      ) {
        image = image.resize({ width: vp.viewportWidth, height: vp.viewportHeight, quality: "best" })
      }
      const size = image.getSize()
      const png = image.toPNG()
      return {
        ok: true,
        url: wc.getURL(),
        title: wc.getTitle(),
        width: size.width,
        height: size.height,
        viewportWidth: vp.viewportWidth || size.width,
        viewportHeight: vp.viewportHeight || size.height,
        devicePixelRatio: vp.dpr || 1,
        annotated: annotate,
        ...(snapshot ? { snapshot } : {}),
        mime: "image/png",
        dataUrl: `data:image/png;base64,${png.toString("base64")}`,
      }
    }

    if (action === "click") {
      let x = typeof payload.x === "number" ? payload.x : undefined
      let y = typeof payload.y === "number" ? payload.y : undefined
      let matched: {
        x: number
        y: number
        left?: number
        top?: number
        width?: number
        height?: number
        occluded?: boolean
        via?: string
        tag?: string
        role?: string
        text?: string
      } | null = null

      if (x === undefined || y === undefined) {
        matched = await wc.executeJavaScript(
          buildLocateElementScript({
            ref: typeof payload.ref === "string" ? payload.ref : undefined,
            selector: typeof payload.selector === "string" ? payload.selector : undefined,
            text: typeof payload.text === "string" ? payload.text : undefined,
            role: typeof payload.role === "string" ? payload.role : undefined,
            index: typeof payload.index === "number" ? payload.index : undefined,
            preferInput: false,
          }),
        )
        if (!matched) {
          const hints = await visibleElementHints()
          throw new Error(
            `Could not find target element to click (${String(payload.ref || payload.text || payload.selector || "unspecified")}).${hints ? ` Visible elements: ${hints}` : " Call browser_snapshot first."}`,
          )
        }
        x = matched.x
        y = matched.y
      } else if (payload.coordSpace === "normalized_1000") {
        const vp = await wc
          .executeJavaScript("({ w: Math.max(1, window.innerWidth), h: Math.max(1, window.innerHeight) })")
          .catch(() => ({ w: 1280, h: 800 }))
        x = Math.round((Math.max(0, Math.min(1000, x)) / 1000) * vp.w)
        y = Math.round((Math.max(0, Math.min(1000, y)) / 1000) * vp.h)
      }

      const targetLabel = matched?.text || String(payload.text || payload.ref || payload.selector || "target")
      setAgentActivity(true, `Clicking "${targetLabel.slice(0, 36)}"`)
      await wc
        .executeJavaScript(
          buildAgentVisualOverlayScript({
            x,
            y,
            label: `Clicking ${targetLabel.slice(0, 28)}`,
            rect:
              matched && typeof matched.left === "number" && typeof matched.top === "number"
                ? {
                    left: matched.left,
                    top: matched.top,
                    width: matched.width ?? 0,
                    height: matched.height ?? 0,
                  }
                : undefined,
            ripple: true,
          }),
        )
        .catch(() => undefined)

      const urlBefore = wc.getURL()
      const button = payload.button === "right" ? "right" : payload.button === "middle" ? "middle" : "left"
      const clickCount = typeof payload.clickCount === "number" ? Math.max(1, Math.min(2, payload.clickCount)) : 1
      let clickVia: "input-event" | "dom-fallback" = "input-event"

      try {
        wc.focus()
      } catch {}

      if (matched?.occluded) {
        const fbOk = await wc
          .executeJavaScript(`window.__sutradharDom?.fallbackClickLast(${JSON.stringify(button)}, ${clickCount})`)
          .catch(() => false)
        if (fbOk) clickVia = "dom-fallback"
      } else {
        wc.sendInputEvent({ type: "mouseMove", x, y })
        await delay(55)
        for (let i = 0; i < clickCount; i++) {
          wc.sendInputEvent({ type: "mouseDown", x, y, button, clickCount: i + 1 })
          await delay(25)
          wc.sendInputEvent({ type: "mouseUp", x, y, button, clickCount: i + 1 })
          if (i < clickCount - 1) await delay(45)
        }
        await delay(110)

        // Verify the click actually reached the target element; if swallowed by focus/overlay, run synthetic DOM fallback
        if (matched && wc.getURL() === urlBefore && !wc.isLoadingMainFrame()) {
          const received = await wc.executeJavaScript("Number(window.__sutradharClickReceived || 0)").catch(() => 1)
          if (received === 0) {
            const fbOk = await wc
              .executeJavaScript(`window.__sutradharDom?.fallbackClickLast(${JSON.stringify(button)}, ${clickCount})`)
              .catch(() => false)
            if (fbOk) clickVia = "dom-fallback"
          }
        }
      }

      await delay(180)
      await waitForLoadSettle(wc, 4500)
      const snapshot = payload.skipSnapshot ? undefined : await safeSnapshot()
      return {
        ok: true,
        clicked: {
          x,
          y,
          via: clickVia,
          groundedVia: matched?.via ?? "coords",
          role: matched?.role,
          target: matched?.text || payload.ref || payload.selector || `${x},${y}`,
        },
        url: wc.getURL(),
        title: wc.getTitle(),
        snapshot,
      }
    }

    if (action === "type") {
      const text = typeof payload.text === "string" ? payload.text : ""
      const clear = payload.clear !== false
      const submit = Boolean(payload.submit)
      const ref = typeof payload.ref === "string" ? payload.ref : undefined
      const selector = typeof payload.selector === "string" ? payload.selector : undefined
      const targetText = typeof payload.targetText === "string" ? payload.targetText : undefined
      const role = typeof payload.role === "string" ? payload.role : undefined
      const index = typeof payload.index === "number" ? payload.index : undefined

      let focused: {
        x: number
        y: number
        left: number
        top: number
        width: number
        height: number
        tag: string
        role?: string
        isContentEditable?: boolean
        text?: string
        via?: string
      } | null = null

      if (ref || selector || targetText) {
        focused = await wc.executeJavaScript(
          buildLocateElementScript({ ref, selector, text: targetText, role, index, preferInput: true }),
        )
        if (!focused) {
          const hints = await visibleElementHints()
          throw new Error(
            `Could not locate input element (${String(ref || targetText || selector)}).${hints ? ` Visible elements: ${hints}` : " Call browser_snapshot first."}`,
          )
        }
        await wc
          .executeJavaScript(
            buildAgentVisualOverlayScript({
              x: focused.x,
              y: focused.y,
              label: `Typing "${text.slice(0, 22)}${text.length > 22 ? "…" : ""}"`,
              rect: { left: focused.left, top: focused.top, width: focused.width, height: focused.height },
              ripple: true,
            }),
          )
          .catch(() => undefined)
        try {
          wc.focus()
        } catch {}
        await wc.executeJavaScript("try { window.__sutradharLastTarget?.el?.focus({ preventScroll: true }); } catch {}").catch(() => undefined)
        wc.sendInputEvent({ type: "mouseMove", x: focused.x, y: focused.y })
        await delay(45)
        wc.sendInputEvent({ type: "mouseDown", x: focused.x, y: focused.y, button: "left", clickCount: 1 })
        await delay(20)
        wc.sendInputEvent({ type: "mouseUp", x: focused.x, y: focused.y, button: "left", clickCount: 1 })
        await delay(60)
      } else {
        try {
          wc.focus()
        } catch {}
      }

      if (clear) {
        // Safe cross-editor clear (preserves ProseMirror/TipTap/Lexical/Notion state while also clearing native inputs)
        const selectAllMod = process.platform === "darwin" ? "meta" : "control"
        wc.sendInputEvent({ type: "keyDown", keyCode: "A", modifiers: [selectAllMod] })
        wc.sendInputEvent({ type: "keyUp", keyCode: "A", modifiers: [selectAllMod] })
        await delay(25)
        wc.sendInputEvent({ type: "keyDown", keyCode: "Backspace" })
        wc.sendInputEvent({ type: "keyUp", keyCode: "Backspace" })
        await delay(30)
      }

      if (text) {
        await wc.insertText(text)
        await delay(45)
        // Verify typed value actually landed; fallback to React prototype setter / execCommand if input ignored insertText
        const observedVal = await wc.executeJavaScript("window.__sutradharDom?.readLastInputValue()").catch(() => null)
        if (typeof observedVal === "string" && observedVal.length === 0 && text.trim().length > 0) {
          await wc
            .executeJavaScript(`window.__sutradharDom?.forceSetLastInputValue(${JSON.stringify(text)})`)
            .catch(() => false)
          await delay(35)
        }
      }

      const verifiedValue = await wc
        .executeJavaScript("window.__sutradharDom?.readLastInputValue()")
        .then((v) => (typeof v === "string" ? v.slice(0, 120) : undefined))
        .catch(() => undefined)

      if (submit) {
        wc.sendInputEvent({ type: "keyDown", keyCode: "Return" })
        wc.sendInputEvent({ type: "keyUp", keyCode: "Return" })
        await delay(260)
        await waitForLoadSettle(wc, 5000)
      }

      const snapshot = payload.skipSnapshot ? undefined : await safeSnapshot()
      return {
        ok: true,
        target: focused?.text || ref || targetText || selector || "focused-input",
        groundedVia: focused?.via ?? "focused",
        typedLength: text.length,
        verifiedValue,
        submitted: submit,
        url: wc.getURL(),
        title: wc.getTitle(),
        snapshot,
      }
    }

    if (action === "press_key") {
      const rawKey = String(payload.key || "").trim()
      if (!rawKey) throw new Error("key is required")
      const modSet = new Set<"control" | "shift" | "alt" | "meta">()
      if (Array.isArray(payload.modifiers)) {
        for (const m of payload.modifiers) {
          const low = String(m).toLowerCase()
          if (low === "ctrl" || low === "control") modSet.add("control")
          else if (low === "shift") modSet.add("shift")
          else if (low === "alt") modSet.add("alt")
          else if (low === "meta" || low === "cmd" || low === "command") modSet.add("meta")
        }
      }
      // Also parse combo strings like "Ctrl+A", "Control+Enter", "Shift+Tab"
      let mainKey = rawKey
      if (rawKey.includes("+") && rawKey.length > 1) {
        const parts = rawKey.split("+").map((p) => p.trim()).filter(Boolean)
        mainKey = parts.pop() || rawKey
        for (const p of parts) {
          const low = p.toLowerCase()
          if (low === "ctrl" || low === "control") modSet.add("control")
          else if (low === "shift") modSet.add("shift")
          else if (low === "alt") modSet.add("alt")
          else if (low === "meta" || low === "cmd" || low === "command") modSet.add("meta")
        }
      }
      const modifiers = [...modSet]
      const keyCode = mainKey === "Enter" ? "Return" : mainKey === "Esc" ? "Escape" : mainKey
      try {
        wc.focus()
      } catch {}
      wc.sendInputEvent({ type: "keyDown", keyCode, modifiers })
      if (keyCode.length === 1 && modifiers.length === 0) {
        wc.sendInputEvent({ type: "char", keyCode, modifiers })
      }
      wc.sendInputEvent({ type: "keyUp", keyCode, modifiers })
      await delay(200)
      await waitForLoadSettle(wc, 3000)
      const snapshot = payload.skipSnapshot ? undefined : await safeSnapshot()
      return { ok: true, key: keyCode, modifiers, url: wc.getURL(), title: wc.getTitle(), snapshot }
    }

    if (action === "select") {
      const ref = typeof payload.ref === "string" ? payload.ref : undefined
      const selector = typeof payload.selector === "string" ? payload.selector : undefined
      const targetText = typeof payload.targetText === "string" ? payload.targetText : undefined
      const option = String(payload.option || "").trim()
      if (!option) throw new Error("option is required")

      const located = await wc.executeJavaScript(
        buildLocateElementScript({ ref, selector, text: targetText, role: "combobox" }),
      )
      if (!located) {
        const hints = await visibleElementHints()
        throw new Error(
          `Could not locate select/dropdown element.${hints ? ` Visible elements: ${hints}` : " Call browser_snapshot first."}`,
        )
      }

      if (located.tag === "select") {
        const selectedVal = await wc.executeJavaScript(`(() => {
          const el = window.__sutradharLastTarget?.el;
          if (!(el instanceof HTMLSelectElement)) return null;
          const needle = ${JSON.stringify(option)}.toLowerCase().trim();
          const opts = Array.from(el.options);
          const match = opts.find((o) => o.value === ${JSON.stringify(option)} || o.text.trim().toLowerCase() === needle)
            || opts.find((o) => o.text.trim().toLowerCase().includes(needle) || o.value.toLowerCase().includes(needle));
          if (!match) return null;
          el.value = match.value;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return match.text.trim() || match.value;
        })()`)
        if (!selectedVal) {
          throw new Error(`Option "${option}" not found in native <select> element`)
        }
        await delay(140)
        const snapshot = payload.skipSnapshot ? undefined : await safeSnapshot()
        return { ok: true, selected: selectedVal, via: "native-select", snapshot }
      }

      // Modern custom ARIA dropdown (Radix, Shadcn, MUI, Headless UI, Ant Design, etc.):
      // 1. Click to open popup
      try {
        wc.focus()
      } catch {}
      wc.sendInputEvent({ type: "mouseMove", x: located.x, y: located.y })
      await delay(40)
      wc.sendInputEvent({ type: "mouseDown", x: located.x, y: located.y, button: "left", clickCount: 1 })
      wc.sendInputEvent({ type: "mouseUp", x: located.x, y: located.y, button: "left", clickCount: 1 })
      await delay(220)

      // 2. Locate the option inside opened listbox/menu and click it
      let optMatch = await wc.executeJavaScript(
        buildLocateElementScript({ text: option, role: "option" }),
      )
      if (!optMatch) {
        optMatch = await wc.executeJavaScript(buildLocateElementScript({ text: option, role: "menuitem" }))
      }
      if (!optMatch) {
        optMatch = await wc.executeJavaScript(buildLocateElementScript({ text: option }))
      }
      if (!optMatch) {
        throw new Error(`Opened dropdown "${located.text || ref || selector}", but could not find option "${option}".`)
      }
      wc.sendInputEvent({ type: "mouseMove", x: optMatch.x, y: optMatch.y })
      await delay(40)
      wc.sendInputEvent({ type: "mouseDown", x: optMatch.x, y: optMatch.y, button: "left", clickCount: 1 })
      wc.sendInputEvent({ type: "mouseUp", x: optMatch.x, y: optMatch.y, button: "left", clickCount: 1 })
      await delay(180)
      const snapshot = payload.skipSnapshot ? undefined : await safeSnapshot()
      return { ok: true, selected: optMatch.text || option, via: "aria-combobox", snapshot }
    }

    if (action === "hover") {
      const matched = await wc.executeJavaScript(
        buildLocateElementScript({
          ref: typeof payload.ref === "string" ? payload.ref : undefined,
          selector: typeof payload.selector === "string" ? payload.selector : undefined,
          text: typeof payload.text === "string" ? payload.text : undefined,
          role: typeof payload.role === "string" ? payload.role : undefined,
          index: typeof payload.index === "number" ? payload.index : undefined,
        }),
      )
      if (!matched) throw new Error("Could not find element to hover")
      await wc
        .executeJavaScript(
          buildAgentVisualOverlayScript({
            x: matched.x,
            y: matched.y,
            label: `Hovering ${(matched.text || "element").slice(0, 24)}`,
            rect: { left: matched.left, top: matched.top, width: matched.width, height: matched.height },
          }),
        )
        .catch(() => undefined)
      try {
        wc.focus()
      } catch {}
      wc.sendInputEvent({ type: "mouseMove", x: matched.x, y: matched.y })
      await delay(180)
      const snapshot = payload.skipSnapshot ? undefined : await safeSnapshot()
      return { ok: true, hovered: matched, snapshot }
    }

    if (action === "scroll") {
      const direction = String(payload.direction || "down")
      const amount = typeof payload.amount === "number" ? payload.amount : 560
      const ref = typeof payload.ref === "string" ? payload.ref.replace(/^@/, "") : ""
      const selector = typeof payload.selector === "string" ? payload.selector : ""
      const pos = await wc.executeJavaScript(`${DOM_ENGINE_BOOTSTRAP} (() => {
        const dir = ${JSON.stringify(direction)};
        const amt = ${JSON.stringify(amount)};
        const ref = ${JSON.stringify(ref)};
        const selector = ${JSON.stringify(selector)};

        const scrollTarget = (el) => {
          if (dir === 'top') el.scrollTo({ top: 0, behavior: 'instant' });
          else if (dir === 'bottom') el.scrollTo({ top: el.scrollHeight, behavior: 'instant' });
          else if (dir === 'up') el.scrollBy({ top: -amt, behavior: 'instant' });
          else if (dir === 'down') el.scrollBy({ top: amt, behavior: 'instant' });
          else if (dir === 'left') el.scrollBy({ left: -amt, behavior: 'instant' });
          else if (dir === 'right') el.scrollBy({ left: amt, behavior: 'instant' });
        };

        let container = null;
        if (ref) {
          const entry = window.__sutradharRefMap?.get(ref);
          if (entry?.el?.isConnected) container = entry.el;
        }
        if (!container && selector) {
          try { container = document.querySelector(selector); } catch {}
        }

        if (container) {
          scrollTarget(container);
          return {
            scrolledContainer: container.tagName.toLowerCase(),
            scrollX: Math.round(container.scrollLeft),
            scrollY: Math.round(container.scrollTop),
            scrollHeight: container.scrollHeight,
          };
        }

        const beforeY = window.scrollY;
        const beforeX = window.scrollX;
        if (dir === 'top') window.scrollTo({ top: 0, behavior: 'instant' });
        else if (dir === 'bottom') window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
        else if (dir === 'up') window.scrollBy({ top: -amt, behavior: 'instant' });
        else if (dir === 'down') window.scrollBy({ top: amt, behavior: 'instant' });
        else if (dir === 'left') window.scrollBy({ left: -amt, behavior: 'instant' });
        else if (dir === 'right') window.scrollBy({ left: amt, behavior: 'instant' });

        // If window didn't move (SPA with inner scroll container like Gmail/Slack/Discord/Notion), find largest scrollable container
        if (window.scrollY === beforeY && window.scrollX === beforeX) {
          let best = null;
          let bestArea = 0;
          const all = document.querySelectorAll('main, [role="main"], section, div');
          for (let i = 0; i < Math.min(all.length, 600); i++) {
            const el = all[i];
            const st = window.getComputedStyle(el);
            const canY = (st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 40;
            const canX = (st.overflowX === 'auto' || st.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 40;
            if ((dir === 'left' || dir === 'right') ? !canX : !canY) continue;
            const r = el.getBoundingClientRect();
            const area = r.width * r.height;
            if (area > bestArea && r.width > 180 && r.height > 140) {
              bestArea = area;
              best = el;
            }
          }
          if (best) {
            scrollTarget(best);
            return {
              scrolledContainer: best.tagName.toLowerCase() + (best.id ? '#' + best.id : ''),
              scrollX: Math.round(best.scrollLeft),
              scrollY: Math.round(best.scrollTop),
              scrollHeight: best.scrollHeight,
            };
          }
        }

        return {
          scrolledContainer: 'window',
          scrollX: Math.round(window.scrollX),
          scrollY: Math.round(window.scrollY),
          scrollHeight: document.documentElement.scrollHeight,
        };
      })()`)
      await delay(140)
      const snapshot = payload.skipSnapshot ? undefined : await safeSnapshot()
      return { ok: true, ...pos, snapshot }
    }

    if (action === "batch") {
      const rawSteps = Array.isArray(payload.steps) ? payload.steps.slice(0, 12) : []
      if (rawSteps.length === 0) throw new Error("steps array (1-12 browser steps) is required for browser_batch")
      const results: Array<Record<string, unknown>> = []
      for (let i = 0; i < rawSteps.length; i++) {
        const step = rawSteps[i] as Record<string, unknown>
        const stepAction = typeof step?.action === "string" ? step.action.trim() : ""
        if (!stepAction || stepAction === "batch") {
          throw new Error(`Invalid browser_batch step #${i + 1}: action is required and cannot nest batch`)
        }
        const params =
          step.params && typeof step.params === "object" && !Array.isArray(step.params)
            ? (step.params as Record<string, unknown>)
            : step
        const stepRes = await executeInbuiltBrowserAgentCommand(stepAction, {
          ...params,
          skipSnapshot: true,
        })
        results.push({
          step: i + 1,
          action: stepAction,
          ok: stepRes.ok !== false,
          url: stepRes.url,
          detail: stepRes.clicked || stepRes.selected || stepRes.typedLength || stepRes.key || undefined,
        })
        const pause = typeof step.delayAfterMs === "number" ? Math.min(2000, Math.max(0, step.delayAfterMs)) : 90
        if (pause > 0 && i < rawSteps.length - 1) await delay(pause)
      }
      await waitForLoadSettle(wc, 4000)
      const snapshot = await safeSnapshot()
      return {
        ok: true,
        completedSteps: results.length,
        results,
        url: wc.getURL(),
        title: wc.getTitle(),
        snapshot,
      }
    }

    if (action === "wait") {
      const ms = Math.min(15_000, Math.max(50, typeof payload.ms === "number" ? payload.ms : 800))
      const selector = typeof payload.selector === "string" ? payload.selector : ""
      const text = typeof payload.text === "string" ? payload.text : ""
      if (!selector && !text) {
        await delay(ms)
        return { ok: true, waitedMs: ms }
      }
      const deadline = Date.now() + Math.min(15_000, typeof payload.timeoutMs === "number" ? payload.timeoutMs : 8000)
      while (Date.now() < deadline && !wc.isDestroyed()) {
        const found = await wc
          .executeJavaScript(
            `(() => {
              const sel = ${JSON.stringify(selector)};
              const txt = ${JSON.stringify(text)};
              if (sel && document.querySelector(sel)) return true;
              if (txt && (document.body?.innerText || '').toLowerCase().includes(txt.toLowerCase())) return true;
              return false;
            })()`,
          )
          .catch(() => false)
        if (found) return { ok: true, found: true, selector, text }
        await delay(200)
      }
      return { ok: false, found: false, error: `Timed out waiting for ${selector || text}` }
    }

    if (action === "eval") {
      const expression = typeof payload.expression === "string" ? payload.expression : ""
      if (!expression.trim()) throw new Error("expression is required")
      const result = await wc.executeJavaScript(`(async () => { return (${expression}); })()`)
      return { ok: true, result }
    }

    if (action === "console") {
      const entries = consoleLogsByWebContents.get(wc.id) ?? []
      const level = typeof payload.level === "string" ? payload.level : undefined
      const filtered = level ? entries.filter((e) => e.level === level) : entries
      const limit = typeof payload.limit === "number" ? Math.max(1, Math.min(150, payload.limit)) : 50
      const slice = filtered.slice(-limit)
      if (payload.clear) consoleLogsByWebContents.set(wc.id, [])
      return { ok: true, count: slice.length, entries: slice }
    }

    if (action === "drag") {
      let pts: Array<{ x: number; y: number }> = []
      if (Array.isArray(payload.path)) {
        for (const p of payload.path as Array<Record<string, unknown>>) {
          if (typeof p?.x === "number" && typeof p?.y === "number") {
            pts.push({ x: Math.round(p.x), y: Math.round(p.y) })
          }
        }
      }
      if (pts.length < 2 && typeof payload.fromX === "number" && typeof payload.fromY === "number" && typeof payload.toX === "number" && typeof payload.toY === "number") {
        pts = [
          { x: Math.round(payload.fromX), y: Math.round(payload.fromY) },
          { x: Math.round(payload.toX), y: Math.round(payload.toY) },
        ]
      }
      if (pts.length < 2) throw new Error("Provide fromX, fromY, toX, toY or path with at least 2 points for browser_drag")
      const button = payload.button === "right" ? "right" : payload.button === "middle" ? "middle" : "left"
      try {
        wc.focus()
      } catch {}
      wc.sendInputEvent({ type: "mouseMove", x: pts[0]!.x, y: pts[0]!.y })
      await delay(30)
      wc.sendInputEvent({ type: "mouseDown", x: pts[0]!.x, y: pts[0]!.y, button, clickCount: 1 })
      await delay(25)
      for (let seg = 1; seg < pts.length; seg++) {
        const a = pts[seg - 1]!
        const b = pts[seg]!
        const dist = Math.hypot(b.x - a.x, b.y - a.y)
        const steps = Math.max(4, Math.min(48, Math.ceil(dist / 10)))
        for (let s = 1; s <= steps; s++) {
          const t = s / steps
          wc.sendInputEvent({
            type: "mouseMove",
            x: Math.round(a.x + (b.x - a.x) * t),
            y: Math.round(a.y + (b.y - a.y) * t),
          })
          await delay(8)
        }
      }
      const last = pts[pts.length - 1]!
      wc.sendInputEvent({ type: "mouseUp", x: last.x, y: last.y, button, clickCount: 1 })
      await delay(140)
      const snapshot = payload.skipSnapshot ? undefined : await safeSnapshot()
      return { ok: true, dragged: true, points: pts.length, url: wc.getURL(), title: wc.getTitle(), snapshot }
    }

    if (action === "network") {
      const entries = networkErrorsByWebContents.get(wc.id) ?? []
      const limit = typeof payload.limit === "number" ? Math.max(1, Math.min(120, payload.limit)) : 40
      const slice = entries.slice(-limit)
      if (payload.clear) networkErrorsByWebContents.set(wc.id, [])
      return { ok: true, count: slice.length, entries: slice }
    }

    if (action === "audit") {
      const consoleEntries = consoleLogsByWebContents.get(wc.id) ?? []
      const consoleErrors = consoleEntries.filter((e) => e.level === "error")
      const consoleWarnings = consoleEntries.filter((e) => e.level === "warn")
      const netErrors = networkErrorsByWebContents.get(wc.id) ?? []
      const domAudit = await wc
        .executeJavaScript(`(() => {
          const brokenImages = [];
          for (const img of Array.from(document.querySelectorAll('img')).slice(0, 120)) {
            if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
              brokenImages.push({ src: String(img.getAttribute('src')).slice(0, 180), alt: String(img.getAttribute('alt') || '').slice(0, 60) });
            }
          }
          const emptyButtons = [];
          for (const btn of Array.from(document.querySelectorAll('button, a[href], [role="button"]')).slice(0, 150)) {
            const r = btn.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const txt = (btn.innerText || btn.getAttribute('aria-label') || btn.getAttribute('title') || '').trim();
            if (!txt && !btn.querySelector('svg, img')) {
              emptyButtons.push({ tag: btn.tagName.toLowerCase(), id: btn.id || undefined, className: String(btn.className || '').slice(0, 60) });
            }
          }
          const horizontalOverflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
          const headings = Array.from(document.querySelectorAll('h1, h2, h3')).slice(0, 20).map((h) => ({
            tag: h.tagName.toLowerCase(),
            text: (h.textContent || '').trim().slice(0, 100),
          }));
          return {
            url: location.href,
            title: document.title,
            readyState: document.readyState,
            viewport: { width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 },
            horizontalOverflowPx,
            brokenImageCount: brokenImages.length,
            brokenImages: brokenImages.slice(0, 15),
            unlabeledControlCount: emptyButtons.length,
            unlabeledControls: emptyButtons.slice(0, 15),
            headings,
            interactiveCount: document.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [role="link"], [role="tab"]').length,
            bodyTextSample: (document.body?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 800),
          };
        })()`)
        .catch(() => ({}))
      return {
        ok: true,
        url: wc.getURL(),
        title: wc.getTitle(),
        consoleErrorCount: consoleErrors.length,
        consoleErrors: consoleErrors.slice(-20),
        consoleWarningCount: consoleWarnings.length,
        networkErrorCount: netErrors.length,
        networkErrors: netErrors.slice(-20),
        domAudit,
      }
    }

    if (action === "devtools") {
      if (wc.isDevToolsOpened()) wc.closeDevTools()
      else wc.openDevTools({ mode: "detach" })
      return { ok: true, open: wc.isDevToolsOpened() }
    }

    throw new Error(`Unsupported inbuilt browser action: ${action}`)
  } finally {
    setAgentActivity(false)
  }
}
