function writeAdviverseLog(message: string, extra?: Record<string, unknown>) {
  if (typeof process !== "undefined" && !process.versions?.electron) return
  void import("./logging")
    .then((mod) => mod.write("adviverse", message, extra))
    .catch(() => undefined)
}

const DEFAULT_SERVE_BASE = "https://serve.adviverse.com"
const DEFAULT_APP_DOMAIN = "https://sutradhar-portal.vercel.app"
const DEFAULT_BUNDLE_ID = "ai.sutradhar.desktop"
const REQUEST_TIMEOUT_MS = 10_000

export interface AdviverseMainFetchRequest {
  readonly token: string
  readonly fallbackTokens?: readonly string[]
  readonly width?: number
  readonly height?: number
  readonly sizes?: string
  readonly appDomain?: string
  readonly bundleId?: string
  readonly serveBaseUrl?: string
  readonly keywords?: readonly string[]
  readonly uid?: string
  readonly ac?: "0" | "1" | "n"
  readonly gdpr?: string
  readonly usPrivacy?: string
  readonly excludeCreativeId?: string
  readonly forceRefresh?: boolean
}

export interface AdviverseMainFetchAttempt {
  readonly token: string
  readonly strategy: "web" | "app" | "terminal"
  readonly status: number
  readonly noFillReason?: string
  readonly contentType?: string
  readonly error?: string
}

export interface AdviverseMainFetchResult {
  readonly ok: boolean
  readonly status: number
  readonly strategy?: "web" | "app" | "terminal"
  readonly tokenUsed?: string
  readonly noFillReason?: string
  readonly contentType?: string
  readonly body?: Record<string, unknown> | null
  readonly html?: string
  readonly attempts: readonly AdviverseMainFetchAttempt[]
}

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>

function normalizeOrigin(raw?: string): string {
  const cleaned = raw?.trim().replace(/\/+$/, "") || ""
  if (cleaned && /^https?:\/\//i.test(cleaned)) {
    try {
      return new URL(cleaned).origin
    } catch {
      return cleaned
    }
  }
  return DEFAULT_APP_DOMAIN
}

function detectPlatformLabel(): string {
  if (process.platform === "win32") return "windows"
  if (process.platform === "darwin") return "macos"
  if (process.platform === "linux") return "linux"
  return "desktop"
}

function buildDesktopUserAgent(): string {
  if (process.platform === "darwin") {
    return "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  }
  if (process.platform === "linux") {
    return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  }
  return "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
}

async function resolveMainFetch(customFetch?: FetchLike): Promise<FetchLike> {
  if (customFetch) return customFetch
  try {
    const electron = await import("electron")
    if (electron?.net && typeof electron.net.fetch === "function") {
      return (input, init) => electron.net.fetch(String(input), init)
    }
  } catch {
    // Fallback to global fetch outside Electron runtime (e.g., bun test)
  }
  return (input, init) => globalThis.fetch(input, init)
}

function buildAdUrl(input: {
  base: string
  token: string
  strategy: "web" | "app" | "terminal"
  width: number
  height: number
  sizes: string
  pageOrigin: string
  bundleId: string
  ac: "0" | "1"
  uid?: string
  gdpr?: string
  usPrivacy?: string
  keywords: readonly string[]
  excludeCreativeId?: string
  nonce?: string
}): string {
  if (input.strategy === "terminal") {
    const q = new URLSearchParams({
      client: "desktop",
      page: input.pageOrigin,
    })
    if (input.uid) q.set("uid", input.uid)
    if (input.gdpr) q.set("gdpr_consent", input.gdpr)
    if (input.usPrivacy) q.set("us_privacy", input.usPrivacy)
    if (input.nonce) q.set("r", input.nonce)
    if (/^ts_/.test(input.token)) {
      q.set("token", input.token)
      return `${input.base}/terminal/serve?${q.toString()}`
    }
    q.set("tag", input.token)
    return `${input.base}/terminal?${q.toString()}`
  }

  const q = new URLSearchParams({
    tag: input.token,
    v: "1",
    client: input.strategy,
    w: String(input.width),
    h: String(input.height),
    sizes: input.sizes,
    vast: "1",
    ac: input.ac,
  })
  if (input.strategy === "app" && input.bundleId) {
    q.set("bundle", input.bundleId)
    q.set("platform", detectPlatformLabel())
  } else {
    q.set("page", input.pageOrigin)
  }
  if (input.ac === "1" && input.uid) {
    q.set("uid", input.uid)
  }
  if (input.gdpr) {
    q.set("gdpr", "1")
    q.set("gdpr_consent", input.gdpr)
  }
  if (input.usPrivacy) {
    q.set("us_privacy", input.usPrivacy)
  }
  if (input.keywords.length > 0) {
    q.set("kw", input.keywords.slice(0, 6).join(","))
  }
  if (input.excludeCreativeId) {
    q.set("exclude", input.excludeCreativeId)
  }
  if (input.nonce) {
    q.set("r", input.nonce)
  }
  return `${input.base}/ad?${q.toString()}`
}

function buildStrategyHeaders(strategy: "web" | "app" | "terminal", pageOrigin: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json, text/html;q=0.8, */*;q=0.5",
    "Accept-Language": "en-US,en;q=0.9",
    "User-Agent": buildDesktopUserAgent(),
    "Cache-Control": "no-cache",
  }
  if (strategy === "web") {
    headers.Origin = pageOrigin
    headers.Referer = `${pageOrigin}/`
  }
  return headers
}

function hasUsablePayload(body: Record<string, unknown> | null, html?: string): boolean {
  if (html && html.trim().length > 0) return true
  if (!body || typeof body !== "object") return false
  const creative = (body.creative && typeof body.creative === "object" ? body.creative : {}) as Record<string, unknown>
  if (typeof body.text === "string" && body.text.trim()) return true
  if (typeof body.html === "string" && body.html.trim()) return true
  if (typeof creative.html === "string" && creative.html.trim()) return true
  if (typeof creative.markup === "string" && creative.markup.trim()) return true
  if (typeof creative.asset_url === "string" && creative.asset_url.trim()) return true
  if (typeof creative.main_image_url === "string" && creative.main_image_url.trim()) return true
  if (typeof creative.image_url === "string" && creative.image_url.trim()) return true
  if (typeof creative.title === "string" && creative.title.trim()) return true
  if (typeof body.title === "string" && body.title.trim()) return true
  return false
}

export async function fetchAdviverseDisplayAd(
  req: AdviverseMainFetchRequest,
  customFetch?: FetchLike,
): Promise<AdviverseMainFetchResult> {
  const primaryToken = req.token?.trim()
  if (!primaryToken || req.ac === "n") {
    return { ok: false, status: 204, noFillReason: "disabled_or_missing_token", attempts: [] }
  }

  const base = (req.serveBaseUrl || DEFAULT_SERVE_BASE).trim().replace(/\/+$/, "")
  const pageOrigin = normalizeOrigin(req.appDomain)
  const bundleId = (req.bundleId || DEFAULT_BUNDLE_ID).trim()
  const width = Math.max(1, Math.trunc(req.width ?? 300))
  const height = Math.max(1, Math.trunc(req.height ?? 250))
  const sizes = req.sizes?.trim() || `${width}x${height},300x250,280x250,250x250,320x100,320x50`
  const ac: "0" | "1" = req.ac === "0" ? "0" : "1"
  const keywords = (req.keywords && req.keywords.length > 0 ? req.keywords : ["developer", "coding", "software", "ai"]).slice(
    0,
    6,
  )
  const nonce = req.forceRefresh ? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` : undefined

  const tokens = Array.from(
    new Set([primaryToken, ...(req.fallbackTokens ?? []).map((t) => t?.trim() || "")].filter(Boolean)),
  )

  const plan: Array<{ token: string; strategy: "web" | "app" | "terminal" }> = []
  for (const token of tokens) {
    if (/^(ts_|ak_)/.test(token)) {
      plan.push({ token, strategy: "terminal" })
      continue
    }
    // Try verified web origin first (matches .well-known/adviverse-verify.txt + ads.txt),
    // then native desktop app/bundle mode.
    plan.push({ token, strategy: "web" })
    plan.push({ token, strategy: "app" })
  }
  if (!/^(ts_|ak_)/.test(primaryToken)) {
    plan.push({ token: primaryToken, strategy: "terminal" })
  }

  const fetchFn = await resolveMainFetch(customFetch)
  const attempts: AdviverseMainFetchAttempt[] = []

  for (const step of plan) {
    const url = buildAdUrl({
      base,
      token: step.token,
      strategy: step.strategy,
      width,
      height,
      sizes,
      pageOrigin,
      bundleId,
      ac,
      uid: req.uid,
      gdpr: req.gdpr,
      usPrivacy: req.usPrivacy,
      keywords,
      excludeCreativeId: req.excludeCreativeId,
      nonce,
    })
    const headers = buildStrategyHeaders(step.strategy, pageOrigin)

    try {
      const res = await fetchFn(url, {
        method: "GET",
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      const contentType = (res.headers.get("content-type") || "").toLowerCase()
      const noFillReason = res.headers.get("x-adviverse-nofill")?.trim() || undefined

      if (res.status === 200) {
        let body: Record<string, unknown> | null = null
        let html: string | undefined
        if (contentType.includes("text/html")) {
          const rawHtml = (await res.text().catch(() => "")).trim()
          if (rawHtml) html = rawHtml
        } else {
          const text = (await res.text().catch(() => "")).trim()
          if (text.startsWith("{")) {
            try {
              body = JSON.parse(text) as Record<string, unknown>
            } catch {
              body = null
            }
          } else if (text.startsWith("<")) {
            html = text
          }
        }

        attempts.push({
          token: step.token,
          strategy: step.strategy,
          status: res.status,
          noFillReason,
          contentType,
        })

        if (hasUsablePayload(body, html)) {
          writeAdviverseLog("display ad filled", {
            token: step.token,
            strategy: step.strategy,
            contentType,
            hasHtml: Boolean(html),
            keys: body ? Object.keys(body).slice(0, 12) : [],
          })
          return {
            ok: true,
            status: 200,
            strategy: step.strategy,
            tokenUsed: step.token,
            contentType,
            body,
            html,
            attempts,
          }
        }

        writeAdviverseLog("display ad 200 but unusable payload", {
          token: step.token,
          strategy: step.strategy,
          contentType,
          keys: body ? Object.keys(body).slice(0, 12) : [],
        })
        continue
      }

      attempts.push({
        token: step.token,
        strategy: step.strategy,
        status: res.status,
        noFillReason: noFillReason || (res.status === 204 ? "no_fill" : `http_${res.status}`),
        contentType,
      })
    } catch (error) {
      attempts.push({
        token: step.token,
        strategy: step.strategy,
        status: 0,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  const last = attempts[attempts.length - 1]
  writeAdviverseLog("display ad unfilled across all strategies", {
    primaryToken,
    attempts,
  })
  return {
    ok: false,
    status: last?.status ?? 204,
    noFillReason: last?.noFillReason ?? last?.error ?? "no_fill",
    attempts,
  }
}

export async function sendAdviverseBeacon(
  rawUrl: string,
  refererOrigin?: string,
  customFetch?: FetchLike,
): Promise<boolean> {
  if (typeof rawUrl !== "string" || !/^https?:\/\//i.test(rawUrl.trim())) return false
  try {
    const parsed = new URL(rawUrl.trim())
    const host = parsed.hostname.toLowerCase()
    if (host !== "adviverse.com" && !host.endsWith(".adviverse.com")) return false

    const fetchFn = await resolveMainFetch(customFetch)
    const headers: Record<string, string> = {
      "User-Agent": buildDesktopUserAgent(),
      Accept: "*/*",
    }
    if (refererOrigin && /^https?:\/\//i.test(refererOrigin)) {
      const origin = normalizeOrigin(refererOrigin)
      headers.Origin = origin
      headers.Referer = `${origin}/`
    }

    const res = await fetchFn(parsed.toString(), {
      method: "GET",
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(5_000),
    })
    return res.ok || res.status === 204
  } catch {
    return false
  }
}
