import { extractSanitizedKeywords, type ChatTurnText } from "./keyword-sanitizer"

export const DEFAULT_ADVIVERSE_SERVE_BASE = "https://serve.adviverse.com"
export const DEFAULT_ADVIVERSE_APP_DOMAIN = "https://sutradhar-portal.vercel.app"
export const DEFAULT_ADVIVERSE_BUNDLE_ID = "ai.sutradhar.desktop"
const CLIENT_VERSION = "0.1.0"
const DISPLAY_SDK_VERSION = "1"
const INSTALL_UID_KEY = "sutradhar.adviverse.install_uid"
const MUTED_CREATIVES_KEY = "sutradhar.adviverse.muted_creatives"
const DEFAULT_CACHE_TTL_MS = 60_000
const NO_FILL_CACHE_TTL_MS = 8_000
const DEFAULT_TIMEOUT_MS = 10_000

export interface AdviverseConsent {
  /** '0' = contextual only (default), '1' = personalized, 'n' = no requests */
  readonly ac?: "0" | "1" | "n"
  readonly gdpr?: string
  readonly usPrivacy?: string
}

export interface DesktopAdCreative {
  readonly text: string
  readonly body?: string
  readonly cta?: string
  readonly brand?: string
  readonly url?: string
  readonly short_url?: string
  readonly impression_url?: string
  readonly label: string
  readonly ttl: number
  readonly trackImpression: () => void
}

export interface DisplayAdCreative {
  readonly id: string
  readonly creativeId?: string
  readonly format: "banner" | "native" | "html"
  readonly width?: number
  readonly height?: number
  readonly assetUrl?: string
  readonly html?: string
  readonly title?: string
  readonly body?: string
  readonly cta?: string
  readonly advertiser: string
  readonly label: string
  readonly url: string
  readonly iconUrl?: string
  readonly reportUrl: string
  readonly why?: string
  readonly trackImpression: () => void
  readonly trackMeasurable?: () => void
  readonly trackViewable: () => void
  readonly mute: () => void
}

export interface SponsoredChatAd {
  readonly id: string
  readonly creativeId?: string
  readonly title: string
  readonly body: string
  readonly cta: string
  readonly sponsor: string
  readonly label: "Sponsored"
  readonly url: string
  readonly imageUrl?: string
  readonly iconUrl?: string
  readonly reportUrl: string
  readonly keywords: string[]
  readonly trackImpression: () => void
  readonly trackViewable: () => void
  readonly mute: () => void
}

export interface DesktopAdRequest {
  readonly token: string
  readonly appDomain?: string
  readonly serveBaseUrl?: string
  readonly timeoutMs?: number
  readonly consent?: AdviverseConsent
  readonly client?: string
  readonly forceRefresh?: boolean
  readonly fetchImpl?: typeof fetch
}

export interface DisplayAdRequest {
  readonly token: string
  readonly fallbackTokens?: readonly string[]
  readonly width?: number
  readonly height?: number
  readonly sizes?: string
  readonly appDomain?: string
  readonly bundleId?: string
  readonly serveBaseUrl?: string
  readonly keywords?: readonly string[]
  readonly excludeCreativeId?: string
  readonly timeoutMs?: number
  readonly consent?: AdviverseConsent
  readonly client?: string
  readonly forceRefresh?: boolean
  readonly fetchImpl?: typeof fetch
}

export interface SponsoredSuggestionRequest {
  readonly token: string
  readonly messages?: ReadonlyArray<ChatTurnText | string>
  readonly keywords?: readonly string[]
  readonly slot?: string
  readonly appDomain?: string
  readonly bundleId?: string
  readonly serveBaseUrl?: string
  readonly timeoutMs?: number
  readonly consent?: AdviverseConsent
  readonly enableKeywords?: boolean
  readonly client?: string
  readonly forceRefresh?: boolean
  readonly fetchImpl?: typeof fetch
}

const desktopCache = new Map<string, { at: number; ad: DesktopAdCreative | null }>()
const displayCache = new Map<string, { at: number; ad: DisplayAdCreative | null }>()
const sponsoredCache = new Map<string, { at: number; ad: SponsoredChatAd | null }>()

export function clearAdviverseCache(): void {
  desktopCache.clear()
  displayCache.clear()
  sponsoredCache.clear()
}

export function getOrCreateInstallUid(): string {
  try {
    const existing = globalThis.localStorage?.getItem(INSTALL_UID_KEY)
    if (existing) return existing
  } catch {
    // Ignore storage access restrictions
  }
  const generated = `ins_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`
  try {
    globalThis.localStorage?.setItem(INSTALL_UID_KEY, generated)
  } catch {
    // Ignore read-only storage
  }
  return generated
}

export function getMutedCreativeIds(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(MUTED_CREATIVES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id): id is string => typeof id === "string" && id.trim().length > 0).slice(0, 32)
  } catch {
    return []
  }
}

export function rememberMutedCreativeId(creativeId?: string): void {
  const id = creativeId?.trim()
  if (!id) return
  try {
    const existing = getMutedCreativeIds()
    if (existing.includes(id)) return
    const next = [id, ...existing].slice(0, 32)
    globalThis.localStorage?.setItem(MUTED_CREATIVES_KEY, JSON.stringify(next))
  } catch {
    // Ignore storage write errors
  }
}

export function normalizeAppPageOrigin(explicitDomain?: string): string {
  const cleanedExplicit = explicitDomain?.trim().replace(/\/+$/, "")
  if (cleanedExplicit && /^https?:\/\//i.test(cleanedExplicit)) {
    try {
      return new URL(cleanedExplicit).origin
    } catch {
      return cleanedExplicit
    }
  }
  try {
    const origin = globalThis.location?.origin
    if (origin && /^https?:\/\//i.test(origin) && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(origin)) {
      return origin.replace(/\/+$/, "")
    }
  } catch {
    // Non-browser environment
  }
  return DEFAULT_ADVIVERSE_APP_DOMAIN
}

export function detectAdviverseClientLabel(): string {
  if (typeof window !== "undefined" && (Boolean((window as any).adviverse?.openExternal) || Boolean((window as any).api))) {
    return "desktop"
  }
  return "web"
}

export function detectAdviversePlatform(): string {
  try {
    const ua = String(globalThis.navigator?.userAgent || "").toLowerCase()
    if (ua.includes("win")) return "windows"
    if (ua.includes("mac")) return "macos"
    if (ua.includes("linux")) return "linux"
  } catch {
    // Ignore
  }
  return "desktop"
}

function resolveAbsUrl(raw: unknown, base: string): string {
  if (typeof raw !== "string") return ""
  const trimmed = raw.trim()
  if (!trimmed) return ""
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (/^data:image\//i.test(trimmed)) return trimmed
  if (trimmed.startsWith("/")) return `${base}${trimmed}`
  return ""
}

function sendBeaconUrl(url: string | undefined, fetchImpl: typeof fetch = fetch, refererOrigin?: string): void {
  if (!url || !/^https?:\/\//i.test(url)) return
  try {
    const bridge = (globalThis as any)?.adviverse
    if (fetchImpl === globalThis.fetch && typeof bridge?.beacon === "function") {
      void Promise.resolve(bridge.beacon(url, refererOrigin)).catch(() => undefined)
      return
    }
  } catch {
    // Fall back below
  }
  try {
    if (
      fetchImpl === globalThis.fetch &&
      typeof navigator !== "undefined" &&
      typeof navigator.sendBeacon === "function"
    ) {
      if (navigator.sendBeacon(url)) return
    }
  } catch {
    // Fall back to fetch below
  }
  try {
    void fetchImpl(url, { credentials: "omit", keepalive: true }).catch(() => undefined)
  } catch {
    // Best-effort beacon
  }
}

export function openAdExternal(
  rawUrl: string | undefined,
  fallbackOpenDirect?: (url: string) => void,
): boolean {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return false
  try {
    const bridge = (globalThis as any)?.adviverse
    if (typeof bridge?.openExternal === "function") {
      void Promise.resolve(bridge.openExternal(rawUrl)).catch(() => {
        fallbackOpenDirect?.(rawUrl)
      })
      return true
    }
    if (typeof fallbackOpenDirect === "function") {
      fallbackOpenDirect(rawUrl)
      return true
    }
    if (typeof globalThis.open === "function") {
      globalThis.open(rawUrl, "_blank", "noopener,noreferrer")
      return true
    }
  } catch {
    // Ignore launcher failures
  }
  return false
}

export function buildDesktopAdRequest(cfg: DesktopAdRequest): { url: string; headers: Record<string, string> } {
  const base = (cfg.serveBaseUrl || DEFAULT_ADVIVERSE_SERVE_BASE).replace(/\/+$/, "")
  const q = new URLSearchParams({
    uid: cfg.consent?.ac === "1" ? getOrCreateInstallUid() : `ctx_${getOrCreateInstallUid().slice(4, 10)}`,
    client: cfg.client || detectAdviverseClientLabel(),
  })
  const page = normalizeAppPageOrigin(cfg.appDomain)
  if (page) q.set("page", page)
  if (cfg.consent?.gdpr) q.set("gdpr_consent", cfg.consent.gdpr)
  if (cfg.consent?.usPrivacy) q.set("us_privacy", cfg.consent.usPrivacy)

  const headers: Record<string, string> = {}
  const token = cfg.token.trim()
  if (/^ts_/.test(token)) {
    q.set("token", token)
    return { url: `${base}/terminal/serve?${q.toString()}`, headers }
  }
  if (/^ak_/.test(token)) {
    headers["x-api-key"] = token
    return { url: `${base}/terminal/serve?${q.toString()}`, headers }
  }
  q.set("tag", token)
  return { url: `${base}/terminal?${q.toString()}`, headers }
}

export async function fetchDesktopAd(cfg: DesktopAdRequest): Promise<DesktopAdCreative | null> {
  const token = cfg.token?.trim()
  if (!token || cfg.consent?.ac === "n") return null

  const now = Date.now()
  const hit = desktopCache.get(token)
  if (hit && now - hit.at < DEFAULT_CACHE_TTL_MS) {
    return hit.ad
  }

  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch
  if (typeof fetchImpl !== "function") return null

  const { url, headers } = buildDesktopAdRequest(cfg)
  const base = (cfg.serveBaseUrl || DEFAULT_ADVIVERSE_SERVE_BASE).replace(/\/+$/, "")
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS)

  let resolved: DesktopAdCreative | null = null
  try {
    const res = await fetchImpl(url, {
      headers,
      signal: ctrl.signal,
      credentials: "omit",
    })
    if (res.status === 200) {
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
      if (body && typeof body.text === "string" && body.text.trim()) {
        const impUrl = resolveAbsUrl(body.impression_url, base)
        let fired = false
        resolved = {
          text: body.text.trim(),
          body: typeof body.body === "string" ? body.body.trim() || undefined : undefined,
          cta: typeof body.cta === "string" ? body.cta.trim() || undefined : undefined,
          brand: typeof body.brand === "string" ? body.brand.trim() || undefined : undefined,
          url: resolveAbsUrl(body.url, base) || resolveAbsUrl(body.short_url, base) || undefined,
          short_url: resolveAbsUrl(body.short_url, base) || undefined,
          impression_url: impUrl || undefined,
          label: typeof body.label === "string" && body.label.trim() ? body.label.trim() : "Ad",
          ttl: Number(body.ttl || 60) || 60,
          trackImpression() {
            if (fired || !impUrl) return
            fired = true
            sendBeaconUrl(impUrl, fetchImpl)
          },
        }
      }
    }
  } catch {
    resolved = null
  } finally {
    clearTimeout(timer)
  }

  desktopCache.set(token, { at: Date.now(), ad: resolved })
  return resolved
}

function resolveDefaultAdviverseAc(explicit?: "0" | "1" | "n"): "0" | "1" | "n" {
  if (explicit) return explicit
  try {
    const nav = globalThis.navigator as { globalPrivacyControl?: boolean } | undefined
    if (nav?.globalPrivacyControl === true) return "0"
  } catch {
    // ignore
  }
  // Match official Adviverse sdk.js default: '1' (personalized) unless GPC/CMP opts out.
  return "1"
}

export function buildDisplayAdRequestUrl(cfg: DisplayAdRequest): string {
  const base = (cfg.serveBaseUrl || DEFAULT_ADVIVERSE_SERVE_BASE).replace(/\/+$/, "")
  const width = Math.max(1, Math.trunc(cfg.width ?? 280))
  const height = Math.max(1, Math.trunc(cfg.height ?? 250))
  const sizes = cfg.sizes || `${width}x${height},300x250,250x250,320x100,320x50`
  const bundle = (cfg.bundleId || DEFAULT_ADVIVERSE_BUNDLE_ID).trim()
  const isDesktop = (cfg.client || detectAdviverseClientLabel()) === "desktop"
  const q = new URLSearchParams({
    tag: cfg.token.trim(),
    v: DISPLAY_SDK_VERSION,
    client: isDesktop && bundle ? "app" : "web",
    w: String(width),
    h: String(height),
    sizes,
    vast: "1",
  })
  if (isDesktop && bundle) {
    q.set("bundle", bundle)
    q.set("platform", detectAdviversePlatform())
  } else {
    const page = normalizeAppPageOrigin(cfg.appDomain)
    if (page) q.set("page", page)
  }
  const ac = resolveDefaultAdviverseAc(cfg.consent?.ac)
  q.set("ac", ac)
  if (ac === "1") {
    q.set("uid", getOrCreateInstallUid())
  }
  if (cfg.consent?.gdpr) {
    q.set("gdpr", "1")
    q.set("gdpr_consent", cfg.consent.gdpr)
  }
  if (cfg.consent?.usPrivacy) {
    q.set("us_privacy", cfg.consent.usPrivacy)
  }
  const keywords = (cfg.keywords ?? ["developer", "coding", "software", "ai"]).slice(0, 6)
  if (keywords.length > 0) {
    q.set("kw", keywords.join(","))
  }
  return `${base}/ad?${q.toString()}`
}

function appendBeaconParams(url: string, params: string): string {
  return url.includes("?") ? `${url}&${params}` : `${url}?${params}`
}

export function mapDisplayApiResponse(
  raw: Record<string, unknown> | null | undefined,
  base: string,
  fetchImpl: typeof fetch = fetch,
  requestedAtMs?: number,
  refererOrigin?: string,
): DisplayAdCreative | null {
  if (!raw || typeof raw !== "object") return null

  // Support /terminal JSON payloads seamlessly when returned via fallback waterfall
  if (typeof raw.text === "string" && raw.text.trim() && !raw.creative) {
    const clickUrl = resolveAbsUrl(raw.url || raw.short_url || raw.click_url, base)
    if (!clickUrl) return null
    const impUrl = resolveAbsUrl(raw.impression_url || raw.imp_url, base)
    let fired = false
    return {
      id: typeof raw.request_id === "string" && raw.request_id.trim() ? raw.request_id.trim() : `term_${Date.now()}`,
      creativeId: typeof raw.id === "string" ? raw.id.trim() : undefined,
      format: "native",
      title: raw.text.trim(),
      body: typeof raw.body === "string" ? raw.body.trim() || undefined : undefined,
      cta: typeof raw.cta === "string" ? raw.cta.trim() || undefined : undefined,
      advertiser:
        (typeof raw.brand === "string" && raw.brand.trim()) ||
        (typeof raw.advertiser === "string" && raw.advertiser.trim()) ||
        "Sponsored",
      label: typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : "Ad",
      url: clickUrl,
      reportUrl: resolveAbsUrl(raw.report_url, base) || `${base}/report`,
      trackImpression() {
        if (fired || !impUrl) return
        fired = true
        sendBeaconUrl(impUrl, fetchImpl, refererOrigin)
      },
      trackViewable: () => undefined,
      mute: () => undefined,
    }
  }

  const requestId =
    (typeof raw.request_id === "string" && raw.request_id.trim()) ||
    (typeof raw.id === "string" && raw.id.trim()) ||
    ""
  const creative = (raw.creative && typeof raw.creative === "object" ? raw.creative : {}) as Record<string, unknown>
  const clickUrl = resolveAbsUrl(raw.click_url || raw.url || creative.click_url || creative.url, base)
  const impUrl = resolveAbsUrl(raw.imp_url || raw.impression_url || creative.imp_url, base)
  const viewableUrl = resolveAbsUrl(raw.viewable_url || creative.viewable_url, base)
  const muteUrl = resolveAbsUrl(raw.mute_url || creative.mute_url, base)

  const assetUrl = resolveAbsUrl(
    creative.asset_url || creative.main_image_url || creative.image_url || raw.asset_url || raw.image_url,
    base,
  )
  const html =
    (typeof creative.html === "string" && creative.html.trim()) ||
    (typeof creative.markup === "string" && creative.markup.trim()) ||
    (typeof creative.snippet === "string" && creative.snippet.trim()) ||
    (typeof raw.html === "string" && raw.html.trim()) ||
    ""
  const title =
    (typeof creative.title === "string" && creative.title.trim()) ||
    (typeof raw.title === "string" && raw.title.trim()) ||
    ""
  const description =
    (typeof creative.description === "string" && creative.description.trim()) ||
    (typeof creative.body === "string" && creative.body.trim()) ||
    (typeof raw.description === "string" && raw.description.trim()) ||
    ""
  const creativeId = typeof creative.id === "string" ? creative.id.trim() : undefined

  if (!html && (!requestId || !clickUrl || !impUrl || (!assetUrl && !title))) return null

  const advertiser =
    (typeof creative.brand_name === "string" && creative.brand_name.trim()) ||
    (typeof creative.advertiser === "string" && creative.advertiser.trim()) ||
    (typeof raw.advertiser === "string" && raw.advertiser.trim()) ||
    "Sponsored"
  const format: "banner" | "native" | "html" = html
    ? "html"
    : raw.format === "banner" || (Boolean(assetUrl) && !title)
      ? "banner"
      : "native"

  let impFired = false
  let measurableFired = false
  let viewableFired = false
  let muted = false

  return {
    id: requestId || `ad_${Date.now()}`,
    creativeId,
    format,
    width: typeof creative.width === "number" ? creative.width : undefined,
    height: typeof creative.height === "number" ? creative.height : undefined,
    assetUrl: assetUrl || undefined,
    html: html || undefined,
    title: title || undefined,
    body: description || undefined,
    cta: (typeof creative.cta === "string" && creative.cta.trim()) || undefined,
    advertiser,
    label: "Ad",
    url: clickUrl,
    iconUrl: resolveAbsUrl(creative.icon_url, base) || undefined,
    reportUrl: resolveAbsUrl(raw.report_url, base) || `${base}/report?rid=${encodeURIComponent(requestId || "ad")}`,
    why: typeof creative.why === "string" ? creative.why.trim() : undefined,
    trackImpression() {
      if (impFired || !impUrl) return
      impFired = true
      sendBeaconUrl(appendBeaconParams(impUrl, `vt=${Date.now()}`), fetchImpl, refererOrigin)
    },
    trackMeasurable() {
      if (measurableFired || !viewableUrl) return
      measurableFired = true
      const latency = requestedAtMs ? Math.max(0, Date.now() - requestedAtMs) : 0
      sendBeaconUrl(
        appendBeaconParams(viewableUrl, `stage=measurable&pct=100&dur=0&vt=${Date.now()}&r=${latency}`),
        fetchImpl,
        refererOrigin,
      )
    },
    trackViewable() {
      if (viewableFired || !viewableUrl) return
      viewableFired = true
      sendBeaconUrl(
        appendBeaconParams(viewableUrl, `stage=viewable&pct=100&dur=1000&vt=${Date.now()}`),
        fetchImpl,
        refererOrigin,
      )
    },
    mute() {
      if (muted) return
      muted = true
      rememberMutedCreativeId(creativeId)
      sendBeaconUrl(muteUrl, fetchImpl, refererOrigin)
    },
  }
}

export async function fetchDisplayAd(cfg: DisplayAdRequest): Promise<DisplayAdCreative | null> {
  const token = cfg.token?.trim()
  if (!token || cfg.consent?.ac === "n") return null

  const width = Math.max(1, Math.trunc(cfg.width ?? 280))
  const height = Math.max(1, Math.trunc(cfg.height ?? 250))
  const cacheKey = `${token}:${width}x${height}`
  const now = Date.now()
  if (!cfg.forceRefresh) {
    const hit = displayCache.get(cacheKey)
    if (hit && now - hit.at < (hit.ad ? DEFAULT_CACHE_TTL_MS : NO_FILL_CACHE_TTL_MS)) {
      return hit.ad
    }
  }

  const base = (cfg.serveBaseUrl || DEFAULT_ADVIVERSE_SERVE_BASE).replace(/\/+$/, "")
  const pageOrigin = normalizeAppPageOrigin(cfg.appDomain)
  const requestedAtMs = Date.now()

  // Prefer Electron main-process net.fetch IPC bridge (zero CORS/oc://renderer Origin issues,
  // automatic web -> app -> fallbackTokens -> terminal waterfall with full logging).
  const bridge = (globalThis as any)?.adviverse
  if (!cfg.fetchImpl && typeof bridge?.fetchDisplayAd === "function") {
    try {
      const ac = resolveDefaultAdviverseAc(cfg.consent?.ac)
      const mainRes = await bridge.fetchDisplayAd({
        token,
        fallbackTokens: cfg.fallbackTokens,
        width,
        height,
        sizes: cfg.sizes,
        appDomain: cfg.appDomain,
        bundleId: cfg.bundleId,
        serveBaseUrl: base,
        keywords: cfg.keywords,
        uid: ac === "1" ? getOrCreateInstallUid() : undefined,
        ac,
        gdpr: cfg.consent?.gdpr,
        usPrivacy: cfg.consent?.usPrivacy,
        excludeCreativeId: cfg.excludeCreativeId,
        forceRefresh: cfg.forceRefresh,
      })
      let resolved: DisplayAdCreative | null = null
      if (mainRes?.ok) {
        if (mainRes.body) {
          resolved = mapDisplayApiResponse(mainRes.body, base, globalThis.fetch, requestedAtMs, pageOrigin)
        } else if (typeof mainRes.html === "string" && mainRes.html.trim()) {
          resolved = {
            id: `html_${Date.now()}`,
            format: "html",
            width,
            height,
            html: mainRes.html.trim(),
            advertiser: "Sponsored",
            label: "Ad",
            url: "",
            reportUrl: `${base}/report`,
            trackImpression: () => undefined,
            trackViewable: () => undefined,
            mute: () => undefined,
          }
        }
      } else {
        console.debug(
          `[adviverse] main display tag=${token} status=${mainRes?.status ?? 204} reason=${mainRes?.noFillReason ?? "no_fill"}`,
        )
      }
      displayCache.set(cacheKey, { at: Date.now(), ad: resolved })
      return resolved
    } catch (error) {
      console.warn(`[adviverse] main bridge fetch failed for tag=${token}:`, error)
    }
  }

  // Support legacy terminal tokens seamlessly if configured in Admin
  if (/^(ts_|ak_)/.test(token)) {
    const legacy = await fetchDesktopAd({
      token,
      appDomain: cfg.appDomain,
      serveBaseUrl: cfg.serveBaseUrl,
      timeoutMs: cfg.timeoutMs,
      consent: cfg.consent,
      client: cfg.client,
      fetchImpl: cfg.fetchImpl,
    })
    if (!legacy || !legacy.url) return null
    return {
      id: `terminal_${token}`,
      format: "native",
      title: legacy.text,
      body: legacy.body,
      cta: legacy.cta,
      advertiser: legacy.brand || "Sponsored",
      label: legacy.label || "Ad",
      url: legacy.url,
      reportUrl: `${base}/report`,
      trackImpression: legacy.trackImpression,
      trackViewable: () => undefined,
      mute: () => undefined,
    }
  }

  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch
  if (typeof fetchImpl !== "function") return null

  const requestUrl = buildDisplayAdRequestUrl(cfg)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS)

  let resolved: DisplayAdCreative | null = null
  try {
    const res = await fetchImpl(requestUrl, {
      credentials: "omit",
      signal: ctrl.signal,
    })
    if (res.status === 200) {
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
      resolved = mapDisplayApiResponse(body, base, fetchImpl, requestedAtMs, pageOrigin)
    } else if (res.status === 204) {
      const reason = res.headers?.get?.("x-adviverse-nofill") || "no_fill"
      if (!cfg.fetchImpl && !requestUrl.includes("client=web")) {
        // Tags created as web sdk.js display placements may prefer client=web; retry once.
        const webUrl = buildDisplayAdRequestUrl({ ...cfg, client: "web" })
        const webRes = await fetchImpl(webUrl, {
          credentials: "omit",
          signal: ctrl.signal,
        })
        if (webRes.status === 200) {
          const body = (await webRes.json().catch(() => null)) as Record<string, unknown> | null
          resolved = mapDisplayApiResponse(body, base, fetchImpl, requestedAtMs, pageOrigin)
        } else if (webRes.status === 204) {
          const webReason = webRes.headers?.get?.("x-adviverse-nofill") || "no_fill"
          console.debug(`[adviverse] display tag=${token} 204 (app=${reason}, web=${webReason})`)
        } else {
          console.warn(`[adviverse] display tag=${token} unexpected web retry status=${webRes.status}`)
        }
      } else {
        console.debug(`[adviverse] display tag=${token} 204 (${reason})`)
      }
    } else {
      console.warn(`[adviverse] display tag=${token} unexpected status=${res.status}`)
    }
  } catch (error) {
    console.warn(`[adviverse] display tag=${token} fetch error:`, error)
    resolved = null
  } finally {
    clearTimeout(timer)
  }

  displayCache.set(cacheKey, { at: Date.now(), ad: resolved })
  return resolved
}

export function buildSponsoredAdRequestUrl(cfg: SponsoredSuggestionRequest, keywords: readonly string[]): string {
  const base = (cfg.serveBaseUrl || DEFAULT_ADVIVERSE_SERVE_BASE).replace(/\/+$/, "")
  const q = new URLSearchParams({
    tag: cfg.token.trim(),
    v: CLIENT_VERSION,
    client: cfg.client || detectAdviverseClientLabel(),
  })
  if (keywords.length > 0) q.set("kw", keywords.join(","))
  const page = normalizeAppPageOrigin(cfg.appDomain)
  if (page) q.set("page", page)
  if (cfg.bundleId) q.set("bundle", cfg.bundleId.trim())
  if (cfg.slot) q.set("sub1", cfg.slot)
  const ac = resolveDefaultAdviverseAc(cfg.consent?.ac)
  q.set("ac", ac)
  if (cfg.consent?.gdpr) {
    q.set("gdpr", "1")
    q.set("gdpr_consent", cfg.consent.gdpr)
  }
  if (cfg.consent?.usPrivacy) {
    q.set("us_privacy", cfg.consent.usPrivacy)
  }
  if (ac === "1") {
    q.set("uid", getOrCreateInstallUid())
  }
  return `${base}/ad?${q.toString()}`
}

export function mapSponsoredApiResponse(
  raw: Record<string, unknown> | null | undefined,
  base: string,
  keywords: string[],
  fetchImpl: typeof fetch = fetch,
): SponsoredChatAd | null {
  if (!raw || typeof raw !== "object") return null
  const requestId = typeof raw.request_id === "string" ? raw.request_id.trim() : ""
  const clickUrl = resolveAbsUrl(raw.click_url, base)
  const impUrl = resolveAbsUrl(raw.imp_url, base)
  const viewableUrl = resolveAbsUrl(raw.viewable_url, base)
  const muteUrl = resolveAbsUrl(raw.mute_url, base)
  const creative = (raw.creative && typeof raw.creative === "object" ? raw.creative : {}) as Record<string, unknown>
  const brand =
    (typeof creative.brand_name === "string" && creative.brand_name.trim()) ||
    (typeof creative.advertiser === "string" && creative.advertiser.trim()) ||
    "Sponsor"
  const rawTitle = typeof creative.title === "string" ? creative.title.trim() : ""
  const imageUrl = resolveAbsUrl(creative.main_image_url || creative.asset_url, base) || undefined
  const title = rawTitle || (imageUrl ? `${brand} · Sponsored` : "")
  const creativeId = typeof creative.id === "string" ? creative.id.trim() : undefined

  if (!requestId || !clickUrl || !impUrl || !title) return null

  let impFired = false
  let viewableFired = false
  let muted = false

  return {
    id: requestId,
    creativeId,
    title,
    body: typeof creative.description === "string" ? creative.description.trim() : "",
    cta: (typeof creative.cta === "string" && creative.cta.trim()) || "Learn more",
    sponsor: brand,
    label: "Sponsored",
    url: clickUrl,
    imageUrl,
    iconUrl: resolveAbsUrl(creative.icon_url, base) || undefined,
    reportUrl: resolveAbsUrl(raw.report_url, base) || `${base}/report?rid=${encodeURIComponent(requestId)}`,
    keywords,
    trackImpression() {
      if (impFired) return
      impFired = true
      sendBeaconUrl(impUrl, fetchImpl)
    },
    trackViewable() {
      if (viewableFired || !viewableUrl) return
      viewableFired = true
      sendBeaconUrl(viewableUrl, fetchImpl)
    },
    mute() {
      if (muted) return
      muted = true
      rememberMutedCreativeId(creativeId)
      sendBeaconUrl(muteUrl, fetchImpl)
    },
  }
}

export async function fetchSponsoredSuggestion(cfg: SponsoredSuggestionRequest): Promise<SponsoredChatAd | null> {
  const token = cfg.token?.trim()
  if (!token || cfg.consent?.ac === "n") return null

  const recentTurns = (cfg.messages ?? []).slice(-6)
  const keywords =
    cfg.enableKeywords === false
      ? []
      : cfg.keywords
        ? [...cfg.keywords].slice(0, 6)
        : extractSanitizedKeywords(recentTurns)

  const cacheKey = `${token}:${cfg.slot || "default"}:${keywords.join(",")}`
  const now = Date.now()
  const hit = sponsoredCache.get(cacheKey)
  if (hit && now - hit.at < (hit.ad ? DEFAULT_CACHE_TTL_MS : NO_FILL_CACHE_TTL_MS)) {
    return hit.ad
  }

  const fetchImpl = cfg.fetchImpl ?? globalThis.fetch
  if (typeof fetchImpl !== "function") return null

  const base = (cfg.serveBaseUrl || DEFAULT_ADVIVERSE_SERVE_BASE).replace(/\/+$/, "")
  const requestUrl = buildSponsoredAdRequestUrl(cfg, keywords)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS)

  let resolved: SponsoredChatAd | null = null
  try {
    const res = await fetchImpl(requestUrl, {
      credentials: "omit",
      signal: ctrl.signal,
    })
    if (res.status === 200) {
      const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
      resolved = mapSponsoredApiResponse(body, base, keywords, fetchImpl)
    } else if (res.status === 204) {
      const reason = res.headers?.get?.("x-adviverse-nofill") || "no_fill"
      if (!cfg.fetchImpl && !requestUrl.includes("client=web")) {
        // @adviverse/ai sends client=web; retry once with client=web if desktop client returned 204.
        const webUrl = buildSponsoredAdRequestUrl({ ...cfg, client: "web" }, keywords)
        const webRes = await fetchImpl(webUrl, {
          credentials: "omit",
          signal: ctrl.signal,
        })
        if (webRes.status === 200) {
          const body = (await webRes.json().catch(() => null)) as Record<string, unknown> | null
          resolved = mapSponsoredApiResponse(body, base, keywords, fetchImpl)
        } else if (webRes.status === 204) {
          const webReason = webRes.headers?.get?.("x-adviverse-nofill") || "no_fill"
          console.debug(`[adviverse] ai tag=${token} slot=${cfg.slot || "default"} 204 (desktop=${reason}, web=${webReason})`)
        }
      } else {
        console.debug(`[adviverse] ai tag=${token} slot=${cfg.slot || "default"} 204 (${reason})`)
      }
    }
  } catch {
    resolved = null
  } finally {
    clearTimeout(timer)
  }

  sponsoredCache.set(cacheKey, { at: Date.now(), ad: resolved })
  return resolved
}

/**
 * MRC-style desktop/web viewability observer: triggers `onViewed` exactly once after
 * the element stays >=50% intersecting AND the window is visible AND focused for `dwellMs` (default 1000ms).
 */
export function observeAdViewability(
  el: Element,
  onViewed: () => void,
  opts: { dwellMs?: number } = {},
): () => void {
  if (typeof IntersectionObserver !== "function" || typeof document === "undefined") {
    return () => undefined
  }
  const dwell = opts.dwellMs ?? 1_000
  let timer: ReturnType<typeof setTimeout> | null = null
  let done = false

  const isWindowVisibleAndFocused = () =>
    document.visibilityState === "visible" && (typeof document.hasFocus !== "function" || document.hasFocus())

  const clearDwell = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }

  const arm = () => {
    if (done || timer) return
    timer = setTimeout(() => {
      timer = null
      if (!done && isWindowVisibleAndFocused()) {
        done = true
        onViewed()
        observer.disconnect()
        window.removeEventListener("blur", clearDwell)
        document.removeEventListener("visibilitychange", onVisibility)
      }
    }, dwell)
  }

  const onVisibility = () => {
    if (!isWindowVisibleAndFocused()) clearDwell()
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5 && isWindowVisibleAndFocused()) {
          arm()
        } else {
          clearDwell()
        }
      }
    },
    { threshold: [0, 0.5, 1] },
  )

  observer.observe(el)
  window.addEventListener("blur", clearDwell)
  document.addEventListener("visibilitychange", onVisibility)

  return () => {
    done = true
    clearDwell()
    observer.disconnect()
    window.removeEventListener("blur", clearDwell)
    document.removeEventListener("visibilitychange", onVisibility)
  }
}
