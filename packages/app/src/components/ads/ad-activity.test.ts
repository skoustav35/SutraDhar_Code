import { afterEach, describe, expect, test } from "bun:test"
import {
  advanceActiveRotationClock,
  DEFAULT_AD_ROTATION_INTERVAL_MS,
  isAdActivityActiveNow,
  notifyAdUserTyping,
  resetAdActivityStateForTests,
  setAdAgentWorking,
  setAdSessionWorking,
  subscribeAdActivityStart,
} from "./ad-activity"

afterEach(() => {
  resetAdActivityStateForTests()
})

describe("ad-activity 1-minute rotation engine", () => {
  test("freezes timer while idle and rotates strictly at 60 active seconds", () => {
    let elapsed = 0
    let rotations = 0

    // 30s idle -> zero progress
    for (let i = 0; i < 30; i++) {
      const step = advanceActiveRotationClock({
        intervalMs: DEFAULT_AD_ROTATION_INTERVAL_MS,
        stepMs: 1_000,
        isVisible: true,
        isActive: false,
        elapsedMs: elapsed,
      })
      elapsed = step.nextElapsedMs
      if (step.shouldRotate) rotations++
    }
    expect(elapsed).toBe(0)
    expect(rotations).toBe(0)

    // 59s active -> not yet rotated
    for (let i = 0; i < 59; i++) {
      const step = advanceActiveRotationClock({
        intervalMs: DEFAULT_AD_ROTATION_INTERVAL_MS,
        stepMs: 1_000,
        isVisible: true,
        isActive: true,
        elapsedMs: elapsed,
      })
      elapsed = step.nextElapsedMs
      if (step.shouldRotate) rotations++
    }
    expect(elapsed).toBe(59_000)
    expect(rotations).toBe(0)

    // 60th active second -> rotates and resets to 0
    const sixtieth = advanceActiveRotationClock({
      intervalMs: DEFAULT_AD_ROTATION_INTERVAL_MS,
      stepMs: 1_000,
      isVisible: true,
      isActive: true,
      elapsedMs: elapsed,
    })
    expect(sixtieth.shouldRotate).toBe(true)
    expect(sixtieth.nextElapsedMs).toBe(0)
  })

  test("activates on user typing or any working session and notifies subscribers on activity start", () => {
    let starts = 0
    const unsub = subscribeAdActivityStart(() => {
      starts++
    })

    expect(isAdActivityActiveNow(100_000)).toBe(false)

    notifyAdUserTyping(100_000)
    expect(isAdActivityActiveNow(105_000)).toBe(true)
    expect(isAdActivityActiveNow(120_000)).toBe(false)
    expect(starts).toBe(1)

    setAdSessionWorking("ses_1", true)
    expect(isAdActivityActiveNow(120_000)).toBe(true)
    expect(starts).toBe(2)

    setAdSessionWorking("ses_2", true)
    setAdSessionWorking("ses_1", false)
    expect(isAdActivityActiveNow(120_000)).toBe(true)

    setAdSessionWorking("ses_2", false)
    expect(isAdActivityActiveNow(120_000)).toBe(false)

    setAdAgentWorking(true)
    expect(isAdActivityActiveNow(120_000)).toBe(true)
    unsub()
  })
})
