import { describe, expect, test } from "bun:test"
import { isAppUpdateRequired } from "./updater"

describe("isAppUpdateRequired", () => {
  test("returns true only when an update was found or is installing", () => {
    expect(isAppUpdateRequired(undefined)).toBe(false)
    expect(isAppUpdateRequired({ status: "disabled" })).toBe(false)
    expect(isAppUpdateRequired({ status: "idle" })).toBe(false)
    expect(isAppUpdateRequired({ status: "checking" })).toBe(false)
    expect(isAppUpdateRequired({ status: "up-to-date" })).toBe(false)
    expect(isAppUpdateRequired({ status: "error", message: "network" })).toBe(false)
    expect(isAppUpdateRequired({ status: "downloading", version: "1.2.0", percent: 50 })).toBe(true)
    expect(isAppUpdateRequired({ status: "ready", version: "1.2.0" })).toBe(true)
    expect(isAppUpdateRequired({ status: "installing", version: "1.2.0" })).toBe(true)
  })
})
