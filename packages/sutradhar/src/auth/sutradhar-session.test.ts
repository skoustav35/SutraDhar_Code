import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import type { Auth } from "./index"
import { isValidFirebaseJwt, resolveSutradharSession } from "./sutradhar-session"

function makeMockAuth(stored?: Auth.Info): Auth.Interface {
  let current = stored
  return {
    get: (id) => Effect.succeed(id === "sutradhar" ? current : undefined),
    all: () => Effect.succeed(current ? { sutradhar: current } : {}),
    set: (id, info) =>
      Effect.sync(() => {
        if (id === "sutradhar") current = info
      }),
    remove: (id) =>
      Effect.sync(() => {
        if (id === "sutradhar") current = undefined
      }),
  }
}

describe("Sutradhar Sidecar Auth Session", () => {
  test("validates Firebase JWT structure and rejects dummy or legacy bridge tokens", () => {
    expect(isValidFirebaseJwt("")).toBe(false)
    expect(isValidFirebaseJwt("sutradhar-managed")).toBe(false)
    expect(isValidFirebaseJwt("sutradhar_google_bridge_abc_123")).toBe(false)
    expect(isValidFirebaseJwt("invalid.token")).toBe(false)
    expect(isValidFirebaseJwt("eyJhbGciOiJSUzI1NiJ9.eyJ1aWQiOiJ1MSJ9.sig123")).toBe(true)
  })

  test("returns null for unsigned or non-OAuth entries and returns valid session for OAuth JWT", async () => {
    const unsigned = await Effect.runPromise(resolveSutradharSession(makeMockAuth(undefined)))
    expect(unsigned).toBeNull()

    const dummyApi = await Effect.runPromise(
      resolveSutradharSession(makeMockAuth({ type: "api", key: "sutradhar-managed" } as Auth.Info)),
    )
    expect(dummyApi).toBeNull()

    const valid = await Effect.runPromise(
      resolveSutradharSession(
        makeMockAuth({
          type: "oauth",
          access: "eyJhbGciOiJSUzI1NiJ9.eyJ1aWQiOiJ1MSJ9.sig123",
          refresh: "refresh-tok",
          expires: Date.now() + 3_600_000,
          accountId: "user_123",
        } as Auth.Info),
      ),
    )
    expect(valid).not.toBeNull()
    expect(valid?.uid).toBe("user_123")
    expect(valid?.idToken).toBe("eyJhbGciOiJSUzI1NiJ9.eyJ1aWQiOiJ1MSJ9.sig123")
  })
})
