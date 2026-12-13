import { describe, expect, test } from "bun:test"
import { isValidSutradharIdToken } from "./sutradhar-cloud-sync"

describe("Sutradhar Auth Token Guard", () => {
  test("rejects missing, dummy, bridge, and malformed tokens", () => {
    expect(isValidSutradharIdToken(undefined)).toBe(false)
    expect(isValidSutradharIdToken(null)).toBe(false)
    expect(isValidSutradharIdToken("")).toBe(false)
    expect(isValidSutradharIdToken("sutradhar-managed")).toBe(false)
    expect(isValidSutradharIdToken("sutradhar")).toBe(false)
    expect(isValidSutradharIdToken("sutradhar_google_bridge_google_test_12345")).toBe(false)
    expect(isValidSutradharIdToken("not-a-jwt")).toBe(false)
    expect(isValidSutradharIdToken("only.two")).toBe(false)
    expect(isValidSutradharIdToken("empty..segment")).toBe(false)
  })

  test("accepts structurally valid 3-part Firebase JWTs", () => {
    expect(isValidSutradharIdToken("eyJhbGciOiJSUzI1NiJ9.eyJ1aWQiOiIxMjMifQ.c2lnbmF0dXJl")).toBe(true)
  })
})
