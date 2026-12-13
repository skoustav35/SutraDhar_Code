import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  useContext,
  type Accessor,
  type ParentProps,
} from "solid-js"
import { usePlatform } from "@/context/platform"
import { useServerSDK } from "@/context/server-sdk"
import { showToast } from "@/utils/toast"
import {
  cloudSyncStats,
  getStoredSutradharAuth,
  isValidSutradharIdToken,
  setSutradharAutoSyncEnabled,
  SUTRADHAR_ADMIN_API_BASE,
  SUTRADHAR_AUTH_STORAGE_KEY,
  SUTRADHAR_CONNECT_URL,
  SUTRADHAR_PORTAL_BASE,
  syncAllLocalSessionsToSutradharCloud,
  type SutradharCloudSyncStats,
  type SutradharStoredAuth,
} from "./sutradhar-cloud-sync"

const [globalAuthSignal, setGlobalAuthSignal] = createSignal<SutradharStoredAuth | null>(
  getStoredSutradharAuth(),
)

export function isSutradharGoogleAuthenticated(): boolean {
  const cur = globalAuthSignal() || getStoredSutradharAuth()
  return Boolean(cur && cur.uid && cur.email && isValidSutradharIdToken(cur.idToken))
}

export function setSutradharGoogleAuthSession(session: SutradharStoredAuth | null) {
  const validSession =
    session && session.uid && session.email && isValidSutradharIdToken(session.idToken) ? session : null

  if (typeof window !== "undefined") {
    if (validSession) {
      window.localStorage.setItem(SUTRADHAR_AUTH_STORAGE_KEY, JSON.stringify(validSession))
    } else {
      window.localStorage.removeItem(SUTRADHAR_AUTH_STORAGE_KEY)
    }
  }
  setGlobalAuthSignal(validSession)
  if (validSession) {
    setTimeout(() => {
      void syncAllLocalSessionsToSutradharCloud(true)
    }, 300)
  }
}

export interface SutradharAuthContextValue {
  user: Accessor<SutradharStoredAuth | null>
  isAuthenticated: Accessor<boolean>
  isPolling: Accessor<boolean>
  deviceCode: Accessor<string>
  syncStats: Accessor<SutradharCloudSyncStats>
  startGoogleSignIn: () => Promise<void>
  signInWithEmailPassword: (
    email: string,
    password: string,
    mode?: "login" | "signup",
    displayName?: string,
  ) => Promise<boolean>
  refreshTokenNow: () => Promise<boolean>
  syncNow: () => Promise<{ syncedSessions: number; totalTokens: number }>
  setAutoSync: (enabled: boolean) => void
  cancelPolling: () => void
  openUserPortal: () => void
  logout: () => void
}

const SutradharAuthContext = createContext<SutradharAuthContextValue>()

function generateDeviceCode(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `sutradhar_${crypto.randomUUID().replace(/-/g, "")}`
    }
  } catch {
    // Fallback below
  }
  return `sutradhar_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`
}

export function SutradharAuthProvider(props: ParentProps) {
  const platform = usePlatform()
  const [isPolling, setIsPolling] = createSignal(false)
  const [deviceCode, setDeviceCode] = createSignal("")
  let pollInterval: ReturnType<typeof setInterval> | undefined
  let refreshInterval: ReturnType<typeof setInterval> | undefined

  const openSystemBrowser = (url: string) => {
    try {
      const adv = (window as { adviverse?: { openExternal?: (u: string) => Promise<void> } }).adviverse
      if (adv && typeof adv.openExternal === "function") {
        void adv.openExternal(url)
        return
      }
    } catch {}
    try {
      if (typeof platform.openExternalDirect === "function") {
        platform.openExternalDirect(url)
        return
      }
    } catch {}
    try {
      if (typeof platform.openExternal === "function") {
        platform.openExternal(url)
        return
      }
    } catch {}
    if (typeof window !== "undefined") {
      window.open(url, "_blank", "noopener,noreferrer")
    }
  }

  const refreshTokenNow = async (): Promise<boolean> => {
    const cur = globalAuthSignal() || getStoredSutradharAuth()
    if (!cur?.refreshToken) return Boolean(cur && isValidSutradharIdToken(cur.idToken))
    try {
      const res = await fetch(`${SUTRADHAR_ADMIN_API_BASE}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: cur.refreshToken }),
        signal: AbortSignal.timeout(8_000),
      })
      if (!res.ok) {
        if (res.status === 401) {
          setSutradharGoogleAuthSession(null)
        }
        return false
      }
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        idToken?: string
        refreshToken?: string
        expiresAt?: number
        uid?: string
      } | null
      if (!data?.ok || !isValidSutradharIdToken(data.idToken)) return false
      setSutradharGoogleAuthSession({
        ...cur,
        uid: data.uid || cur.uid,
        idToken: data.idToken!,
        refreshToken: data.refreshToken || cur.refreshToken,
        expiresAt: typeof data.expiresAt === "number" ? data.expiresAt : Date.now() + 50 * 60 * 1000,
      })
      return true
    } catch {
      return false
    }
  }

  onMount(() => {
    const stored = getStoredSutradharAuth()
    setGlobalAuthSignal(stored)
    if (stored?.refreshToken && (!stored.expiresAt || stored.expiresAt <= Date.now() + 5 * 60 * 1000)) {
      void refreshTokenNow()
    }
    refreshInterval = setInterval(() => {
      const cur = globalAuthSignal()
      if (cur?.refreshToken) {
        void refreshTokenNow()
      }
    }, 40 * 60 * 1000)
  })

  const cancelPolling = () => {
    if (pollInterval) {
      clearInterval(pollInterval)
      pollInterval = undefined
    }
    setIsPolling(false)
  }

  onCleanup(() => {
    cancelPolling()
    if (refreshInterval) {
      clearInterval(refreshInterval)
      refreshInterval = undefined
    }
  })

  const startGoogleSignIn = async () => {
    cancelPolling()
    const code = generateDeviceCode()
    setDeviceCode(code)
    setIsPolling(true)

    try {
      await fetch(`${SUTRADHAR_ADMIN_API_BASE}/api/auth/device`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "init", deviceCode: code }),
        signal: AbortSignal.timeout(8_000),
      }).catch(() => undefined)
    } catch {
      // Proceed to open browser link; portal creates/completes handshake document too
    }

    const connectUrl = `${SUTRADHAR_CONNECT_URL}?device_code=${encodeURIComponent(code)}`
    openSystemBrowser(connectUrl)
    showToast({
      title: "Continue Sign-In in Browser",
      description: "Complete Google sign-in in your browser window to unlock Sutradhar.",
    })

    const startedAt = Date.now()
    pollInterval = setInterval(() => {
      if (Date.now() - startedAt > 3 * 60 * 1000) {
        cancelPolling()
        showToast({
          variant: "error",
          title: "Sign-In Timed Out",
          description: "Browser sign-in timed out. Click Continue with Google to try again.",
        })
        return
      }
      void fetch(
        `${SUTRADHAR_ADMIN_API_BASE}/api/auth/device?deviceCode=${encodeURIComponent(code)}&t=${Date.now()}`,
        { cache: "no-store", signal: AbortSignal.timeout(6_000) },
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data: any) => {
          if (!data?.ok || data.status !== "authenticated") return
          const user = data.user
          const idToken = typeof data.idToken === "string" ? data.idToken : ""
          if (!user?.uid || !user?.email || !isValidSutradharIdToken(idToken)) return
          cancelPolling()
          const nextSession: SutradharStoredAuth = {
            uid: String(user.uid),
            email: String(user.email),
            displayName: String(user.displayName || user.email.split("@")[0] || "Sutradhar User"),
            photoURL: String(user.photoURL || ""),
            idToken,
            refreshToken: typeof data.refreshToken === "string" ? data.refreshToken : "",
            authenticatedAt: Date.now(),
            expiresAt: Date.now() + 55 * 60 * 1000,
          }
          setSutradharGoogleAuthSession(nextSession)
          showToast({
            variant: "success",
            title: "Signed In with Google",
            description: `Welcome, ${nextSession.displayName} (${nextSession.email}).`,
          })
        })
        .catch(() => undefined)
    }, 2_000)
  }

  const signInWithEmailPassword = async (
    emailRaw: string,
    password: string,
    mode: "login" | "signup" = "login",
    displayNameRaw?: string,
  ): Promise<boolean> => {
    const email = emailRaw.trim().toLowerCase()
    if (!email || !email.includes("@")) {
      showToast({
        variant: "error",
        title: "Invalid Email",
        description: "Please enter a valid email address.",
      })
      return false
    }
    if (password.length < 6) {
      showToast({
        variant: "error",
        title: "Password Too Short",
        description: "Password must be at least 6 characters.",
      })
      return false
    }

    cancelPolling()
    try {
      const res = await fetch(`${SUTRADHAR_ADMIN_API_BASE}/api/auth/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          mode,
          displayName: displayNameRaw?.trim() || undefined,
        }),
        signal: AbortSignal.timeout(12_000),
      })
      const data = (await res.json().catch(() => null)) as any
      if (!res.ok || !data?.ok || !data?.user?.uid || !isValidSutradharIdToken(data?.idToken)) {
        showToast({
          variant: "error",
          title: mode === "signup" ? "Sign-Up Failed" : "Sign-In Failed",
          description: data?.error || "Could not verify your account credentials.",
        })
        return false
      }

      const nextSession: SutradharStoredAuth = {
        uid: String(data.user.uid),
        email: String(data.user.email || email),
        displayName: String(data.user.displayName || displayNameRaw?.trim() || email.split("@")[0]),
        photoURL: String(data.user.photoURL || ""),
        idToken: String(data.idToken),
        refreshToken: String(data.refreshToken || ""),
        authenticatedAt: Date.now(),
        expiresAt: typeof data.expiresAt === "number" ? data.expiresAt : Date.now() + 55 * 60 * 1000,
      }
      setSutradharGoogleAuthSession(nextSession)
      showToast({
        variant: "success",
        title: mode === "signup" ? "Account Created" : "Signed In",
        description: `Signed in as ${nextSession.displayName} (${nextSession.email}).`,
      })
      return true
    } catch (err: any) {
      showToast({
        variant: "error",
        title: "Authentication Error",
        description: err?.message || "Could not reach Sutradhar authentication server.",
      })
      return false
    }
  }

  const syncNow = async () => {
    const res = await syncAllLocalSessionsToSutradharCloud(true)
    showToast({
      variant: "success",
      title: "Cloud Telemetry Synced",
      description: `Synced ${res.syncedSessions} conversation(s) (${res.totalTokens.toLocaleString()} tokens) to Sutradhar Cloud.`,
    })
    return res
  }

  const openUserPortal = () => {
    const cur = globalAuthSignal() || getStoredSutradharAuth()
    if (cur?.email) {
      openSystemBrowser(
        `${SUTRADHAR_PORTAL_BASE}?email=${encodeURIComponent(cur.email)}&name=${encodeURIComponent(cur.displayName || "")}`,
      )
      return
    }
    openSystemBrowser(SUTRADHAR_PORTAL_BASE)
  }

  const logout = () => {
    cancelPolling()
    setSutradharGoogleAuthSession(null)
    showToast({
      title: "Signed out of Sutradhar",
      description: "Sign in to make AI calls.",
    })
  }

  const isAuthenticated = createMemo(() => {
    const cur = globalAuthSignal()
    return Boolean(cur && cur.uid && cur.email && isValidSutradharIdToken(cur.idToken))
  })

  const value: SutradharAuthContextValue = {
    user: globalAuthSignal,
    isAuthenticated,
    isPolling,
    deviceCode,
    syncStats: cloudSyncStats,
    startGoogleSignIn,
    signInWithEmailPassword,
    refreshTokenNow,
    syncNow,
    setAutoSync: setSutradharAutoSyncEnabled,
    cancelPolling,
    openUserPortal,
    logout,
  }

  return <SutradharAuthContext.Provider value={value}>{props.children}</SutradharAuthContext.Provider>
}

export function SutradharSidecarAuthBridge() {
  const auth = useSutradharAuth()
  const serverSDK = useServerSDK()

  createEffect(() => {
    const user = auth.user()
    const sdk = serverSDK()
    if (!sdk?.client?.auth) return

    if (user && user.uid && isValidSutradharIdToken(user.idToken)) {
      const expires = Math.max(
        0,
        Math.trunc(user.expiresAt || user.authenticatedAt + 55 * 60 * 1000),
      )
      void sdk.client.auth
        .set({
          providerID: "sutradhar",
          auth: {
            type: "oauth",
            access: user.idToken,
            refresh: user.refreshToken || "",
            expires,
            accountId: user.uid,
          },
        })
        .catch(() => undefined)
      return
    }

    void sdk.client.auth.remove({ providerID: "sutradhar" }).catch(() => undefined)
  })

  return null
}

export function useSutradharAuth(): SutradharAuthContextValue {
  const ctx = useContext(SutradharAuthContext)
  if (!ctx) {
    throw new Error("useSutradharAuth must be used within a SutradharAuthProvider")
  }
  return ctx
}
