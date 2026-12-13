import { Effect } from "effect"
import type { UserSubscriptionContext } from "@sutradhar/core/harness"
import { Auth } from "./index"

const DEFAULT_ADMIN_URL = "https://sutradhar-admin.vercel.app"
const LOCAL_ADMIN_URL = "http://127.0.0.1:3099"
const ENTITLEMENT_CACHE_TTL_MS = 60_000

export interface SutradharAuthSession {
  readonly uid: string
  readonly idToken: string
  readonly refreshToken: string
  readonly expiresAt: number
}

export interface SutradharUserEntitlementResult {
  readonly authenticated: boolean
  readonly uid?: string
  readonly idToken?: string
  readonly subscription: UserSubscriptionContext | null
  readonly proEnforcementEnabled: boolean
  readonly upgradeUrl: string
}

let cachedAdminBase: { url: string; checkedAt: number } | undefined
let cachedEntitlement:
  | {
      cacheKey: string
      expiresAt: number
      result: SutradharUserEntitlementResult
    }
  | undefined

export function isOfflineTestBypass(): boolean {
  // Strictly allow offline auth bypass ONLY inside automated unit-test runners
  // (never when a user sets NODE_ENV=test or SUTRADHAR_TEST_HOME manually against the desktop app).
  const isTestRunner = Boolean(process.env.BUN_TEST || process.env.VITEST)
  return Boolean(
    isTestRunner &&
      process.env.SUTRADHAR_TEST_HOME &&
      process.env.SUTRADHAR_ENFORCE_AUTH !== "1",
  )
}

export function isValidFirebaseJwt(token?: string | null): boolean {
  if (!token || typeof token !== "string") return false
  const trimmed = token.trim()
  if (!trimmed) return false
  if (
    trimmed === "sutradhar-managed" ||
    trimmed === "sutradhar" ||
    trimmed.startsWith("sutradhar_google_bridge_")
  ) {
    return false
  }
  const parts = trimmed.split(".")
  return parts.length === 3 && parts.every((p) => p.length > 0)
}

async function resolveAdminBase(): Promise<string> {
  const configured = process.env.SUTRADHAR_ADMIN_URL?.trim().replace(/\/+$/, "")
  if (configured) return configured

  const now = Date.now()
  if (cachedAdminBase && now - cachedAdminBase.checkedAt < 30_000) {
    return cachedAdminBase.url
  }

  const reachable = await fetch(`${LOCAL_ADMIN_URL}/api/models`, {
    method: "OPTIONS",
    signal: AbortSignal.timeout(350),
  })
    .then((res) => res.ok || res.status < 500)
    .catch(() => false)

  const resolved = reachable ? LOCAL_ADMIN_URL : DEFAULT_ADMIN_URL
  cachedAdminBase = { url: resolved, checkedAt: now }
  return resolved
}

export function clearSutradharEntitlementCache() {
  cachedEntitlement = undefined
}

async function refreshIdTokenViaAdmin(refreshToken: string): Promise<{
  idToken: string
  refreshToken: string
  expiresAt: number
  uid?: string
} | null> {
  if (!refreshToken.trim()) return null
  try {
    const adminBase = await resolveAdminBase()
    const res = await fetch(`${adminBase}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) return null
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean
      idToken?: string
      refreshToken?: string
      expiresAt?: number
      uid?: string
    } | null
    if (!data?.ok || !isValidFirebaseJwt(data.idToken)) return null
    return {
      idToken: data.idToken!,
      refreshToken: data.refreshToken || refreshToken,
      expiresAt: typeof data.expiresAt === "number" ? data.expiresAt : Date.now() + 50 * 60 * 1000,
      uid: data.uid,
    }
  } catch {
    return null
  }
}

export function resolveSutradharSession(auth: Auth.Interface): Effect.Effect<SutradharAuthSession | null> {
  return Effect.gen(function* () {
    const stored = yield* auth.get("sutradhar").pipe(Effect.orElseSucceed(() => undefined))
    if (!stored || stored.type !== "oauth") return null
    if (!isValidFirebaseJwt(stored.access)) return null

    const uid = (stored.accountId || "").trim()
    let idToken = stored.access.trim()
    let refreshToken = (stored.refresh || "").trim()
    let expiresAt = Number(stored.expires || 0)

    const needsRefresh = expiresAt > 0 && expiresAt <= Date.now() + 120_000 && refreshToken.length > 0
    if (needsRefresh) {
      const refreshed = yield* Effect.promise(() => refreshIdTokenViaAdmin(refreshToken))
      if (refreshed) {
        idToken = refreshed.idToken
        refreshToken = refreshed.refreshToken
        expiresAt = refreshed.expiresAt
        const nextUid = refreshed.uid || uid
        yield* auth
          .set("sutradhar", {
            type: "oauth",
            access: idToken,
            refresh: refreshToken,
            expires: Math.max(0, Math.trunc(expiresAt)),
            ...(nextUid ? { accountId: nextUid } : {}),
          })
          .pipe(Effect.ignore)
        clearSutradharEntitlementCache()
        return { uid: nextUid, idToken, refreshToken, expiresAt }
      }
      // If token is already expired and refresh failed, treat as signed out.
      if (expiresAt <= Date.now()) {
        return null
      }
    }

    return { uid, idToken, refreshToken, expiresAt }
  })
}

export function resolveSutradharUserEntitlement(
  auth: Auth.Interface,
  forceRefresh = false,
): Effect.Effect<SutradharUserEntitlementResult> {
  return Effect.gen(function* () {
    const session = yield* resolveSutradharSession(auth)
    if (!session) {
      return {
        authenticated: false,
        subscription: null,
        proEnforcementEnabled: true,
        upgradeUrl: "https://sutradhar-portal.vercel.app/pricing",
      }
    }

    const cacheKey = `${session.uid}:${session.idToken.slice(-16)}`
    const now = Date.now()
    if (!forceRefresh && cachedEntitlement && cachedEntitlement.cacheKey === cacheKey && cachedEntitlement.expiresAt > now) {
      return cachedEntitlement.result
    }

    const fetched = yield* Effect.promise(async (): Promise<SutradharUserEntitlementResult> => {
      try {
        const adminBase = await resolveAdminBase()
        const qs = session.uid ? `?uid=${encodeURIComponent(session.uid)}&t=${Date.now()}` : `?t=${Date.now()}`
        const res = await fetch(`${adminBase}/api/pro/entitlement${qs}`, {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${session.idToken}`,
          },
          cache: "no-store",
          signal: AbortSignal.timeout(5_000),
        })
        if (res.ok) {
          const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
          if (data?.ok) {
            const plan = data.plan === "pro" || data.plan === "enterprise" ? data.plan : "free"
            const status =
              data.subscriptionStatus === "active" ||
              data.subscriptionStatus === "trialing" ||
              data.subscriptionStatus === "past_due" ||
              data.subscriptionStatus === "canceled" ||
              data.subscriptionStatus === "none"
                ? data.subscriptionStatus
                : "none"
            const subscriptionActive = Boolean(data.subscriptionActive)
            const expiresAt = typeof data.subscriptionExpiresAt === "number" ? data.subscriptionExpiresAt : undefined
            const uid = typeof data.uid === "string" && data.uid ? data.uid : session.uid
            const proEnforcementEnabled = true
            const upgradeUrl =
              typeof data.upgradeUrl === "string" && data.upgradeUrl.trim()
                ? data.upgradeUrl.trim()
                : "https://sutradhar-portal.vercel.app/pricing"
            const hasActivePro = (plan === "pro" || plan === "enterprise") && subscriptionActive

            return {
              authenticated: true,
              uid,
              idToken: session.idToken,
              subscription: {
                userId: uid || "signed_in",
                plan,
                status,
                expiresAt,
                entitledTiers: hasActivePro ? ["free", "pro"] : ["free"],
              },
              proEnforcementEnabled,
              upgradeUrl,
            }
          }
        }
      } catch {
        // Fail closed on Pro entitlement while allowing signed-in Free models.
      }

      return {
        authenticated: true,
        uid: session.uid,
        idToken: session.idToken,
        subscription: {
          userId: session.uid || "signed_in",
          plan: "free",
          status: "none",
          entitledTiers: ["free"],
        },
        proEnforcementEnabled: true,
        upgradeUrl: "https://sutradhar-portal.vercel.app/pricing",
      }
    })

    cachedEntitlement = {
      cacheKey,
      expiresAt: Date.now() + ENTITLEMENT_CACHE_TTL_MS,
      result: fetched,
    }
    return fetched
  })
}
