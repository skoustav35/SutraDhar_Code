import { describe, expect, test } from "bun:test"
import { Effect, Stream } from "effect"
import type { LLMEvent } from "@sutradhar/llm"
import {
  computePouchIntervalMs,
  estimatePouchTokens,
  getVirtualPouchConfig,
  getVirtualPouchSnapshot,
  pipeThroughVirtualPouch,
  resetVirtualPouchState,
  sliceIntoPouchTokens,
  updateVirtualPouchConfig,
} from "./virtual-stream-middleman"

describe("VirtualStreamMiddleman (Virtual Pouch)", () => {
  test("defaults to 25-30 TPS virtual pouch mode", () => {
    resetVirtualPouchState()
    const cfg = getVirtualPouchConfig()
    expect(cfg.enabled).toBe(true)
    expect(cfg.mode).toBe("pouch_25_30")
    expect(cfg.minTps).toBe(25)
    expect(cfg.maxTps).toBe(30)
    expect(cfg.targetTps).toBeGreaterThanOrEqual(25)
    expect(cfg.targetTps).toBeLessThanOrEqual(30)
    expect(cfg.strictTurnBarrier).toBe(true)
  })

  test("computePouchIntervalMs keeps pacing locked inside 25-30 TPS window", () => {
    const cfg = { minTps: 25, maxTps: 30, targetTps: 27.5 }
    for (let i = 0; i < 40; i++) {
      const ms = computePouchIntervalMs(cfg, i)
      // 30 TPS = 33.33ms -> 33ms, 25 TPS = 40ms
      expect(ms).toBeGreaterThanOrEqual(33)
      expect(ms).toBeLessThanOrEqual(40)
    }
  })

  test("sliceIntoPouchTokens preserves exact text and unicode characters", () => {
    const input = "Hello world! 🚀 Virtual streaming pouch keeps 25-30 TPS steady."
    const chunks = sliceIntoPouchTokens(input, 4)
    expect(chunks.length).toBeGreaterThan(8)
    expect(chunks.join("")).toBe(input)
    expect(estimatePouchTokens(input, 4)).toBe(Math.ceil(input.length / 4))
  })

  test("stores upstream API output in virtual pouch and drains strictly before tool calls and turn completion", async () => {
    resetVirtualPouchState()
    const sleeps: number[] = []

    const upstreamEvents: LLMEvent[] = [
      { type: "step-start", index: 0 },
      { type: "text-start", id: "t1" },
      { type: "text-delta", id: "t1", text: "Analyzing workspace architecture carefully before calling tools." },
      { type: "text-end", id: "t1" },
      { type: "tool-call", id: "call-1", name: "deep_wiki", input: { action: "overview" } },
      {
        type: "tool-result",
        id: "call-1",
        name: "deep_wiki",
        result: { type: "text", value: "Indexed 42 modules." },
      },
      { type: "text-start", id: "t2" },
      { type: "text-delta", id: "t2", text: "Done indexing!" },
      { type: "text-end", id: "t2" },
      { type: "finish", reason: "stop" },
    ]

    const drained = await Effect.runPromise(
      pipeThroughVirtualPouch(Stream.fromIterable(upstreamEvents), {
        sessionID: "ses_pouch_test",
        sleepFn: (ms) =>
          Effect.sync(() => {
            sleeps.push(ms)
          }),
      }).pipe(Stream.runCollect),
    )

    const events = Array.from(drained)
    const toolCallIdx = events.findIndex((e) => e.type === "tool-call")
    const toolResultIdx = events.findIndex((e) => e.type === "tool-result")
    const finishIdx = events.findIndex((e) => e.type === "finish")

    expect(toolCallIdx).toBeGreaterThan(2)
    expect(toolResultIdx).toBeGreaterThan(toolCallIdx)
    expect(finishIdx).toBe(events.length - 1)

    // Reconstruct text before tool-call and after tool-result
    const preToolText = events
      .slice(0, toolCallIdx)
      .filter((e): e is Extract<LLMEvent, { type: "text-delta" }> => e.type === "text-delta")
      .map((e) => e.text)
      .join("")
    const postToolText = events
      .slice(toolResultIdx + 1)
      .filter((e): e is Extract<LLMEvent, { type: "text-delta" }> => e.type === "text-delta")
      .map((e) => e.text)
      .join("")

    expect(preToolText).toBe("Analyzing workspace architecture carefully before calling tools.")
    expect(postToolText).toBe("Done indexing!")
    expect(sleeps.length).toBeGreaterThan(5)
    expect(sleeps.every((ms) => ms >= 33 && ms <= 40)).toBe(true)

    const snapshot = getVirtualPouchSnapshot("ses_pouch_test")
    expect(snapshot.totalTurnsPaced).toBe(1)
    expect(snapshot.sessions[0]?.phase).toBe("completed")
    expect(snapshot.sessions[0]?.bufferedTokens).toBe(0)
    expect(snapshot.sessions[0]?.emittedTokens).toBeGreaterThan(0)
  })

  test("supports live config updates and bypass mode", async () => {
    resetVirtualPouchState()
    const updated = updateVirtualPouchConfig({ mode: "bypass", enabled: false })
    expect(updated.mode).toBe("bypass")
    expect(updated.enabled).toBe(false)

    const sleeps: number[] = []
    const out = await Effect.runPromise(
      pipeThroughVirtualPouch(
        Stream.fromIterable<LLMEvent>([{ type: "text-delta", id: "t1", text: "Instant bypass chunk" }]),
        {
          sessionID: "ses_bypass",
          sleepFn: (ms) =>
            Effect.sync(() => {
              sleeps.push(ms)
            }),
        },
      ).pipe(Stream.runCollect),
    )

    expect(Array.from(out).length).toBe(1)
    expect(sleeps.length).toBe(0)
  })

  test("enforceLocked forces 25-30 TPS slow pacing for free users even when bypass is configured", async () => {
    resetVirtualPouchState()
    updateVirtualPouchConfig({ mode: "bypass", enabled: false, minTps: 60, maxTps: 60, targetTps: 60 })

    const sleeps: number[] = []
    const out = await Effect.runPromise(
      pipeThroughVirtualPouch(
        Stream.fromIterable<LLMEvent>([
          { type: "step-start", index: 0 },
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", text: "Free users always receive steady slow paced responses." },
          { type: "text-end", id: "t1" },
          { type: "finish", reason: "stop" },
        ]),
        {
          sessionID: "ses_free_locked",
          enforceLocked: true,
          sleepFn: (ms) =>
            Effect.sync(() => {
              sleeps.push(ms)
            }),
        },
      ).pipe(Stream.runCollect),
    )

    const text = Array.from(out)
      .filter((e): e is Extract<LLMEvent, { type: "text-delta" }> => e.type === "text-delta")
      .map((e) => e.text)
      .join("")
    expect(text).toBe("Free users always receive steady slow paced responses.")
    expect(sleeps.length).toBeGreaterThan(5)
    expect(sleeps.every((ms) => ms >= 33 && ms <= 40)).toBe(true)
  })

  test("forceBypass (Admin Fast Mode) bypasses Virtual Pouch completely even when enforceLocked is true", async () => {
    resetVirtualPouchState()

    const sleeps: number[] = []
    const out = await Effect.runPromise(
      pipeThroughVirtualPouch(
        Stream.fromIterable<LLMEvent>([
          { type: "step-start", index: 0 },
          { type: "text-start", id: "t1" },
          { type: "text-delta", id: "t1", text: "Admin Fast Mode bypasses virtual pouch even on Free tier." },
          { type: "text-end", id: "t1" },
          { type: "finish", reason: "stop" },
        ]),
        {
          sessionID: "ses_fast_mode_free",
          enforceLocked: true,
          forceBypass: true,
          sleepFn: (ms) =>
            Effect.sync(() => {
              sleeps.push(ms)
            }),
        },
      ).pipe(Stream.runCollect),
    )

    const text = Array.from(out)
      .filter((e): e is Extract<LLMEvent, { type: "text-delta" }> => e.type === "text-delta")
      .map((e) => e.text)
      .join("")
    expect(text).toBe("Admin Fast Mode bypasses virtual pouch even on Free tier.")
    expect(sleeps.length).toBe(0)
  })
})
