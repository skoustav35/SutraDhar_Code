import { createEffect, createMemo, createSignal, onCleanup, Show, type Accessor } from "solid-js"
import { useSutradharEntitlement } from "@/context/entitlement"
import { usePlatform } from "@/context/platform"
import {
  fetchDisplayAd,
  normalizeAppPageOrigin,
  observeAdViewability,
  openAdExternal,
  type DisplayAdCreative,
} from "@/services/adviverse/client"
import type { ChatTurnText } from "@/services/adviverse/keyword-sanitizer"
import {
  advanceActiveRotationClock,
  DEFAULT_AD_ROTATION_INTERVAL_MS,
  ensureGlobalPromptTypingListener,
  isAdActivityActiveNow,
  notifyAdUserTyping,
  setAdAgentWorking,
  setAdSessionWorking,
  subscribeAdActivityStart,
} from "./ad-activity"
import "./ad-slots.css"

export { notifyAdUserTyping, setAdAgentWorking, setAdSessionWorking }

/**
 * Strictly enforce ONE ad slot visible in the window at a time.
 * - IDE explorer sidebar has priority=3 when active.
 * - Left workspace sidebar has priority=2 when open.
 * - ClosedSidebarAdDock has priority=1 and automatically takes over whenever
 *   no higher-priority sidebar slot is visible.
 * - A fresh ad is requested every 60 seconds ONLY while the user is actively typing
 *   a prompt OR any agent is actively working — NEVER while the screen is idle.
 */
const FLOATING_AD_POS_KEY = "sutradhar.floating_ad_pos.v1"
const INITIAL_RETRY_BACKOFF_MS = [8_000, 20_000, 45_000] as const

type FloatingPos = { x: number; y: number }

function readSavedFloatingPos(): FloatingPos | null {
  try {
    const raw = globalThis.localStorage?.getItem(FLOATING_AD_POS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<FloatingPos>
    if (
      typeof parsed.x === "number" &&
      Number.isFinite(parsed.x) &&
      typeof parsed.y === "number" &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y }
    }
    return null
  } catch {
    return null
  }
}

function saveFloatingPos(pos: FloatingPos | null) {
  try {
    if (!pos) globalThis.localStorage?.removeItem(FLOATING_AD_POS_KEY)
    else globalThis.localStorage?.setItem(FLOATING_AD_POS_KEY, JSON.stringify(pos))
  } catch {
    // ignore storage errors
  }
}

function clampFloatingPos(x: number, y: number, width: number, height: number): FloatingPos {
  const margin = 8
  const maxX = Math.max(margin, window.innerWidth - width - margin)
  const maxY = Math.max(margin, window.innerHeight - height - margin)
  return {
    x: Math.round(Math.min(Math.max(margin, x), maxX)),
    y: Math.round(Math.min(Math.max(margin, y), maxY)),
  }
}

let nextAdSlotSeq = 1
const [registeredAdSlots, setRegisteredAdSlots] = createSignal<Record<number, number>>({})
const activeAdSlotOwnerId = createMemo<number | null>(() => {
  const entries = Object.entries(registeredAdSlots())
  if (entries.length === 0) return null
  let bestId: number | null = null
  let bestPriority = -Infinity
  for (const [rawId, priority] of entries) {
    const id = Number(rawId)
    if (priority > bestPriority || (priority === bestPriority && (bestId === null || id > bestId))) {
      bestPriority = priority
      bestId = id
    }
  }
  return bestId
})

const [sharedAdCreative, setSharedAdCreative] = createSignal<DisplayAdCreative | null>(null)
const [useSdkFrameFallback, setUseSdkFrameFallback] = createSignal(false)
const [sdkFrameFilled, setSdkFrameFilled] = createSignal(false)
const [rotationSeq, setRotationSeq] = createSignal(0)

function AdviverseSdkWebviewFrame(props: {
  src: string
  compact?: boolean
  onOpenExternal: (url: string) => void
  onStatus: (filled: boolean) => void
}) {
  let hostEl: HTMLDivElement | undefined

  createEffect(() => {
    const url = props.src
    const host = hostEl
    if (!host || !url) return

    host.innerHTML = ""
    const isDesktop =
      typeof window !== "undefined" && (Boolean((window as any).adviverse?.openExternal) || Boolean((window as any).api))

    if (isDesktop) {
      const wv = document.createElement("webview") as HTMLElement & {
        src: string
        partition: string
        allowpopups: boolean
      }
      wv.setAttribute("partition", "persist:adviverse-ads")
      wv.setAttribute("allowpopups", "true")
      wv.className = "sutradhar-ad-sdk-frame"
      wv.style.width = "100%"
      wv.style.height = props.compact ? "145px" : "200px"
      wv.style.border = "0"
      wv.style.background = "transparent"
      wv.src = url

      const handleExternal = (targetUrl?: string) => {
        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return
        if (targetUrl.startsWith(url.split("?")[0])) return
        props.onOpenExternal(targetUrl)
      }

      const onWillNavigate = (e: Event & { url?: string }) => {
        if (e.url && !e.url.startsWith(url.split("?")[0])) {
          e.preventDefault()
          handleExternal(e.url)
        }
      }
      const onNewWindow = (e: Event & { url?: string }) => {
        e.preventDefault()
        handleExternal(e.url)
      }
      const onDidFinishLoad = () => {
        props.onStatus(true)
      }

      wv.addEventListener("will-navigate", onWillNavigate as EventListener)
      wv.addEventListener("new-window", onNewWindow as EventListener)
      wv.addEventListener("did-finish-load", onDidFinishLoad)
      host.appendChild(wv)

      onCleanup(() => {
        wv.removeEventListener("will-navigate", onWillNavigate as EventListener)
        wv.removeEventListener("new-window", onNewWindow as EventListener)
        wv.removeEventListener("did-finish-load", onDidFinishLoad)
        host.innerHTML = ""
      })
      return
    }

    const iframe = document.createElement("iframe")
    iframe.src = url
    iframe.className = "sutradhar-ad-sdk-frame"
    iframe.sandbox.add("allow-scripts", "allow-same-origin", "allow-popups", "allow-popups-to-escape-sandbox")
    iframe.style.width = "100%"
    iframe.style.height = props.compact ? "145px" : "200px"
    iframe.style.border = "0"
    iframe.style.background = "transparent"
    iframe.onload = () => props.onStatus(true)
    host.appendChild(iframe)

    onCleanup(() => {
      host.innerHTML = ""
    })
  })

  return <div ref={hostEl} class="sutradhar-ad-sdk-frame-host" />
}

function AdPlacementCard(props: {
  opened?: Accessor<boolean>
  compact?: boolean
  priority: number
  variant: "sidebar" | "floating"
}) {
  const entitlement = useSutradharEntitlement()
  const platform = usePlatform()
  const slotId = nextAdSlotSeq++
  const [rootEl, setRootEl] = createSignal<HTMLDivElement | undefined>(undefined)
  const [floatingPos, setFloatingPos] = createSignal<FloatingPos | null>(
    props.variant === "floating" ? readSavedFloatingPos() : null,
  )
  const [dragging, setDragging] = createSignal(false)
  let suppressClickUntil = 0

  ensureGlobalPromptTypingListener()

  // Keep persisted floating position inside viewport bounds when window resizes
  createEffect(() => {
    if (props.variant !== "floating" || typeof window === "undefined") return
    const onResize = () => {
      const current = floatingPos()
      const el = rootEl()
      if (!current || !el) return
      const rect = el.getBoundingClientRect()
      const clamped = clampFloatingPos(current.x, current.y, rect.width || 248, rect.height || 200)
      if (clamped.x !== current.x || clamped.y !== current.y) {
        setFloatingPos(clamped)
        saveFloatingPos(clamped)
      }
    }
    window.addEventListener("resize", onResize, { passive: true })
    onCleanup(() => window.removeEventListener("resize", onResize))
  })

  const startFloatingDrag = (e: PointerEvent) => {
    if (props.variant !== "floating" || e.button !== 0) return
    const target = e.target as HTMLElement | null
    if (target?.closest?.(".sutradhar-ad-pro-link")) return
    const el = rootEl()
    if (!el) return

    const rect = el.getBoundingClientRect()
    const startClientX = e.clientX
    const startClientY = e.clientY
    const originX = rect.left
    const originY = rect.top
    const width = rect.width || 248
    const height = rect.height || 200
    let moved = false
    let latestPos: FloatingPos | null = null

    const onPointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startClientX
      const dy = moveEvent.clientY - startClientY
      if (!moved && Math.hypot(dx, dy) < 4) return
      if (!moved) {
        moved = true
        setDragging(true)
      }
      moveEvent.preventDefault()
      latestPos = clampFloatingPos(originX + dx, originY + dy, width, height)
      setFloatingPos(latestPos)
    }

    const onPointerUp = () => {
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerUp)
      if (moved) {
        setDragging(false)
        suppressClickUntil = Date.now() + 260
        if (latestPos) saveFloatingPos(latestPos)
      }
    }

    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerUp)
  }

  const resetFloatingPos = (e: MouseEvent) => {
    if (props.variant !== "floating") return
    e.stopPropagation()
    setFloatingPos(null)
    saveFloatingPos(null)
  }

  const isVisible = () => (props.opened ? props.opened() : true)

  // Deterministic reactive registration so strictly ONE visible slot owns rendering at a time.
  createEffect(() => {
    const wantsSlot = entitlement.shouldShowAds() && isVisible()
    setRegisteredAdSlots((prev) => {
      const exists = Object.prototype.hasOwnProperty.call(prev, slotId)
      if (wantsSlot) {
        if (exists && prev[slotId] === props.priority) return prev
        return { ...prev, [slotId]: props.priority }
      }
      if (!exists) return prev
      const next = { ...prev }
      delete next[slotId]
      return next
    })
  })

  onCleanup(() => {
    setRegisteredAdSlots((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, slotId)) return prev
      const next = { ...prev }
      delete next[slotId]
      return next
    })
  })

  const isOwner = () => activeAdSlotOwnerId() === slotId

  createEffect(() => {
    const active = entitlement.shouldShowAds() && isVisible() && isOwner()
    const cfg = entitlement.adConfig()
    const tag = cfg.placements.sidebarTag || cfg.placements.thinkingTag || cfg.placements.postAnswerTag
    if (!active || !tag) {
      return
    }

    const fallbackTokens = [cfg.placements.thinkingTag, cfg.placements.postAnswerTag].filter(
      (candidate): candidate is string => Boolean(candidate && candidate.trim() && candidate.trim() !== tag.trim()),
    )
    const refreshIntervalMs = Math.max(
      DEFAULT_AD_ROTATION_INTERVAL_MS,
      cfg.behavior.refreshIntervalMs || DEFAULT_AD_ROTATION_INTERVAL_MS,
    )

    let cancelled = false
    let activeElapsedMs = 0
    let fetching = false
    let initialRetries = 0
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    const clearRetryTimer = () => {
      if (retryTimer) {
        clearTimeout(retryTimer)
        retryTimer = undefined
      }
    }

    const load = (forceRefresh: boolean) => {
      if (fetching || cancelled) return
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return
      fetching = true
      clearRetryTimer()

      const prevCreativeId = forceRefresh ? sharedAdCreative()?.creativeId : undefined
      void fetchDisplayAd({
        token: tag,
        fallbackTokens,
        width: 300,
        height: 250,
        sizes: "300x250,280x250,250x250,320x100,320x50",
        appDomain: cfg.appDomain,
        bundleId: cfg.bundleId,
        serveBaseUrl: cfg.serveBaseUrl,
        excludeCreativeId: prevCreativeId,
        forceRefresh,
      })
        .then((next) => {
          if (cancelled) return
          if (next) {
            setSharedAdCreative(next)
            setUseSdkFrameFallback(false)
            initialRetries = 0
            return
          }
          // Direct API returned 204/unfilled: activate verified-origin sdk.js fallback frame
          // on appDomain AND schedule gentle initial-fill retry if we still have no API creative.
          if (cfg.appDomain) {
            setUseSdkFrameFallback(true)
            if (forceRefresh) {
              setRotationSeq((n) => n + 1)
            }
          }
          if (!sharedAdCreative() && initialRetries < INITIAL_RETRY_BACKOFF_MS.length) {
            const delay = INITIAL_RETRY_BACKOFF_MS[initialRetries++]
            retryTimer = setTimeout(() => {
              if (!cancelled && !sharedAdCreative()) load(true)
            }, delay)
          }
        })
        .finally(() => {
          fetching = false
        })
    }

    // Ensure an ad is immediately requested on mount if none is loaded yet.
    if (!sharedAdCreative()) {
      load(false)
    }

    // If the slot is still unfilled when the user starts typing or an agent starts working, retry immediately.
    const unsubActivity = subscribeAdActivityStart(() => {
      if (!cancelled && !sharedAdCreative()) {
        load(true)
      }
    })

    // Request a fresh ad every 1 minute ONLY while the user is typing a prompt OR any agent is working.
    // While idle, the accumulator stays paused and ZERO ad requests fire.
    const tick = setInterval(() => {
      const visibleNow = typeof document === "undefined" || document.visibilityState !== "hidden"
      const step = advanceActiveRotationClock({
        intervalMs: refreshIntervalMs,
        stepMs: 1_000,
        isVisible: visibleNow,
        isActive: isAdActivityActiveNow(),
        elapsedMs: activeElapsedMs,
      })
      activeElapsedMs = step.nextElapsedMs
      if (step.shouldRotate) {
        load(true)
      }
    }, 1_000)

    onCleanup(() => {
      cancelled = true
      clearRetryTimer()
      clearInterval(tick)
      unsubActivity()
    })
  })

  // Listen for sdk-frame status postMessages from verified-origin /ad-slot fallback
  createEffect(() => {
    if (typeof window === "undefined") return
    const onMessage = (event: MessageEvent) => {
      if (event?.data && typeof event.data === "object" && event.data.type === "adviverse:status") {
        setSdkFrameFilled(Boolean(event.data.filled))
      }
    }
    window.addEventListener("message", onMessage)
    onCleanup(() => window.removeEventListener("message", onMessage))
  })

  // Reactive DOM ref ensures /imp, /viewable (measurable), and MRC /viewable (viewable)
  // ALWAYS fire as soon as the ad element mounts and on every active 1-minute rotation.
  createEffect(() => {
    const current = sharedAdCreative()
    const el = rootEl()
    const active = entitlement.shouldShowAds() && isVisible() && isOwner()
    if (!current || !active || !el) return
    current.trackImpression()
    current.trackMeasurable?.()
    const stop = observeAdViewability(el, () => current.trackViewable())
    onCleanup(stop)
  })

  const openClick = () => {
    if (Date.now() < suppressClickUntil) return
    const current = sharedAdCreative()
    if (!current?.url) return
    openAdExternal(current.url, platform.openExternalDirect ?? platform.openExternal)
  }

  const openExternal = (url: string) => {
    openAdExternal(url, platform.openExternalDirect ?? platform.openExternal)
  }

  const openUpgrade = (e: MouseEvent) => {
    e.stopPropagation()
    if (Date.now() < suppressClickUntil) return
    openAdExternal(entitlement.state().upgradeUrl, platform.openExternalDirect ?? platform.openExternal)
  }

  const floatingStyle = () => {
    if (props.variant !== "floating") return undefined
    const pos = floatingPos()
    if (!pos) return undefined
    return {
      left: `${pos.x}px`,
      top: `${pos.y}px`,
      bottom: "auto",
      right: "auto",
    }
  }

  const sdkFrameUrl = createMemo(() => {
    const cfg = entitlement.adConfig()
    const tag = cfg.placements.sidebarTag || cfg.placements.thinkingTag || cfg.placements.postAnswerTag
    if (!tag || !cfg.appDomain) return ""
    const origin = normalizeAppPageOrigin(cfg.appDomain)
    const q = new URLSearchParams({
      tag,
      w: props.compact ? "240" : "280",
      h: props.compact ? "145" : "200",
      serveBase: cfg.serveBaseUrl,
      rot: String(rotationSeq()),
    })
    return `${origin}/ad-slot?${q.toString()}`
  })

  const hasRenderableAd = () => Boolean(sharedAdCreative()) || (useSdkFrameFallback() && Boolean(sdkFrameUrl()))

  return (
    <Show when={entitlement.shouldShowAds() && isVisible() && isOwner() && hasRenderableAd()}>
      <div
        ref={setRootEl}
        class={props.variant === "floating" ? "sutradhar-ad-sidebar sutradhar-ad-floating-dock" : "sutradhar-ad-sidebar"}
        style={floatingStyle()}
        data-compact={props.compact ? "true" : undefined}
        data-dragging={dragging() ? "true" : undefined}
        data-format={sharedAdCreative()?.format ?? "sdk-frame"}
        data-sdk-filled={sdkFrameFilled() ? "true" : undefined}
        data-component={props.variant === "floating" ? "adviverse-floating-ad" : "adviverse-sidebar-ad"}
        onPointerDown={props.variant === "floating" ? startFloatingDrag : undefined}
      >
        <div
          class="sutradhar-ad-sidebar__top"
          title={props.variant === "floating" ? "Drag to move · Double-click to reset" : undefined}
          onDblClick={props.variant === "floating" ? resetFloatingPos : undefined}
        >
          <Show when={props.variant === "floating"}>
            <span class="sutradhar-ad-drag-grip" aria-hidden="true">
              <svg width="10" height="12" viewBox="0 0 10 12" fill="currentColor">
                <circle cx="2.5" cy="2.5" r="1.1" />
                <circle cx="7.5" cy="2.5" r="1.1" />
                <circle cx="2.5" cy="6" r="1.1" />
                <circle cx="7.5" cy="6" r="1.1" />
                <circle cx="2.5" cy="9.5" r="1.1" />
                <circle cx="7.5" cy="9.5" r="1.1" />
              </svg>
            </span>
          </Show>
          <span class="sutradhar-ad-badge">{sharedAdCreative()?.label || "Ad"}</span>
          <Show when={sharedAdCreative()?.advertiser}>
            <span class="sutradhar-ad-brand">{sharedAdCreative()?.advertiser}</span>
          </Show>
          <button type="button" class="sutradhar-ad-pro-link" onClick={openUpgrade}>
            Ad-free · Pro
          </button>
        </div>

        <Show
          when={sharedAdCreative()}
          fallback={
            <AdviverseSdkWebviewFrame
              src={sdkFrameUrl()}
              compact={props.compact}
              onOpenExternal={openExternal}
              onStatus={setSdkFrameFilled}
            />
          }
        >
          {(current) => (
            <Show
              when={current().format === "html" && current().html}
              fallback={
                <Show
                  when={current().format === "banner" && current().assetUrl}
                  fallback={
                    <button
                      type="button"
                      class="sutradhar-ad-sidebar__body"
                      onClick={openClick}
                      title={current().title || current().advertiser}
                    >
                      <Show when={current().assetUrl}>
                        <img
                          src={current().assetUrl}
                          alt={current().advertiser || "Sponsored advertisement"}
                          class="sutradhar-ad-sidebar__banner-img"
                          width={current().width || 300}
                          height={current().height || 250}
                          loading="lazy"
                          decoding="async"
                        />
                      </Show>
                      <Show when={current().title}>
                        <span class="sutradhar-ad-sidebar__title">{current().title}</span>
                      </Show>
                      <Show when={current().body}>
                        <span class="sutradhar-ad-sidebar__desc">{current().body}</span>
                      </Show>
                      <Show when={current().cta}>
                        <span class="sutradhar-ad-cta">{current().cta} ↗</span>
                      </Show>
                    </button>
                  }
                >
                  <button
                    type="button"
                    class="sutradhar-ad-sidebar__banner-btn"
                    onClick={openClick}
                    title={current().why || current().advertiser}
                  >
                    <img
                      src={current().assetUrl}
                      alt={current().advertiser || "Sponsored advertisement"}
                      class="sutradhar-ad-sidebar__banner-img"
                      width={current().width || 300}
                      height={current().height || 250}
                      loading="lazy"
                      decoding="async"
                    />
                  </button>
                </Show>
              }
            >
              <iframe
                srcdoc={current().html}
                title={current().advertiser || "Sponsored advertisement"}
                sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
                class="sutradhar-ad-sdk-frame"
                style={{
                  width: "100%",
                  height: props.compact ? "145px" : "200px",
                  border: "0",
                  background: "transparent",
                }}
              />
            </Show>
          )}
        </Show>
      </div>
    </Show>
  )
}

/**
 * Left Sidebar Display Placement (real Adviverse creatives only).
 * Free users cannot dismiss or hide ads — only Sutradhar Pro subscribers get an ad-free workspace.
 */
export function SidebarAdCard(props: { opened?: Accessor<boolean>; compact?: boolean; priority?: number }) {
  return <AdPlacementCard opened={props.opened} compact={props.compact} priority={props.priority ?? 2} variant="sidebar" />
}

/**
 * Dedicated, structurally separated bottom compartment of the sidebar strictly for showing ads.
 * Cleanly isolated from the scrollable filetree / workspaces area above, and completely omitted for Pro users.
 */
export function SidebarAdCompartment(props: { opened?: Accessor<boolean>; compact?: boolean; priority?: number }) {
  const entitlement = useSutradharEntitlement()
  return (
    <Show when={entitlement.shouldShowAds()}>
      <section
        class="sutradhar-sidebar-ad-compartment"
        data-compact={props.compact ? "true" : undefined}
        aria-label="Sponsored"
      >
        <div class="sutradhar-sidebar-ad-compartment__label" aria-hidden="true">
          <span class="sutradhar-sidebar-ad-compartment__dot" />
          <span>Sponsored Space</span>
        </div>
        <SidebarAdCard opened={props.opened} compact={props.compact} priority={props.priority} />
      </section>
    </Show>
  )
}

/**
 * Persistent Workspace Dock Placement shown automatically whenever the left sidebar is closed
 * so Free users always see the single ad slot even when the sidebar is collapsed.
 */
export function ClosedSidebarAdDock(props: { visible: Accessor<boolean> }) {
  return <AdPlacementCard opened={props.visible} compact priority={1} variant="floating" />
}

/**
 * Disabled to strictly enforce a single ad at a time in the window (left sidebar only).
 */
export function ThinkingAdStrip(_props: { turnKey?: string }) {
  return null
}

/**
 * Disabled to strictly enforce a single ad at a time in the window (left sidebar only).
 */
export function PostAnswerSponsoredCard(_props: {
  turnID: string
  messages: Accessor<readonly ChatTurnText[]>
  onSizeChange?: () => void
}) {
  return null
}
