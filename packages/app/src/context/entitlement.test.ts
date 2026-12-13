import { describe, expect, test } from "bun:test"
import { createEffect, createRoot, createSignal, on, untrack } from "solid-js"

describe("Sutradhar Entitlement Reactive Loop Guard", () => {
  test("failing entitlement fetch inside reactive effect never triggers an infinite loop", async () => {
    let fetchCalls = 0
    const [uid, setUid] = createSignal<string>("")
    const [loading, setLoading] = createSignal(false)
    let refreshInFlight = false
    let lastFailedAt = 0

    const refresh = async (opts?: { force?: boolean }) => {
      if (refreshInFlight) return
      const now = Date.now()
      if (!opts?.force && lastFailedAt && now - lastFailedAt < 30_000) return

      refreshInFlight = true
      setLoading(true)
      try {
        fetchCalls++
        const _curUid = untrack(() => uid())
        await Promise.reject(new TypeError("net::ERR_NAME_NOT_RESOLVED")).catch(() => {
          lastFailedAt = Date.now()
        })
      } finally {
        refreshInFlight = false
        setLoading(false)
      }
    }

    const dispose = createRoot((d) => {
      createEffect(
        on(
          () => uid(),
          () => {
            void untrack(() => refresh({ force: true }))
          },
          { defer: true },
        ),
      )
      void refresh({ force: true })
      return d
    })

    await new Promise((r) => setTimeout(r, 80))
    expect(fetchCalls).toBe(1)
    expect(loading()).toBe(false)

    // Backoff prevents rapid unforced retries while offline
    await refresh()
    expect(fetchCalls).toBe(1)

    // Auth change forces a single fresh attempt without looping on loading()
    setUid("user_123")
    await new Promise((r) => setTimeout(r, 80))
    expect(fetchCalls).toBe(2)
    expect(loading()).toBe(false)

    dispose()
  })
})
