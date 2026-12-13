import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  onMount,
  untrack,
  useContext,
  type Accessor,
  type ParentProps,
} from "solid-js"
import { useSutradharAuth } from "@/context/sutradhar-auth"
import { getStoredSutradharAuth, SUTRADHAR_ADMIN_API_BASE } from "@/context/sutradhar-cloud-sync"
import { clearAdviverseCache, DEFAULT_ADVIVERSE_APP_DOMAIN, DEFAULT_ADVIVERSE_SERVE_BASE } from "@/services/adviverse/client"

export type SubscriptionPlan = "free" | "pro" | "enterprise"
export type SubscriptionStatus = "active" | "trialing" | "past_due" | "canceled" | "none"

export interface EntitlementAdConfig {
  readonly provider: "adviverse"
  readonly enabled: boolean
  readonly testMode: boolean
  readonly appDomain: string
  readonly bundleId: string
  readonly serveBaseUrl: string
  readonly placements: {
    readonly sidebarTag: string
    readonly thinkingTag: string
    readonly postAnswerTag: string
  }
  readonly behavior: {
    readonly postAnswerTurnCooldown: number
    readonly refreshIntervalMs: number
    readonly enableContextualKeywords: boolean
  }
  readonly updatedAt: number
}

export interface SutradharEntitlementState {
  readonly uid: string | null
  readonly plan: SubscriptionPlan
  readonly subscriptionStatus: SubscriptionStatus
  readonly subscriptionActive: boolean
  readonly subscriptionExpiresAt: number | null
  readonly canUsePro: boolean
  readonly adFree: boolean
  readonly proEnforcementEnabled: boolean
  readonly upgradeUrl: string
  readonly pricing: {
    readonly monthlyUsd: number
    readonly monthlyInr: number
    readonly trialDays: number
  }
  readonly ads: EntitlementAdConfig
  readonly fetchedAt: number
}

const STORAGE_KEY = "sutradhar.entitlement.v1"
const TOPIC_MATCH_STORAGE_KEY = "sutradhar.adviverse.topic_matching"
const POLL_INTERVAL_MS = 5 * 60 * 1_000

const DEFAULT_STATE: SutradharEntitlementState = {
  uid: null,
  plan: "free",
  subscriptionStatus: "none",
  subscriptionActive: false,
  subscriptionExpiresAt: null,
  canUsePro: false,
  adFree: false,
  proEnforcementEnabled: true,
  upgradeUrl: "https://sutradhar-portal.vercel.app/pricing",
  pricing: { monthlyUsd: 19, monthlyInr: 1499, trialDays: 7 },
  ads: {
    provider: "adviverse",
    enabled: true,
    testMode: false,
    appDomain: DEFAULT_ADVIVERSE_APP_DOMAIN,
    bundleId: "ai.sutradhar.desktop",
    serveBaseUrl: DEFAULT_ADVIVERSE_SERVE_BASE,
    placements: {
      sidebarTag: "tk_0cd131cffe37fe13ca",
      thinkingTag: "tk_f1b48a25accc5835f9",
      postAnswerTag: "tk_f1b48a25accc5835f9",
    },
    behavior: {
      postAnswerTurnCooldown: 2,
      refreshIntervalMs: 60_000,
      enableContextualKeywords: true,
    },
    updatedAt: 0,
  },
  fetchedAt: 0,
}

function readCachedEntitlement(): SutradharEntitlementState {
  try {
    const storedUser = getStoredSutradharAuth()
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_STATE
    const parsed = JSON.parse(raw) as Partial<SutradharEntitlementState>
    if (!parsed || typeof parsed !== "object") return DEFAULT_STATE
    const merged: SutradharEntitlementState = {
      ...DEFAULT_STATE,
      ...parsed,
      pricing: { ...DEFAULT_STATE.pricing, ...(parsed.pricing || {}) },
      ads: {
        ...DEFAULT_STATE.ads,
        ...(parsed.ads || {}),
        placements: { ...DEFAULT_STATE.ads.placements, ...(parsed.ads?.placements || {}) },
        behavior: { ...DEFAULT_STATE.ads.behavior, ...(parsed.ads?.behavior || {}) },
      },
    }
    if (!storedUser?.uid || (merged.uid && merged.uid !== storedUser.uid)) {
      return {
        ...merged,
        uid: null,
        plan: "free",
        subscriptionStatus: "none",
        subscriptionActive: false,
        subscriptionExpiresAt: null,
        canUsePro: false,
        adFree: false,
      }
    }
    return merged
  } catch {
    return DEFAULT_STATE
  }
}

function readTopicMatchingPref(): boolean {
  try {
    const raw = globalThis.localStorage?.getItem(TOPIC_MATCH_STORAGE_KEY)
    if (raw === "false") return false
    return true
  } catch {
    return true
  }
}

export interface SutradharEntitlementContextValue {
  readonly state: Accessor<SutradharEntitlementState>
  readonly isPro: Accessor<boolean>
  readonly canUsePro: Accessor<boolean>
  readonly shouldShowAds: Accessor<boolean>
  readonly adConfig: Accessor<EntitlementAdConfig>
  readonly topicMatchingEnabled: Accessor<boolean>
  readonly setTopicMatchingEnabled: (enabled: boolean) => void
  readonly loading: Accessor<boolean>
  readonly refresh: (opts?: { force?: boolean }) => Promise<void>
}

const SutradharEntitlementContext = createContext<SutradharEntitlementContextValue>()

export function SutradharEntitlementProvider(props: ParentProps) {
  const auth = useSutradharAuth()
  const [state, setState] = createSignal<SutradharEntitlementState>(readCachedEntitlement())
  const [topicMatchingEnabled, setTopicMatchingSignal] = createSignal<boolean>(readTopicMatchingPref())
  const [loading, setLoading] = createSignal(false)
  let refreshInFlight = false
  let lastFailedAt = 0

  const setTopicMatchingEnabled = (enabled: boolean) => {
    setTopicMatchingSignal(enabled)
    try {
      globalThis.localStorage?.setItem(TOPIC_MATCH_STORAGE_KEY, enabled ? "true" : "false")
    } catch {
      // Ignore storage errors
    }
  }

  const isPro = createMemo(() => {
    if (!auth.isAuthenticated()) return false
    const s = state()
    const currentUid = auth.user()?.uid
    if (s.uid && currentUid && s.uid !== currentUid) return false
    if (s.adFree) return true
    return (s.plan === "pro" || s.plan === "enterprise") && s.subscriptionActive
  })

  const canUsePro = createMemo(() => {
    return auth.isAuthenticated() && isPro()
  })

  const adConfig = createMemo(() => state().ads)

  const shouldShowAds = createMemo(() => {
    if (isPro()) return false
    const cfg = adConfig()
    if (!cfg.enabled) return false
    return Boolean(
      cfg.placements.sidebarTag || cfg.placements.thinkingTag || cfg.placements.postAnswerTag,
    )
  })

  createEffect(() => {
    if (isPro()) {
      clearAdviverseCache()
    }
  })

  const refresh = async (opts?: { force?: boolean }) => {
    if (refreshInFlight) return
    const now = Date.now()
    if (!opts?.force && lastFailedAt && now - lastFailedAt < 30_000) return

    refreshInFlight = true
    setLoading(true)
    try {
      const user = untrack(() => auth.user())
      const isSignedIn = Boolean(user?.uid && user?.idToken)
      if (!isSignedIn) {
        const cur = untrack(() => state())
        if (cur.uid !== null || cur.canUsePro || cur.adFree || cur.plan !== "free") {
          setState((prev) => ({
            ...prev,
            uid: null,
            plan: "free",
            subscriptionStatus: "none",
            subscriptionActive: false,
            subscriptionExpiresAt: null,
            canUsePro: false,
            adFree: false,
          }))
        }
      }
      const qs = isSignedIn ? `?uid=${encodeURIComponent(user!.uid)}&t=${Date.now()}` : `?t=${Date.now()}`
      const headers: Record<string, string> = { Accept: "application/json" }
      if (isSignedIn && user?.idToken) {
        headers.Authorization = `Bearer ${user.idToken}`
      }
      const res = await fetch(`${SUTRADHAR_ADMIN_API_BASE}/api/pro/entitlement${qs}`, {
        headers,
        cache: "no-store",
        signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(5_000) : undefined,
      }).catch(() => undefined)
      if (!res?.ok) {
        lastFailedAt = Date.now()
        return
      }
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
      if (!data || !data.ok) {
        lastFailedAt = Date.now()
        return
      }
      lastFailedAt = 0

      const rawAds = (data.ads && typeof data.ads === "object" ? data.ads : {}) as Record<string, unknown>
      const rawPlacements = (rawAds.placements && typeof rawAds.placements === "object" ? rawAds.placements : {}) as Record<string, unknown>
      const rawBehavior = (rawAds.behavior && typeof rawAds.behavior === "object" ? rawAds.behavior : {}) as Record<string, unknown>
      const rawPricing = (data.pricing && typeof data.pricing === "object" ? data.pricing : {}) as Record<string, unknown>

      const next: SutradharEntitlementState = {
        uid: isSignedIn && typeof data.uid === "string" ? data.uid : null,
        plan: isSignedIn && (data.plan === "pro" || data.plan === "enterprise") ? data.plan : "free",
        subscriptionStatus:
          isSignedIn &&
          (data.subscriptionStatus === "active" ||
            data.subscriptionStatus === "trialing" ||
            data.subscriptionStatus === "past_due" ||
            data.subscriptionStatus === "canceled" ||
            data.subscriptionStatus === "none")
            ? data.subscriptionStatus
            : "none",
        subscriptionActive: isSignedIn && Boolean(data.subscriptionActive),
        subscriptionExpiresAt:
          isSignedIn && typeof data.subscriptionExpiresAt === "number" ? data.subscriptionExpiresAt : null,
        canUsePro: isSignedIn && Boolean((data.plan === "pro" || data.plan === "enterprise") && data.subscriptionActive),
        adFree: isSignedIn && Boolean(data.adFree),
        proEnforcementEnabled: true,
        upgradeUrl:
          typeof data.upgradeUrl === "string" && data.upgradeUrl.trim()
            ? data.upgradeUrl.trim()
            : DEFAULT_STATE.upgradeUrl,
        pricing: {
          monthlyUsd: Number(rawPricing.monthlyUsd ?? DEFAULT_STATE.pricing.monthlyUsd),
          monthlyInr: Number(rawPricing.monthlyInr ?? DEFAULT_STATE.pricing.monthlyInr),
          trialDays: Number(rawPricing.trialDays ?? DEFAULT_STATE.pricing.trialDays),
        },
        ads: {
          provider: "adviverse",
          enabled: rawAds.enabled !== false,
          testMode: rawAds.testMode !== false,
          appDomain:
            typeof rawAds.appDomain === "string" && rawAds.appDomain.trim()
              ? rawAds.appDomain.trim()
              : DEFAULT_ADVIVERSE_APP_DOMAIN,
          bundleId:
            typeof rawAds.bundleId === "string" && rawAds.bundleId.trim()
              ? rawAds.bundleId.trim()
              : "ai.sutradhar.desktop",
          serveBaseUrl:
            typeof rawAds.serveBaseUrl === "string" && rawAds.serveBaseUrl.trim()
              ? rawAds.serveBaseUrl.trim()
              : DEFAULT_ADVIVERSE_SERVE_BASE,
          placements: {
            sidebarTag: typeof rawPlacements.sidebarTag === "string" ? rawPlacements.sidebarTag : "",
            thinkingTag: typeof rawPlacements.thinkingTag === "string" ? rawPlacements.thinkingTag : "",
            postAnswerTag: typeof rawPlacements.postAnswerTag === "string" ? rawPlacements.postAnswerTag : "",
          },
          behavior: {
            postAnswerTurnCooldown: Math.max(
              1,
              Number(rawBehavior.postAnswerTurnCooldown ?? DEFAULT_STATE.ads.behavior.postAnswerTurnCooldown) || 2,
            ),
            refreshIntervalMs: Math.max(
              30_000,
              Number(rawBehavior.refreshIntervalMs ?? DEFAULT_STATE.ads.behavior.refreshIntervalMs) || 60_000,
            ),
            enableContextualKeywords: rawBehavior.enableContextualKeywords !== false,
          },
          updatedAt: Number(rawAds.updatedAt || 0) || 0,
        },
        fetchedAt: Date.now(),
      }
      setState((prev) => {
        const unchanged =
          prev.uid === next.uid &&
          prev.plan === next.plan &&
          prev.subscriptionStatus === next.subscriptionStatus &&
          prev.subscriptionActive === next.subscriptionActive &&
          prev.subscriptionExpiresAt === next.subscriptionExpiresAt &&
          prev.canUsePro === next.canUsePro &&
          prev.adFree === next.adFree &&
          prev.proEnforcementEnabled === next.proEnforcementEnabled &&
          prev.upgradeUrl === next.upgradeUrl &&
          prev.pricing.monthlyUsd === next.pricing.monthlyUsd &&
          prev.pricing.monthlyInr === next.pricing.monthlyInr &&
          prev.pricing.trialDays === next.pricing.trialDays &&
          prev.ads.enabled === next.ads.enabled &&
          prev.ads.testMode === next.ads.testMode &&
          prev.ads.placements.sidebarTag === next.ads.placements.sidebarTag &&
          prev.ads.placements.thinkingTag === next.ads.placements.thinkingTag &&
          prev.ads.placements.postAnswerTag === next.ads.placements.postAnswerTag
        return unchanged ? prev : next
      })
      try {
        globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Ignore storage write errors
      }
    } finally {
      refreshInFlight = false
      setLoading(false)
    }
  }

  onMount(() => {
    void refresh({ force: true })
    const timer = setInterval(() => void refresh(), POLL_INTERVAL_MS)
    onCleanup(() => clearInterval(timer))
  })

  createEffect(
    on(
      () => auth.user()?.uid ?? "",
      () => {
        void untrack(() => refresh({ force: true }))
      },
      { defer: true },
    ),
  )

  return (
    <SutradharEntitlementContext.Provider
      value={{
        state,
        isPro,
        canUsePro,
        shouldShowAds,
        adConfig,
        topicMatchingEnabled,
        setTopicMatchingEnabled,
        loading,
        refresh,
      }}
    >
      {props.children}
    </SutradharEntitlementContext.Provider>
  )
}

export function useSutradharEntitlement(): SutradharEntitlementContextValue {
  const ctx = useContext(SutradharEntitlementContext)
  if (!ctx) {
    return {
      state: () => DEFAULT_STATE,
      isPro: () => false,
      canUsePro: () => false,
      shouldShowAds: () => false,
      adConfig: () => DEFAULT_STATE.ads,
      topicMatchingEnabled: () => true,
      setTopicMatchingEnabled: () => undefined,
      loading: () => false,
      refresh: async () => undefined,
    }
  }
  return ctx
}
