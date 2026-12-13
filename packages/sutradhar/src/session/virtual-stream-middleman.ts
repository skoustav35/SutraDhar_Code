import { Cause, Effect, Fiber, Queue, Stream } from "effect"
import type { HarnessStreamPacing } from "@sutradhar/core/harness"
import type { LLMEvent } from "@sutradhar/llm"

export type VirtualPouchMode = "pouch_25_30" | "custom" | "bypass"

export type VirtualPouchPhase =
  | "idle"
  | "ingesting"
  | "draining"
  | "awaiting_tools"
  | "completed"
  | "interrupted"

export interface VirtualPouchConfig {
  enabled: boolean
  mode: VirtualPouchMode
  minTps: number
  maxTps: number
  targetTps: number
  charsPerToken: number
  strictTurnBarrier: boolean
}

export interface VirtualPouchSessionMetrics {
  sessionID: string
  phase: VirtualPouchPhase
  turnNumber: number
  ingestedTokens: number
  bufferedTokens: number
  emittedTokens: number
  currentTps: number
  targetTps: number
  upstreamDone: boolean
  activeToolCalls: number
  startedAt: number
  updatedAt: number
}

export interface VirtualPouchSnapshot {
  config: VirtualPouchConfig
  sessions: VirtualPouchSessionMetrics[]
  totalTurnsPaced: number
  totalTokensStreamed: number
  averageTps: number
}

export const FREE_ENFORCED_POUCH_CONFIG: Readonly<VirtualPouchConfig> = {
  enabled: true,
  mode: "pouch_25_30",
  minTps: 25,
  maxTps: 30,
  targetTps: 27.5,
  charsPerToken: 4,
  strictTurnBarrier: true,
}

const DEFAULT_CONFIG: VirtualPouchConfig = { ...FREE_ENFORCED_POUCH_CONFIG }

let activeConfig: VirtualPouchConfig = { ...DEFAULT_CONFIG }
const sessionMetrics = new Map<string, VirtualPouchSessionMetrics>()
const sessionTurnCounter = new Map<string, number>()
let totalTurnsPaced = 0
let totalTokensStreamed = 0
let totalStreamDurationMs = 0

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function getVirtualPouchConfig(): VirtualPouchConfig {
  return { ...activeConfig }
}

export function updateVirtualPouchConfig(patch: Partial<VirtualPouchConfig>): VirtualPouchConfig {
  const minTps = clamp(Number.isFinite(patch.minTps) ? patch.minTps! : activeConfig.minTps, 5, 120)
  const maxTps = clamp(Number.isFinite(patch.maxTps) ? patch.maxTps! : activeConfig.maxTps, minTps, 180)
  const rawTarget = Number.isFinite(patch.targetTps) ? patch.targetTps! : activeConfig.targetTps
  const targetTps = clamp(rawTarget, minTps, maxTps)
  const charsPerToken = clamp(
    Number.isFinite(patch.charsPerToken) ? Math.round(patch.charsPerToken!) : activeConfig.charsPerToken,
    2,
    8,
  )
  const mode: VirtualPouchMode =
    patch.mode === "bypass" || patch.mode === "custom" || patch.mode === "pouch_25_30"
      ? patch.mode
      : activeConfig.mode

  activeConfig = {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : activeConfig.enabled,
    mode,
    minTps,
    maxTps,
    targetTps,
    charsPerToken,
    strictTurnBarrier:
      typeof patch.strictTurnBarrier === "boolean" ? patch.strictTurnBarrier : activeConfig.strictTurnBarrier,
  }
  return getVirtualPouchConfig()
}

export function resetVirtualPouchState(): void {
  activeConfig = { ...DEFAULT_CONFIG }
  sessionMetrics.clear()
  sessionTurnCounter.clear()
  totalTurnsPaced = 0
  totalTokensStreamed = 0
  totalStreamDurationMs = 0
}

export function getVirtualPouchSnapshot(sessionID?: string): VirtualPouchSnapshot {
  const now = Date.now()
  // Prune stale completed sessions older than 2 minutes so memory stays tiny
  for (const [id, metrics] of sessionMetrics.entries()) {
    if ((metrics.phase === "completed" || metrics.phase === "interrupted") && now - metrics.updatedAt > 120_000) {
      sessionMetrics.delete(id)
    }
  }
  const sessions = sessionID
    ? [...sessionMetrics.values()].filter((s) => s.sessionID === sessionID)
    : [...sessionMetrics.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 12)
  const averageTps =
    totalStreamDurationMs > 0 ? Number(((totalTokensStreamed / totalStreamDurationMs) * 1000).toFixed(1)) : activeConfig.targetTps

  return {
    config: getVirtualPouchConfig(),
    sessions,
    totalTurnsPaced,
    totalTokensStreamed,
    averageTps,
  }
}

/**
 * Estimates BPE token count for a text slice (minimum 1 for non-empty strings).
 */
export function estimatePouchTokens(text: string, charsPerToken = 4): number {
  if (!text) return 0
  return Math.max(1, Math.ceil(text.length / Math.max(2, charsPerToken)))
}

/**
 * Slices a raw bursty provider delta into token-sized units (~4 chars / token)
 * while respecting Unicode code points (never splitting surrogate pairs/emojis)
 * and preferring clean whitespace/punctuation boundaries when nearby.
 */
export function sliceIntoPouchTokens(text: string, charsPerToken = 4): string[] {
  if (!text) return []
  const chars = Array.from(text)
  const size = Math.max(2, Math.round(charsPerToken))
  if (chars.length <= size) return [text]

  const result: string[] = []
  let i = 0
  while (i < chars.length) {
    let end = Math.min(i + size, chars.length)
    // Prefer ending right after a whitespace or punctuation boundary within +2 chars
    if (end < chars.length) {
      for (let probe = end; probe <= Math.min(end + 2, chars.length - 1); probe++) {
        if (/[\s.,;:!?()[\]{}]/.test(chars[probe]!)) {
          end = probe + 1
          break
        }
      }
    }
    result.push(chars.slice(i, end).join(""))
    i = end
  }
  return result
}

/**
 * Computes the per-token sleep interval in milliseconds locked inside [minTps, maxTps]
 * (default 25–30 TPS => 33.3ms–40.0ms per token), with subtle organic cadence variation.
 */
export function computePouchIntervalMs(
  config: Pick<VirtualPouchConfig, "minTps" | "maxTps" | "targetTps">,
  stepIndex: number,
  harnessPacing?: HarnessStreamPacing,
): number {
  const minTps = clamp(config.minTps, 5, 120)
  const maxTps = clamp(config.maxTps, minTps, 180)
  const targetTps = clamp(config.targetTps, minTps, maxTps)

  // Deterministic gentle wave inside [minTps, maxTps] for fluid, natural reading cadence
  const halfBand = (maxTps - minTps) * 0.42
  const wave = Math.sin(stepIndex * 0.85) * halfBand
  const effectiveTps = clamp(targetTps + wave, minTps, maxTps)
  const pouchMs = 1000 / effectiveTps

  // If a harness explicitly asks for even slower pacing (e.g., free-tier steady scroll),
  // respect whichever cadence is steadier/slower while keeping full Virtual Pouch buffering.
  if (harnessPacing?.enabled && harnessPacing.intervalMs > 0 && harnessPacing.chunkSize > 0) {
    const harnessMsPerToken = (harnessPacing.intervalMs / harnessPacing.chunkSize) * 4
    return Math.round(Math.max(pouchMs, clamp(harnessMsPerToken, 16, 140)))
  }

  return Math.round(pouchMs)
}

type PouchQueueItem<E> =
  | { readonly kind: "event"; readonly event: LLMEvent; readonly tokens: number }
  | { readonly kind: "end" }
  | { readonly kind: "fail"; readonly cause: Cause.Cause<E> }

export interface VirtualPouchOptions {
  sessionID: string
  harnessPacing?: HarnessStreamPacing
  configOverride?: Partial<VirtualPouchConfig>
  /** When true (Free-tier users), locks Virtual Pouch ON at steady slow cadence regardless of local config. */
  enforceLocked?: boolean
  /** When true (Admin Fast Mode), bypasses Virtual Pouch completely even when enforceLocked is true. */
  forceBypass?: boolean
  /** Optional custom sleep function for deterministic fast unit testing. */
  sleepFn?: (ms: number) => Effect.Effect<void>
}

/**
 * Full-Suite Virtual Streaming Middleman ("Virtual Pouch").
 *
 * Workflow per API turn:
 * 1. Upstream provider API stream is ingested eagerly into an in-memory Virtual Pouch
 *    by a background fiber so provider HTTP connections finish cleanly without stalls.
 * 2. Events are drained from the Virtual Pouch in strict FIFO causal order:
 *    - Text & reasoning deltas are sliced to token boundaries and paced at 25–30 TPS.
 *    - All output prior to any tool-call is fully streamed before tool handoff.
 *    - All tool-call / tool-result events and trailing outputs are completely drained
 *      before the turn stream ends and allows the next API call in the loop.
 */
export function pipeThroughVirtualPouch<E>(
  upstream: Stream.Stream<LLMEvent, E>,
  options: VirtualPouchOptions,
): Stream.Stream<LLMEvent, E> {
  if (options.forceBypass) {
    return upstream
  }

  const cfg: VirtualPouchConfig = options.enforceLocked
    ? { ...FREE_ENFORCED_POUCH_CONFIG }
    : {
        ...activeConfig,
        ...(options.configOverride ?? {}),
      }

  if (!options.enforceLocked && (!cfg.enabled || cfg.mode === "bypass")) {
    return upstream
  }

  const sleep = options.sleepFn ?? ((ms: number) => Effect.sleep(`${ms} millis`))

  return Stream.unwrap(
    Effect.gen(function* () {
      const turnNumber = (sessionTurnCounter.get(options.sessionID) ?? 0) + 1
      sessionTurnCounter.set(options.sessionID, turnNumber)

      const now = Date.now()
      const metrics: VirtualPouchSessionMetrics = {
        sessionID: options.sessionID,
        phase: "ingesting",
        turnNumber,
        ingestedTokens: 0,
        bufferedTokens: 0,
        emittedTokens: 0,
        currentTps: cfg.targetTps,
        targetTps: cfg.targetTps,
        upstreamDone: false,
        activeToolCalls: 0,
        startedAt: now,
        updatedAt: now,
      }
      sessionMetrics.set(options.sessionID, metrics)

      const pouch = yield* Queue.unbounded<PouchQueueItem<E>>()

      // Producer fiber: eagerly ingests the upstream API response into the Virtual Pouch
      const producer = yield* upstream.pipe(
        Stream.runForEach((event) =>
          Effect.gen(function* () {
            const tokens =
              event.type === "text-delta" || event.type === "reasoning-delta"
                ? estimatePouchTokens(event.text, cfg.charsPerToken)
                : 0
            if (tokens > 0) {
              metrics.ingestedTokens += tokens
              metrics.bufferedTokens += tokens
            }
            metrics.updatedAt = Date.now()
            yield* Queue.offer(pouch, { kind: "event", event, tokens })
          }),
        ),
        Effect.andThen(
          Effect.sync(() => {
            metrics.upstreamDone = true
            metrics.updatedAt = Date.now()
          }),
        ),
        Effect.andThen(Queue.offer(pouch, { kind: "end" })),
        Effect.catchCause((cause) =>
          Effect.gen(function* () {
            metrics.upstreamDone = true
            metrics.updatedAt = Date.now()
            yield* Queue.offer(pouch, { kind: "fail", cause })
          }),
        ),
        Effect.forkChild,
      )

      let stepIndex = 0
      let drainStartMs = 0
      let drainedTokensInWindow = 0

      // Consumer stream: drains the Virtual Pouch sequentially at 25-30 TPS
      const drainStream: Stream.Stream<LLMEvent, E> = Stream.fromQueue(pouch).pipe(
        Stream.takeUntil((item) => item.kind === "end" || item.kind === "fail"),
        Stream.mapEffect((item) =>
          Effect.gen(function* () {
            if (item.kind === "fail") {
              return yield* Effect.failCause(item.cause)
            }
            if (item.kind === "end") {
              return [] as LLMEvent[]
            }

            const event = item.event

            if (event.type === "tool-call") {
              metrics.activeToolCalls += 1
              metrics.phase = "awaiting_tools"
              metrics.updatedAt = Date.now()
              return [event]
            }

            if (event.type === "tool-result" || event.type === "tool-error") {
              metrics.activeToolCalls = Math.max(0, metrics.activeToolCalls - 1)
              metrics.phase = metrics.activeToolCalls > 0 ? "awaiting_tools" : "draining"
              metrics.updatedAt = Date.now()
              return [event]
            }

            if (event.type === "text-delta" || event.type === "reasoning-delta") {
              const pieces = sliceIntoPouchTokens(event.text, cfg.charsPerToken)
              if (pieces.length === 0) return [] as LLMEvent[]
              return pieces.map((piece) => ({ ...event, text: piece }))
            }

            return [event]
          }),
        ),
        Stream.flatMap((events) => Stream.fromIterable(events)),
        Stream.mapEffect((event) =>
          Effect.gen(function* () {
            if (event.type === "text-delta" || event.type === "reasoning-delta") {
              if (drainStartMs === 0) drainStartMs = Date.now()
              metrics.phase = "draining"
              const delayMs = computePouchIntervalMs(cfg, stepIndex++, options.harnessPacing)
              if (delayMs > 0) {
                yield* sleep(delayMs)
              }
              const pieceTokens = estimatePouchTokens(event.text, cfg.charsPerToken)
              metrics.emittedTokens += pieceTokens
              metrics.bufferedTokens = Math.max(0, metrics.bufferedTokens - pieceTokens)
              drainedTokensInWindow += pieceTokens
              const elapsedMs = Math.max(1, Date.now() - drainStartMs)
              metrics.currentTps = Number(
                clamp((drainedTokensInWindow / elapsedMs) * 1000, cfg.minTps * 0.8, cfg.maxTps * 1.15).toFixed(1),
              )
              metrics.updatedAt = Date.now()
            }
            return event
          }),
        ),
        Stream.ensuring(
          Effect.gen(function* () {
            yield* Fiber.interrupt(producer).pipe(Effect.ignore)
            yield* Queue.shutdown(pouch).pipe(Effect.ignore)
            const finishedAt = Date.now()
            const elapsed = drainStartMs > 0 ? Math.max(1, finishedAt - drainStartMs) : 0
            totalTurnsPaced += 1
            totalTokensStreamed += metrics.emittedTokens
            totalStreamDurationMs += elapsed
            metrics.bufferedTokens = 0
            metrics.activeToolCalls = 0
            metrics.phase = metrics.upstreamDone ? "completed" : "interrupted"
            metrics.updatedAt = finishedAt
          }),
        ),
      )

      return drainStream
    }),
  )
}
