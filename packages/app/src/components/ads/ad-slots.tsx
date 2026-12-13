import { createEffect, createSignal, onCleanup, Show, type Accessor } from "solid-js"
import { useSutradharEntitlement } from "@/context/entitlement"
import { usePlatform } from "@/context/platform"
import {
  fetchDisplayAd,
  observeAdViewability,
  openAdExternal,
  type DisplayAdCreative,
} from "@/services/adviverse/client"
import type { ChatTurnText } from "@/services/adviverse/keyword-sanitizer"
import "./ad-slots.css"

/**
 * Strictly enforce ONE ad slot visible in the window at a time.
 * - When the sidebar is open, SidebarAdCard displays the ad.
 * - When the sidebar is closed, ClosedSidebarAdDock automatically takes ownership
 *   so the ad is ALWAYS visible to Free users.
 * - A fresh ad is requested every 60 seconds ONLY while the user is actively typing
 *   a prompt OR the agent is actively working — NEVER while the screen is idle.
 */
const AD_ROTATION_INTERVAL_MS = 60_000
const TYPING_ACTIVE_WINDOW_MS = 12_000
const FLOATING_AD_POS_KEY = "sutradhar.floating_ad_pos.v1"

type FloatingPos = { x: number; y: number }

function readSavedFloatingPos(): FloatingPos | null {
  try {
    const raw = globalThis.localStorage?.getItem(FLOATING_AD_POS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<FloatingPos>
    if (typeof parsed.x === "number" && Number.isFinite(parsed.x) && typeof parsed.y === "number" && Number.isFinite(parsed.y)) {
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
const [activeAdSlotOwner, setActiveAdSlotOwner] = createSignal<{ id: number; priority: number } | null>(null)
const [sharedAdCreative, setSharedAdCreative] = createSignal<DisplayAdCreative | null>(null)
const [agentWorkingSignal, setAgentWorkingSignal] = createSignal(false)
let lastPromptTypingAt = 0
let typingListenerAttached = false

export function notifyAdUserTyping() {
  lastPromptTypingAt = Date.now()
}

export function setAdAgentWorking(working: boolean) {
  if (agentWorkingSignal() !== working) {
    setAgentWorkingSignal(working)
  }
}

function isUserActivelyTypingNow(): boolean {
  return Date.now() - lastPromptTypingAt <= TYPING_ACTIVE_WINDOW_MS
}

function ensureGlobalPromptTypingListener() {
  if (typingListenerAttached || typeof document === "undefined") return
  typingListenerAttached = true
  const onPromptActivity = (e: Event) => {
    const target = e.target as HTMLElement | null
    if (!target) return
    const tag = target.tagName
    if (
      tag === "TEXTAREA" ||
      tag === "INPUT" ||
      target.isContentEditable ||
      Boolean(target.closest?.('[data-component="prompt-input-v2"], [data-component="prompt-input"]'))
    ) {
      lastPromptTypingAt = Date.now()
    }
  }
  document.addEventListener("input", onPromptActivity, { capture: true, passive: true })
  document.addEventListener("keydown", onPromptActivity, { capture: true, passive: true })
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

  // Claim single-slot ownership while visible (sidebar has priority=2 over closed-sidebar dock priority=1).
  createEffect(() => {
    const wantsSlot = entitlement.shouldShowAds() && isVisible()
    const currentOwner = activeAdSlotOwner()
    if (wantsSlot) {
      if (!currentOwner || currentOwner.id === slotId || props.priority > currentOwner.priority) {
        if (currentOwner?.id !== slotId) {
          setActiveAdSlotOwner({ id: slotId, priority: props.priority })
        }
      }
    } else if (currentOwner?.id === slotId) {
      setActiveAdSlotOwner(null)
    }
  })

  onCleanup(() => {
    if (activeAdSlotOwner()?.id === slotId) {
      setActiveAdSlotOwner(null)
    }
  })

  const isOwner = () => activeAdSlotOwner()?.id === slotId

  createEffect(() => {
    const active = entitlement.shouldShowAds() && isVisible() && isOwner()
    const cfg = entitlement.adConfig()
    const tag = cfg.placements.sidebarTag
    if (!active || !tag) {
      return
    }

    let cancelled = false
    let activeElapsedMs = 0
    let fetching = false

    const load = (forceRefresh: boolean) => {
      if (fetching) return
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return
      fetching = true
      void fetchDisplayAd({
        token: tag,
        width: 300,
        height: 250,
        sizes: "300x250,280x250,250x250,320x100,320x50",
        client: cfg.appDomain ? "web" : undefined,
        appDomain: cfg.appDomain,
        bundleId: cfg.bundleId,
        serveBaseUrl: cfg.serveBaseUrl,
        forceRefresh,
      })
        .then((next) => {
          if (!cancelled && next) setSharedAdCreative(next)
        })
        .finally(() => {
          fetching = false
        })
    }

    // Ensure an ad is immediately displayed on mount if none is loaded yet.
    if (!sharedAdCreative()) {
      load(false)
    }

    // Request a new ad every 1 minute ONLY while the user is typing a prompt OR the agent is working.
    // When the screen is idle, the accumulator stays paused and ZERO ad requests fire.
    const tick = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return
      const activeNow = isUserActivelyTypingNow() || agentWorkingSignal()
      if (!activeNow) return
      activeElapsedMs += 1_000
      if (activeElapsedMs >= AD_ROTATION_INTERVAL_MS) {
        activeElapsedMs = 0
        load(true)
      }
    }, 1_000)

    onCleanup(() => {
      cancelled = true
      clearInterval(tick)
    })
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

  return (
    <Show when={entitlement.shouldShowAds() && isVisible() && isOwner() && sharedAdCreative()}>
      {(current) => (
        <div
          ref={setRootEl}
          class={props.variant === "floating" ? "sutradhar-ad-sidebar sutradhar-ad-floating-dock" : "sutradhar-ad-sidebar"}
          style={floatingStyle()}
          data-compact={props.compact ? "true" : undefined}
          data-dragging={dragging() ? "true" : undefined}
          data-format={current().format}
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
            <span class="sutradhar-ad-badge">{current().label || "Ad"}</span>
            <Show when={current().advertiser}>
              <span class="sutradhar-ad-brand">{current().advertiser}</span>
            </Show>
            <button type="button" class="sutradhar-ad-pro-link" onClick={openUpgrade}>
              Ad-free · Pro
            </button>
          </div>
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
        </div>
      )}
    </Show>
  )
}

/**
 * Left Sidebar Display Placement (real Adviverse creatives only).
 * Free users cannot dismiss or hide ads — only Sutradhar Pro subscribers get an ad-free workspace.
 */
export function SidebarAdCard(props: { opened?: Accessor<boolean>; compact?: boolean }) {
  return <AdPlacementCard opened={props.opened} compact={props.compact} priority={2} variant="sidebar" />
}

/**
 * Dedicated, structurally separated bottom compartment of the sidebar strictly for showing ads.
 * Cleanly isolated from the scrollable filetree / workspaces area above, and completely omitted for Pro users.
 */
export function SidebarAdCompartment(props: { opened?: Accessor<boolean>; compact?: boolean }) {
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
        <SidebarAdCard opened={props.opened} compact={props.compact} />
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
