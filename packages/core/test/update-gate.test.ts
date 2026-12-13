import { afterEach, describe, expect, test } from "bun:test"
import { appUpdateRequiredMessage, getAppUpdateRequired, setAppUpdateRequired } from "../src/update-gate"

describe("update-gate", () => {
  afterEach(() => {
    setAppUpdateRequired(false)
    delete process.env.SUTRADHAR_UPDATE_REQUIRED
    delete process.env.SUTRADHAR_UPDATE_VERSION
  })

  test("defaults to not required and tracks runtime override", () => {
    expect(getAppUpdateRequired()).toEqual({ required: false })
    setAppUpdateRequired(true, "2.1.0")
    expect(getAppUpdateRequired()).toEqual({ required: true, version: "2.1.0" })
    expect(appUpdateRequiredMessage("2.1.0")).toContain("v2.1.0")

    setAppUpdateRequired(false)
    expect(getAppUpdateRequired()).toEqual({ required: false, version: undefined })
  })
})
