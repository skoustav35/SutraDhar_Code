/**
 * Free Harness Input-Minimization, RAG-Only History & Buttery Stream Pacing Helpers
 *
 * Keeps input tokens ultra-low on Free-tier models by offloading earlier session turns
 * and prior chats to RAG tools (`chat_rag_search` / `chat_rag_read`), trimming bulky
 * inline tool dumps, and chunking stream deltas safely (preserving UTF-16 surrogate pairs).
 */

export interface CompactableModelMessage {
  readonly role: string
  readonly content: unknown
  readonly [key: string]: unknown
}

export interface FreeHistoryCompactionResult<T extends CompactableModelMessage> {
  readonly messages: T[]
  readonly archivedCount: number
  readonly estimatedCharsSaved: number
}

const MAX_INLINE_TOOL_RESULT_CHARS = 4_800
const PRUNE_HEAD_CODEPOINTS = 3_200
const PRUNE_TAIL_CODEPOINTS = 1_400
const DSH_PRUNE_MARKER = "\n\n[... tool result middle pruned ...]\n\n"
const MAX_COMPACT_SYSTEM_PART_CHARS = 16_000
const DEFAULT_REPEAT_THRESHOLDS = [3, 5, 8] as const
const DEFAULT_ARGS_PREVIEW_CHARS = 500

const REPEAT_EXCLUDED_TOOLS = new Set([
  "todowrite",
  "todo_write",
  "memory_recall",
  "memory_observe_user",
  "memory_record_mistake",
  "memory_record_upgrade",
  "sutradhar_identity",
])

const REPEAT_RESET_TOOLS = new Set([
  "task",
  "question",
  "computer_wait",
  "browser_wait",
  "wait_agent",
])

const GENTLE_REPEAT_REMINDER =
  "You are repeating the exact same tool call with identical arguments. " +
  "Carefully analyze the previous result before calling again: if the task is " +
  "not complete, try a different approach or different arguments instead of " +
  "repeating the call."

/** Priority prefix order modeled on DeepSeek Harness (`@deepseek-ai/dsh-system-prompt`) for KV-cache stability. */
export const DSH_CORE_TOOL_ORDER: readonly string[] = Object.freeze([
  "todowrite",
  "read",
  "edit",
  "apply_patch",
  "write",
  "glob",
  "grep",
  "bash",
  "task",
  "webfetch",
  "websearch",
  "tool_search",
  "chat_rag_search",
  "chat_rag_read",
  "memory_recall",
  "skill",
])

function estimateMessageChars(msg: CompactableModelMessage): number {
  if (typeof msg.content === "string") return msg.content.length
  try {
    return JSON.stringify(msg.content)?.length ?? 0
  } catch {
    return 0
  }
}

/**
 * DeepSeek Harness code-point-safe middle pruning (`@deepseek-ai/dsh-compaction-tool-result-pruner`).
 * Preserves head context + trailing summaries/exit codes without splitting UTF-16 surrogate pairs.
 */
export function pruneToolTextMiddle(
  text: string,
  maxCodePoints = MAX_INLINE_TOOL_RESULT_CHARS,
  headCodePoints = PRUNE_HEAD_CODEPOINTS,
  tailCodePoints = PRUNE_TAIL_CODEPOINTS,
): string {
  const points = Array.from(text)
  if (points.length <= maxCodePoints) return text
  const safeHead = Math.max(0, Math.min(headCodePoints, points.length))
  const safeTail = Math.max(0, Math.min(tailCodePoints, points.length - safeHead))
  const omitted = points.length - safeHead - safeTail
  if (omitted <= 0) return text
  const head = points.slice(0, safeHead).join("")
  const tail = safeTail > 0 ? points.slice(points.length - safeTail).join("") : ""
  return `${head}${DSH_PRUNE_MARKER}[omitted ${omitted} code points; re-read exact line range if needed]\n${tail}`
}

function trimOversizedToolContent(content: unknown): unknown {
  if (typeof content === "string") {
    return pruneToolTextMiddle(content)
  }
  if (!Array.isArray(content)) return content
  return content.map((part) => {
    if (!part || typeof part !== "object") return part
    const rec = part as Record<string, unknown>
    if (rec.type === "tool-result") {
      const output = rec.output as Record<string, unknown> | undefined
      if (output && typeof output === "object") {
        if (typeof output.value === "string") {
          const next = pruneToolTextMiddle(output.value)
          if (next !== output.value) {
            return { ...rec, output: { ...output, value: next } }
          }
        }
        if (output.type === "content" && Array.isArray(output.value)) {
          let changed = false
          const nextItems = output.value.map((item) => {
            if (!item || typeof item !== "object") return item
            const block = item as Record<string, unknown>
            if (block.type === "text" && typeof block.text === "string") {
              const pruned = pruneToolTextMiddle(block.text)
              if (pruned !== block.text) {
                changed = true
                return { ...block, text: pruned }
              }
            }
            return item
          })
          if (changed) {
            return { ...rec, output: { ...output, value: nextItems } }
          }
        }
      }
      if (typeof rec.result === "string") {
        const next = pruneToolTextMiddle(rec.result)
        if (next !== rec.result) {
          return { ...rec, result: next }
        }
      }
    }
    return part
  })
}

/**
 * Offloads all messages prior to the current active user turn to RAG storage so:
 * 1. Input tokens remain ultra-low (maximizing output:input token ratio).
 * 2. The Free harness model must actively call `chat_rag_search` / `chat_rag_read`
 *    to retrieve earlier messages from this session or previous sessions.
 * 3. In-flight tool calls and tool results after the latest user message stay intact.
 */
export function compactFreeHarnessMessages<T extends CompactableModelMessage>(
  messages: readonly T[],
  sessionID: string,
  maxDirectPriorTurns = 2,
  minDirectPriorMessages = maxDirectPriorTurns > 0 ? 2 : 0,
): FreeHistoryCompactionResult<T> {
  if (messages.length <= 1) {
    return { messages: [...messages], archivedCount: 0, estimatedCharsSaved: 0 }
  }

  // Locate the start index of the active user turn (plus optional prior turns if configured)
  const userIndices: number[] = []
  for (let i = 0; i < messages.length; i++) {
    if (messages[i]?.role === "user") userIndices.push(i)
  }

  if (userIndices.length === 0) {
    return { messages: [...messages], archivedCount: 0, estimatedCharsSaved: 0 }
  }

  const keepTurnCount = Math.max(1, 1 + Math.max(0, Math.trunc(maxDirectPriorTurns)))
  const turnStartIndex =
    userIndices.length > keepTurnCount ? userIndices[userIndices.length - keepTurnCount]! : userIndices[0]!
  const activeTurnStart = userIndices[userIndices.length - 1]!
  const minPriorStart =
    minDirectPriorMessages > 0
      ? Math.max(0, activeTurnStart - Math.max(0, Math.trunc(minDirectPriorMessages)))
      : turnStartIndex
  const startIndex = Math.min(turnStartIndex, minPriorStart)

  if (startIndex <= 0) {
    // Still trim huge tool results inside the current active loop to keep input tokens lean
    const trimmedActive = messages.map((msg, idx) =>
      idx < messages.length - 1 && msg.role === "tool"
        ? ({ ...msg, content: trimOversizedToolContent(msg.content) } as T)
        : msg,
    )
    return { messages: trimmedActive, archivedCount: 0, estimatedCharsSaved: 0 }
  }

  const archived = messages.slice(0, startIndex)
  const active = messages.slice(startIndex).map((msg, idx, arr) =>
    idx < arr.length - 1 && msg.role === "tool"
      ? ({ ...msg, content: trimOversizedToolContent(msg.content) } as T)
      : msg,
  )

  const archivedChars = archived.reduce((sum, m) => sum + estimateMessageChars(m), 0)
  const pointer = {
    role: "user",
    content: `[RAG HISTORY] ${archived.length} earlier messages in session "${sessionID}" (before the most recent turns) and all prior chats are omitted from direct input to minimize context. Use chat_rag_search(query, sessionId="${sessionID}") or chat_rag_read(sessionId="${sessionID}") and memory_recall() whenever you need earlier chat context or user history.`,
  } as unknown as T

  return {
    messages: [pointer, ...active],
    archivedCount: archived.length,
    estimatedCharsSaved: Math.max(0, archivedChars - estimateMessageChars(pointer)),
  }
}

/**
 * Compacts verbose system prompt blocks on the Free harness so pre-digested workspace
 * memory dumps don't bloat input tokens — the model retrieves insights via tools/RAG instead.
 */
export function compactFreeSystemParts(parts: readonly string[], sessionID: string): string[] {
  const compacted: string[] = []
  for (const raw of parts) {
    const trimmed = raw?.trim()
    if (!trimmed) continue
    // Strip pre-injected memory dumps so Free model works via memory_recall & chat_rag_*
    const withoutMemoryDump = trimmed
      .replace(/<sutradhar_memory_context>[\s\S]*?<\/sutradhar_memory_context>/gi, "")
      .replace(/# Sutradhar Local User Profile[\s\S]*?(?=\n<|\n#|$)/gi, "")
      .trim()
    if (!withoutMemoryDump) continue
    if (withoutMemoryDump.length > MAX_COMPACT_SYSTEM_PART_CHARS) {
      compacted.push(
        `${withoutMemoryDump.slice(0, MAX_COMPACT_SYSTEM_PART_CHARS)}\n[Use tool_search / skill / read / grep / glob / chat_rag_search(sessionId="${sessionID}") to inspect full details on demand.]`,
      )
    } else {
      compacted.push(withoutMemoryDump)
    }
  }
  return compacted
}

/**
 * Splits a streaming text/reasoning delta into UTF-16-safe micro-chunks
 * (never splitting surrogate pairs / emojis) for velvety slow paced streaming.
 */
export function sliceStreamForPacing(text: string, chunkSize: number): string[] {
  if (!text) return []
  const size = Math.max(1, Math.trunc(chunkSize))
  if (text.length <= size) return [text]
  const codePoints = Array.from(text)
  const out: string[] = []
  for (let i = 0; i < codePoints.length; i += size) {
    out.push(codePoints.slice(i, i + size).join(""))
  }
  return out
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJsonValue)
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortJsonValue(record[key])
    }
    return sorted
  }
  return value
}

/** Canonicalizes tool arguments with deep key-sorting (`@deepseek-ai/dsh-repeat-tool-reminder`). */
export function canonicalizeToolArguments(args: unknown): string {
  if (typeof args === "string") {
    try {
      return JSON.stringify(sortJsonValue(JSON.parse(args)))
    } catch {
      return args
    }
  }
  try {
    return JSON.stringify(sortJsonValue(args ?? {})) ?? "{}"
  } catch {
    return String(args)
  }
}

export interface RepeatToolLoopDetection {
  readonly toolName: string
  readonly consecutiveCalls: number
  readonly severity: "gentle" | "detailed"
  readonly reminder: string
}

/**
 * Inspects consecutive tool calls in the active turn (since the last user prompt) and
 * returns a DeepSeek-Harness-style advisory loop-escape nudge when identical tracked calls repeat.
 */
export function detectRepeatToolLoop(
  messages: readonly CompactableModelMessage[],
  options?: { thresholds?: readonly number[]; previewChars?: number },
): RepeatToolLoopDetection | undefined {
  const thresholds = options?.thresholds?.length ? [...options.thresholds].sort((a, b) => a - b) : [...DEFAULT_REPEAT_THRESHOLDS]
  const previewChars = Math.max(64, Math.trunc(options?.previewChars ?? DEFAULT_ARGS_PREVIEW_CHARS))
  const thresholdSet = new Set(thresholds)

  // Start after the latest genuine user message (ignoring synthetic history/reminder inserts)
  let turnStart = 0
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (m?.role === "user") {
      const text = typeof m.content === "string" ? m.content : ""
      if (!text.startsWith("[RAG HISTORY]") && !text.startsWith("<system-reminder>")) {
        turnStart = i + 1
        break
      }
    }
  }

  let currentKey = ""
  let count = 0
  let lastTool = ""
  let lastArgs = "{}"

  for (let i = turnStart; i < messages.length; i++) {
    const msg = messages[i]
    if (msg?.role !== "assistant" || !Array.isArray(msg.content)) continue
    for (const part of msg.content) {
      if (!part || typeof part !== "object") continue
      const rec = part as Record<string, unknown>
      if (rec.type !== "tool-call" && rec.type !== "tool_use") continue
      const name = typeof rec.toolName === "string" ? rec.toolName : typeof rec.name === "string" ? rec.name : ""
      if (!name) continue
      if (REPEAT_RESET_TOOLS.has(name)) {
        currentKey = ""
        count = 0
        continue
      }
      if (REPEAT_EXCLUDED_TOOLS.has(name)) continue
      const canonical = canonicalizeToolArguments(rec.input ?? rec.args ?? {})
      const key = `${name}\u0000${canonical}`
      if (key === currentKey) {
        count += 1
      } else {
        currentKey = key
        count = 1
        lastTool = name
        lastArgs = canonical
      }
    }
  }

  if (count < (thresholds[0] ?? 3)) return undefined
  if (!thresholdSet.has(count) && count < (thresholds[thresholds.length - 1] ?? 8)) return undefined
  const isGentle = count === thresholds[0]
  const preview =
    lastArgs.length <= previewChars ? lastArgs : `${lastArgs.slice(0, previewChars)}... (+${lastArgs.length - previewChars} more chars)`
  const reminder = isGentle
    ? GENTLE_REPEAT_REMINDER
    : [
        "Repeated tool call detected:",
        `- tool: ${lastTool}`,
        `- consecutive_calls: ${count}`,
        `- arguments: ${preview}`,
        "The repeated calls are not making progress. Do not call this tool with these exact arguments again. Inspect the latest result and choose a different action, different arguments, or finish the task if enough evidence has been gathered.",
      ].join("\n")
  return {
    toolName: lastTool,
    consecutiveCalls: count,
    severity: isGentle ? "gentle" : "detailed",
    reminder,
  }
}

/**
 * Reorders a tool dictionary into DeepSeek Harness canonical priority + code-unit lexicographic order
 * so upstream KV prompt caches never bust due to dynamic MCP insertion order.
 */
export function sortToolMapForCache<T>(tools: Readonly<Record<string, T>>): Record<string, T> {
  const rank = new Map<string, number>()
  DSH_CORE_TOOL_ORDER.forEach((name, idx) => rank.set(name, idx))
  const sortedKeys = Object.keys(tools).sort((a, b) => {
    const ra = rank.get(a)
    const rb = rank.get(b)
    if (ra !== undefined && rb !== undefined) return ra - rb
    if (ra !== undefined) return -1
    if (rb !== undefined) return 1
    return a < b ? -1 : a > b ? 1 : 0
  })
  const ordered: Record<string, T> = {}
  for (const key of sortedKeys) {
    ordered[key] = tools[key]!
  }
  return ordered
}
