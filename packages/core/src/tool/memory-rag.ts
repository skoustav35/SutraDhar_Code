export * as MemoryRagTools from "./memory-rag"

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { ToolFailure } from "@sutradhar/llm"
import { Effect, Layer, Schema } from "effect"
import { makeLocationNode } from "../effect/app-node"
import { Global } from "../global"
import { ToolRegistry } from "./registry"
import { Tool } from "./tool"
import { Tools } from "./tools"

export type UserObservation = {
  id: string
  category: "preference" | "workflow" | "tech_stack" | "design_taste" | "project" | "communication" | "general"
  fact: string
  confidence: "low" | "medium" | "high"
  tags: string[]
  createdAt: number
  updatedAt: number
  hits: number
}

export type AgentMistakeRecord = {
  id: string
  mistake: string
  rootCause: string
  correction: string
  ruleToFollow: string
  severity: "low" | "medium" | "high" | "critical"
  tags: string[]
  createdAt: number
  updatedAt: number
  occurrences: number
}

export type AgentUpgradeRecord = {
  id: string
  title: string
  lesson: string
  whenToApply: string
  tags: string[]
  createdAt: number
  updatedAt: number
}

export type AgentMemoryStore = {
  version: 1
  updatedAt: number
  observations: UserObservation[]
  mistakes: AgentMistakeRecord[]
  upgrades: AgentUpgradeRecord[]
}

function getMemoryDir(): string {
  return process.env.SUTRADHAR_MEMORY_DIR?.trim() || join(homedir(), ".sutradhar", "memory")
}

function getMemoryJsonPath(): string {
  return join(getMemoryDir(), "agent-memory.json")
}

function getMemoryMarkdownPath(): string {
  return join(getMemoryDir(), "PROFILE_AND_LESSONS.md")
}

function emptyStore(): AgentMemoryStore {
  return { version: 1, updatedAt: Date.now(), observations: [], mistakes: [], upgrades: [] }
}

export function loadAgentMemory(): AgentMemoryStore {
  const file = getMemoryJsonPath()
  if (!existsSync(file)) return emptyStore()
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<AgentMemoryStore>
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
      observations: Array.isArray(parsed.observations) ? parsed.observations : [],
      mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes : [],
      upgrades: Array.isArray(parsed.upgrades) ? parsed.upgrades : [],
    }
  } catch {
    return emptyStore()
  }
}

function renderMemoryMarkdown(store: AgentMemoryStore): string {
  const lines: string[] = [
    "# Sutradhar Local User Profile, Mistakes & Self-Upgrades",
    "",
    `_Last updated: ${new Date(store.updatedAt).toISOString()}_`,
    "",
    "## Critical & Learned Mistake-Prevention Rules",
  ]
  if (store.mistakes.length === 0) {
    lines.push("- _(No mistakes logged yet)_")
  } else {
    for (const m of store.mistakes.slice(0, 60)) {
      lines.push(`- **[${m.severity.toUpperCase()}]** ${m.ruleToFollow} _(Mistake: ${m.mistake} | Root cause: ${m.rootCause} | Seen ${m.occurrences}x)_`)
    }
  }
  lines.push("", "## Local Observations About the User")
  if (store.observations.length === 0) {
    lines.push("- _(No user observations recorded yet)_")
  } else {
    for (const o of store.observations.slice(0, 80)) {
      lines.push(`- **[${o.category}]** ${o.fact} _(confidence: ${o.confidence})_`)
    }
  }
  lines.push("", "## Agent Self-Upgrades & Refined Playbooks")
  if (store.upgrades.length === 0) {
    lines.push("- _(No self-upgrades recorded yet)_")
  } else {
    for (const u of store.upgrades.slice(0, 60)) {
      lines.push(`- **${u.title}** (When: ${u.whenToApply}) — ${u.lesson}`)
    }
  }
  return lines.join("\n") + "\n"
}

export function saveAgentMemory(store: AgentMemoryStore): void {
  const dir = getMemoryDir()
  mkdirSync(dir, { recursive: true })
  store.updatedAt = Date.now()
  writeFileSync(getMemoryJsonPath(), JSON.stringify(store, null, 2), "utf8")
  try {
    writeFileSync(getMemoryMarkdownPath(), renderMemoryMarkdown(store), "utf8")
  } catch {
    // Non-fatal mirror write
  }
}

function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9_/-]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2)
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

function similarity(a: string, b: string): number {
  const ta = new Set(tokenize(a))
  const tb = new Set(tokenize(b))
  if (ta.size === 0 || tb.size === 0) return 0
  let overlap = 0
  for (const t of ta) if (tb.has(t)) overlap++
  return overlap / Math.max(ta.size, tb.size)
}

export function observeUser(input: {
  category?: UserObservation["category"]
  fact: string
  confidence?: UserObservation["confidence"]
  tags?: readonly string[]
}) {
  const store = loadAgentMemory()
  const fact = input.fact.trim()
  if (!fact) throw new Error("fact is required")
  const category = input.category ?? "general"
  const confidence = input.confidence ?? "medium"
  const tags = [...new Set((input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))]
  const existing = store.observations.find(
    (item) => item.fact.toLowerCase() === fact.toLowerCase() || (item.category === category && similarity(item.fact, fact) >= 0.72),
  )
  const now = Date.now()
  if (existing) {
    existing.fact = fact
    existing.confidence = confidence
    existing.tags = [...new Set([...existing.tags, ...tags])]
    existing.updatedAt = now
    existing.hits += 1
    saveAgentMemory(store)
    return { updated: true, observation: existing, totalObservations: store.observations.length }
  }
  const created: UserObservation = {
    id: makeId("obs"),
    category,
    fact,
    confidence,
    tags,
    createdAt: now,
    updatedAt: now,
    hits: 1,
  }
  store.observations.unshift(created)
  if (store.observations.length > 250) store.observations.length = 250
  saveAgentMemory(store)
  return { created: true, observation: created, totalObservations: store.observations.length }
}

export function recordMistake(input: {
  mistake: string
  rootCause: string
  correction: string
  ruleToFollow: string
  severity?: AgentMistakeRecord["severity"]
  tags?: readonly string[]
}) {
  const store = loadAgentMemory()
  const mistake = input.mistake.trim()
  const rule = input.ruleToFollow.trim()
  if (!mistake || !rule) throw new Error("mistake and ruleToFollow are required")
  const severity = input.severity ?? "high"
  const tags = [...new Set((input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))]
  const existing = store.mistakes.find((m) => similarity(m.ruleToFollow, rule) >= 0.7 || similarity(m.mistake, mistake) >= 0.75)
  const now = Date.now()
  if (existing) {
    existing.mistake = mistake
    existing.rootCause = input.rootCause.trim() || existing.rootCause
    existing.correction = input.correction.trim() || existing.correction
    existing.ruleToFollow = rule
    existing.severity = severity
    existing.tags = [...new Set([...existing.tags, ...tags])]
    existing.updatedAt = now
    existing.occurrences += 1
    saveAgentMemory(store)
    return { updated: true, record: existing, totalMistakes: store.mistakes.length }
  }
  const created: AgentMistakeRecord = {
    id: makeId("mst"),
    mistake,
    rootCause: input.rootCause.trim(),
    correction: input.correction.trim(),
    ruleToFollow: rule,
    severity,
    tags,
    createdAt: now,
    updatedAt: now,
    occurrences: 1,
  }
  store.mistakes.unshift(created)
  if (store.mistakes.length > 200) store.mistakes.length = 200
  saveAgentMemory(store)
  return { created: true, record: created, totalMistakes: store.mistakes.length }
}

const TRANSIENT_ERROR_PATTERN =
  /\b(aborted|abort|permission rejected|question rejected|update is available|update is required|econnreset|etimedout|enotfound|rate limit|429)\b/i

export function recordAutoDetectedFault(input: {
  kind: "tool-error" | "repeat-loop" | "validation"
  tool?: string
  error?: string
  toolInput?: unknown
}): { recorded: boolean; updated?: boolean; created?: boolean } {
  if ((process.env.SUTRADHAR_TEST_HOME || process.env.NODE_ENV === "test") && !process.env.SUTRADHAR_MEMORY_DIR) {
    return { recorded: false }
  }
  const rawError = (input.error ?? "").replace(/\s+/g, " ").trim()
  if (!rawError || TRANSIENT_ERROR_PATTERN.test(rawError)) {
    return { recorded: false }
  }

  const tool = (input.tool || "tool").trim().toLowerCase()
  const snippet = rawError.length > 160 ? rawError.slice(0, 157) + "..." : rawError
  const lower = rawError.toLowerCase()

  let mistake = `Tool '${tool}' failed: ${snippet}`
  let rootCause = `Execution or arguments passed to '${tool}' were invalid or incompatible with the runtime state.`
  let correction = "Inspect the exact error message, verify target state/paths/schema, and adjust arguments before retrying."
  let ruleToFollow = `Verify inputs and preconditions for '${tool}' before calling it so '${snippet.slice(0, 72)}' does not recur.`
  let severity: AgentMistakeRecord["severity"] = "medium"

  if (input.kind === "repeat-loop") {
    mistake = `Repeated identical failing/stalling '${tool}' calls triggered loop guard`
    rootCause = "Agent repeated the same tool call arguments without changing strategy after zero progress or failure."
    correction = "Stop repeating identical tool calls; inspect prior output and switch strategy, parameters, or search range."
    ruleToFollow = "Never repeat identical failing or zero-progress tool calls; inspect the prior result and change arguments immediately."
    severity = "high"
  } else if (input.kind === "validation" || tool === "invalid" || lower.includes("not in request.tools") || lower.includes("validation")) {
    mistake = `Invalid tool invocation or schema mismatch on '${tool}': ${snippet}`
    rootCause = "Called an unregistered tool name or passed arguments violating the tool JSON schema."
    correction = "Only call tools present in the active toolset (or discover schemas via tool_search) with exact parameter names."
    ruleToFollow = `Only invoke tools registered in the active toolset with exact required schema fields (failed on '${tool}').`
    severity = "high"
  } else if (tool === "edit" && (lower.includes("not found") || lower.includes("multiple") || lower.includes("read") || lower.includes("oldstring"))) {
    mistake = `Edit failed on mismatch or unread target: ${snippet}`
    rootCause = "Attempted edit without exact current file context or matching multiple ambiguous blocks."
    correction = "Read the exact target line range immediately before editing and include sufficient unique surrounding lines."
    ruleToFollow = "Always read the target line window with read before calling edit, and pass an exact unique oldString."
    severity = "high"
  } else if (tool === "read" && (lower.includes("enoent") || lower.includes("not found") || lower.includes("no such file"))) {
    mistake = `Read failed on missing path: ${snippet}`
    rootCause = "Guessed a file path instead of locating it first via glob or grep."
    correction = "Verify the exact workspace path using glob or grep before calling read."
    ruleToFollow = "Verify file existence and exact path with glob/grep before calling read instead of guessing paths."
    severity = "medium"
  } else if ((tool === "bash" || tool === "shell") && (lower.includes("not recognized") || lower.includes("&&") || lower.includes("unexpected token") || lower.includes("syntax"))) {
    mistake = `Shell command syntax/binary fault: ${snippet}`
    rootCause = "Used incompatible shell syntax (such as POSIX && in Windows PowerShell 5.1) or an unavailable CLI flag."
    correction = "Match syntax to the active shell (use ';' in Windows PowerShell 5.1) and verify binary availability."
    ruleToFollow = "Use shell-appropriate command syntax (PowerShell 5.1 ';' instead of '&&' on Windows) and avoid POSIX-only flags."
    severity = "high"
  } else if (tool.startsWith("browser_") || tool.startsWith("computer_")) {
    mistake = `UI/browser control action '${tool}' failed: ${snippet}`
    rootCause = "Acted on a stale @eN/@mN ref or unready viewport/window state."
    correction = "Capture a fresh snapshot (browser_snapshot / computer_smart_snapshot) before targeting refs or coordinates."
    ruleToFollow = `Always capture a fresh snapshot before targeting refs or coordinates in '${tool}'.`
    severity = "medium"
  }

  try {
    const res = recordMistake({
      mistake,
      rootCause,
      correction,
      ruleToFollow,
      severity,
      tags: ["auto-captured", tool, input.kind],
    })
    return { recorded: true, updated: "updated" in res ? res.updated : false, created: "created" in res ? res.created : false }
  } catch {
    return { recorded: false }
  }
}

export function recordUpgrade(input: {
  title: string
  lesson: string
  whenToApply: string
  tags?: readonly string[]
}) {
  const store = loadAgentMemory()
  const title = input.title.trim()
  const lesson = input.lesson.trim()
  if (!title || !lesson) throw new Error("title and lesson are required")
  const tags = [...new Set((input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean))]
  const existing = store.upgrades.find((u) => u.title.toLowerCase() === title.toLowerCase() || similarity(u.lesson, lesson) >= 0.75)
  const now = Date.now()
  if (existing) {
    existing.title = title
    existing.lesson = lesson
    existing.whenToApply = input.whenToApply.trim() || existing.whenToApply
    existing.tags = [...new Set([...existing.tags, ...tags])]
    existing.updatedAt = now
    saveAgentMemory(store)
    return { updated: true, upgrade: existing, totalUpgrades: store.upgrades.length }
  }
  const created: AgentUpgradeRecord = {
    id: makeId("upg"),
    title,
    lesson,
    whenToApply: input.whenToApply.trim(),
    tags,
    createdAt: now,
    updatedAt: now,
  }
  store.upgrades.unshift(created)
  if (store.upgrades.length > 200) store.upgrades.length = 200
  saveAgentMemory(store)
  return { created: true, upgrade: created, totalUpgrades: store.upgrades.length }
}

export function recallMemory(input: {
  action?: "search" | "list" | "delete" | "summary"
  query?: string
  kind?: "all" | "observation" | "mistake" | "upgrade"
  id?: string
  limit?: number
}) {
  const store = loadAgentMemory()
  const action = input.action ?? (input.query ? "search" : "summary")
  const kind = input.kind ?? "all"
  const limit = Math.max(1, Math.min(40, input.limit ?? 12))

  if (action === "delete") {
    const id = input.id?.trim()
    if (!id) throw new Error("id is required for delete")
    const before = store.observations.length + store.mistakes.length + store.upgrades.length
    store.observations = store.observations.filter((o) => o.id !== id)
    store.mistakes = store.mistakes.filter((m) => m.id !== id)
    store.upgrades = store.upgrades.filter((u) => u.id !== id)
    const after = store.observations.length + store.mistakes.length + store.upgrades.length
    if (after !== before) saveAgentMemory(store)
    return { deleted: before !== after, id }
  }

  if (action === "summary") {
    return {
      memoryFile: getMemoryJsonPath(),
      markdownFile: getMemoryMarkdownPath(),
      counts: {
        observations: store.observations.length,
        mistakes: store.mistakes.length,
        upgrades: store.upgrades.length,
      },
      topMistakeRules: store.mistakes.slice(0, 8),
      topObservations: store.observations.slice(0, 10),
      topUpgrades: store.upgrades.slice(0, 8),
    }
  }

  type Entry = { kind: "observation" | "mistake" | "upgrade"; score: number; text: string; data: unknown }
  const pool: Entry[] = []
  if (kind === "all" || kind === "observation") {
    for (const o of store.observations) {
      pool.push({ kind: "observation", score: 0, text: `${o.category} ${o.fact} ${o.tags.join(" ")}`, data: o })
    }
  }
  if (kind === "all" || kind === "mistake") {
    for (const m of store.mistakes) {
      pool.push({
        kind: "mistake",
        score: 0,
        text: `${m.severity} ${m.mistake} ${m.rootCause} ${m.correction} ${m.ruleToFollow} ${m.tags.join(" ")}`,
        data: m,
      })
    }
  }
  if (kind === "all" || kind === "upgrade") {
    for (const u of store.upgrades) {
      pool.push({ kind: "upgrade", score: 0, text: `${u.title} ${u.lesson} ${u.whenToApply} ${u.tags.join(" ")}`, data: u })
    }
  }

  if (action === "list" || !input.query?.trim()) {
    return { count: Math.min(limit, pool.length), items: pool.slice(0, limit).map((e) => ({ kind: e.kind, ...((e.data as Record<string, unknown>) ?? {}) })) }
  }

  const query = input.query.trim()
  const tokens = tokenize(query)
  const phrase = query.toLowerCase()
  for (const item of pool) {
    const hay = item.text.toLowerCase()
    let score = hay.includes(phrase) ? 10 : 0
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 3
    }
    item.score = score
  }
  const ranked = pool.filter((e) => e.score > 0).sort((a, b) => b.score - a.score).slice(0, limit)
  return {
    query,
    count: ranked.length,
    items: ranked.map((e) => ({ kind: e.kind, score: e.score, ...((e.data as Record<string, unknown>) ?? {}) })),
  }
}

export function formatMemoryPromptContext(): string {
  const store = loadAgentMemory()
  const severityWeight: Record<AgentMistakeRecord["severity"], number> = { critical: 4, high: 3, medium: 2, low: 1 }
  const topMistakes = [...store.mistakes]
    .sort((a, b) => severityWeight[b.severity] - severityWeight[a.severity] || b.occurrences - a.occurrences)
    .slice(0, 8)
  const topObs = [...store.observations].sort((a, b) => b.hits - a.hits || b.updatedAt - a.updatedAt).slice(0, 10)
  const topUpgrades = store.upgrades.slice(0, 6)

  const lines: string[] = [
    "<sutradhar_user_memory_and_lessons>",
    "You have cross-chat RAG search (`chat_rag_search`, `chat_rag_read`) to recall user facts/decisions from ANY other past chat, AND local self-improvement memory tools (`memory_observe_user`, `memory_record_mistake`, `memory_record_upgrade`, `memory_recall`) synced directly to Memory & RAG Studio.",
    "MANDATORY SELF-IMPROVEMENT RULES: (1) Search past chats via `chat_rag_search` when referencing earlier work/preferences; (2) save durable user preferences via `memory_observe_user`; (3) WHENEVER you make a mistake, hit a fault/failed assumption, or get corrected by the user, you MUST call `memory_record_mistake` with rootCause, correction, and a crisp ruleToFollow before finishing; (4) whenever you uncover a reusable fix pattern or codebase invariant, save it via `memory_record_upgrade`.",
  ]

  if (topMistakes.length > 0) {
    lines.push("Active Mistake-Prevention Rules (FOLLOW STRICTLY):")
    for (const m of topMistakes) {
      lines.push(`- [${m.severity.toUpperCase()}]${m.occurrences > 1 ? ` (Seen ${m.occurrences}x)` : ""} ${m.ruleToFollow}`)
    }
  }
  if (topObs.length > 0) {
    lines.push("Known Local Observations About This User:")
    for (const o of topObs) {
      lines.push(`- [${o.category}] ${o.fact}`)
    }
  }
  if (topUpgrades.length > 0) {
    lines.push("Learned Agent Self-Upgrades:")
    for (const u of topUpgrades) {
      lines.push(`- ${u.title}: ${u.lesson}`)
    }
  }
  lines.push("</sutradhar_user_memory_and_lessons>")
  return lines.join("\n")
}

// ---------------------------------------------------------------------------
// Cross-Chat SQLite RAG Search & Transcript Reader
// ---------------------------------------------------------------------------

function discoverChatDatabases(): string[] {
  const override = process.env.SUTRADHAR_CHAT_RAG_DB?.trim()
  if (override) return existsSync(override) ? [override] : []
  const dataDir = Global.Path.data
  if (!existsSync(dataDir)) return []
  try {
    return readdirSync(dataDir)
      .filter((name) => /^sutradhar.*\.db$/i.test(name))
      .map((name) => join(dataDir, name))
      .filter((p) => existsSync(p))
  } catch {
    return []
  }
}

function extractTextFromJsonPayload(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (typeof parsed.text === "string" && parsed.text.trim()) return parsed.text.trim()
    if (typeof parsed.prompt === "string" && parsed.prompt.trim()) return parsed.prompt.trim()
    if (typeof parsed.content === "string" && parsed.content.trim()) return parsed.content.trim()
    if (Array.isArray(parsed.parts)) {
      return parsed.parts
        .map((p) => (p && typeof p === "object" && typeof (p as Record<string, unknown>).text === "string" ? String((p as Record<string, unknown>).text) : ""))
        .filter(Boolean)
        .join("\n")
    }
    return ""
  } catch {
    return ""
  }
}

function makeSnippet(text: string, tokens: string[], maxLen = 220): string {
  const clean = text.replace(/\s+/g, " ").trim()
  if (clean.length <= maxLen) return clean
  const lower = clean.toLowerCase()
  let bestIdx = 0
  for (const tok of tokens) {
    const idx = lower.indexOf(tok)
    if (idx !== -1) {
      bestIdx = Math.max(0, idx - 60)
      break
    }
  }
  const slice = clean.slice(bestIdx, bestIdx + maxLen)
  return `${bestIdx > 0 ? "…" : ""}${slice}${bestIdx + maxLen < clean.length ? "…" : ""}`
}

export function searchCrossChatRag(input: {
  query: string
  directory?: string
  sessionId?: string
  excludeSessionId?: string
  limit?: number
}) {
  const query = input.query.trim()
  if (!query) throw new Error("query is required")
  const tokens = tokenize(query)
  const phrase = query.toLowerCase()
  const limit = Math.max(1, Math.min(20, input.limit ?? 8))
  const dirFilter = input.directory?.trim().toLowerCase()
  const onlySessionId = input.sessionId?.trim() || undefined
  const maxSnippetsPerSession = onlySessionId ? 8 : 3

  type Hit = {
    sessionId: string
    title: string
    directory: string
    updatedAt: number
    score: number
    matchCount: number
    snippets: string[]
    db: string
  }

  const bySession = new Map<string, Hit>()
  const dbs = discoverChatDatabases()

  for (const dbPath of dbs) {
    let db: DatabaseSync | undefined
    try {
      db = new DatabaseSync(dbPath, { readOnly: true })
      const sessions = db
        .prepare(`SELECT id, title, directory, time_updated FROM session WHERE time_archived IS NULL ORDER BY time_updated DESC LIMIT 250`)
        .all() as Array<{ id: string; title: string; directory: string; time_updated: number }>

      const sessionMap = new Map<string, { id: string; title: string; directory: string; time_updated: number }>()
      for (const s of sessions) {
        if (onlySessionId && s.id !== onlySessionId) continue
        if (input.excludeSessionId && s.id === input.excludeSessionId) continue
        if (dirFilter && !String(s.directory || "").toLowerCase().includes(dirFilter)) continue
        sessionMap.set(s.id, s)
        const titleLower = String(s.title || "").toLowerCase()
        let titleScore = titleLower.includes(phrase) ? 14 : 0
        for (const tok of tokens) if (titleLower.includes(tok)) titleScore += 5
        if (titleScore > 0) {
          bySession.set(s.id, {
            sessionId: s.id,
            title: s.title || "(untitled)",
            directory: s.directory || "",
            updatedAt: Number(s.time_updated || 0),
            score: titleScore,
            matchCount: 1,
            snippets: [`[Title] ${s.title}`],
            db: dbPath,
          })
        }
      }

      // Search V1 `part` text entries
      try {
        const parts = db
          .prepare(`SELECT session_id, data, time_created FROM part ORDER BY time_created DESC LIMIT 3500`)
          .all() as Array<{ session_id: string; data: string; time_created: number }>
        for (const row of parts) {
          const sess = sessionMap.get(row.session_id)
          if (!sess) continue
          const text = extractTextFromJsonPayload(row.data)
          if (!text || text.length < 3) continue
          const lower = text.toLowerCase()
          let sScore = lower.includes(phrase) ? 12 : 0
          let matchedTokens = 0
          for (const tok of tokens) {
            if (lower.includes(tok)) {
              matchedTokens++
              sScore += 3
            }
          }
          if (sScore <= 0) continue
          if (matchedTokens === tokens.length && tokens.length > 1) sScore += 6
          const existing = bySession.get(sess.id) ?? {
            sessionId: sess.id,
            title: sess.title || "(untitled)",
            directory: sess.directory || "",
            updatedAt: Number(sess.time_updated || row.time_created || 0),
            score: 0,
            matchCount: 0,
            snippets: [],
            db: dbPath,
          }
          existing.score += sScore
          existing.matchCount += 1
          if (existing.snippets.length < maxSnippetsPerSession) {
            existing.snippets.push(makeSnippet(text, tokens))
          }
          bySession.set(sess.id, existing)
        }
      } catch {
        // Table may not exist in older/minimal DB
      }

      // Search V2 `session_message` entries
      try {
        const msgs = db
          .prepare(`SELECT session_id, type, data, time_created FROM session_message ORDER BY time_created DESC LIMIT 2500`)
          .all() as Array<{ session_id: string; type: string; data: string; time_created: number }>
        for (const row of msgs) {
          const sess = sessionMap.get(row.session_id)
          if (!sess) continue
          const text = extractTextFromJsonPayload(row.data)
          if (!text || text.length < 3) continue
          const lower = text.toLowerCase()
          let sScore = lower.includes(phrase) ? 12 : 0
          for (const tok of tokens) if (lower.includes(tok)) sScore += 3
          if (sScore <= 0) continue
          const existing = bySession.get(sess.id) ?? {
            sessionId: sess.id,
            title: sess.title || "(untitled)",
            directory: sess.directory || "",
            updatedAt: Number(sess.time_updated || row.time_created || 0),
            score: 0,
            matchCount: 0,
            snippets: [],
            db: dbPath,
          }
          existing.score += sScore
          existing.matchCount += 1
          if (existing.snippets.length < maxSnippetsPerSession) {
            existing.snippets.push(makeSnippet(text, tokens))
          }
          bySession.set(sess.id, existing)
        }
      } catch {
        // Optional V2 table
      }
    } catch {
      // Skip locked or unreadable DB
    } finally {
      try {
        db?.close()
      } catch {}
    }
  }

  const now = Date.now()
  const ranked = [...bySession.values()]
    .map((hit) => {
      const ageDays = Math.max(0, (now - hit.updatedAt) / (1000 * 60 * 60 * 24))
      const recencyBoost = ageDays < 7 ? 2.5 : ageDays < 30 ? 1 : 0
      return { ...hit, score: Math.round((hit.score + recencyBoost) * 10) / 10 }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)

  return {
    query,
    searchedDatabases: dbs.length,
    count: ranked.length,
    results: ranked.map(({ db: _db, ...rest }) => rest),
  }
}

export function readCrossChatSession(input: { sessionId: string; maxMessages?: number; offset?: number }) {
  const sessionId = input.sessionId.trim()
  if (!sessionId) throw new Error("sessionId is required")
  const maxMessages = Math.max(1, Math.min(80, input.maxMessages ?? 30))
  const offset = typeof input.offset === "number" && Number.isFinite(input.offset) && input.offset >= 0 ? Math.trunc(input.offset) : undefined

  for (const dbPath of discoverChatDatabases()) {
    let db: DatabaseSync | undefined
    try {
      db = new DatabaseSync(dbPath, { readOnly: true })
      const sess = db
        .prepare(`SELECT id, title, directory, time_created, time_updated, tokens_input, tokens_output FROM session WHERE id = ?`)
        .get(sessionId) as
        | {
            id: string
            title: string
            directory: string
            time_created: number
            time_updated: number
            tokens_input: number
            tokens_output: number
          }
        | undefined
      if (!sess) continue

      const turns: Array<{ role: string; text: string; timeCreated: number }> = []
      try {
        const rows = db
          .prepare(
            `SELECT m.id as message_id, m.data as msg_data, p.data as part_data, p.time_created as time_created
             FROM message m JOIN part p ON p.message_id = m.id
             WHERE m.session_id = ?
             ORDER BY m.time_created ASC, p.time_created ASC LIMIT 400`,
          )
          .all(sessionId) as Array<{ message_id: string; msg_data: string; part_data: string; time_created: number }>
        for (const r of rows) {
          const text = extractTextFromJsonPayload(r.part_data)
          if (!text) continue
          let role = "message"
          try {
            const parsed = JSON.parse(r.msg_data) as { role?: string }
            if (parsed.role) role = parsed.role
          } catch {}
          turns.push({ role, text: text.slice(0, 2000), timeCreated: Number(r.time_created || 0) })
        }
      } catch {}

      if (turns.length === 0) {
        try {
          const rows = db
            .prepare(`SELECT type, data, time_created FROM session_message WHERE session_id = ? ORDER BY seq ASC LIMIT 200`)
            .all(sessionId) as Array<{ type: string; data: string; time_created: number }>
          for (const r of rows) {
            const text = extractTextFromJsonPayload(r.data)
            if (!text) continue
            turns.push({ role: r.type, text: text.slice(0, 2000), timeCreated: Number(r.time_created || 0) })
          }
        } catch {}
      }

      return {
        found: true,
        session: {
          id: sess.id,
          title: sess.title,
          directory: sess.directory,
          updatedAt: Number(sess.time_updated || 0),
          tokensInput: Number(sess.tokens_input || 0),
          tokensOutput: Number(sess.tokens_output || 0),
        },
        messageCount: turns.length,
        offset: offset ?? Math.max(0, turns.length - maxMessages),
        messages: offset !== undefined ? turns.slice(offset, offset + maxMessages) : turns.slice(-maxMessages),
      }
    } catch {
      // Try next DB
    } finally {
      try {
        db?.close()
      } catch {}
    }
  }
  return { found: false, sessionId, error: `Session '${sessionId}' was not found in local chat storage.` }
}

function runSync<T>(fn: () => T) {
  return Effect.try({
    try: fn,
    catch: (error) => ToolFailure.make({ message: error instanceof Error ? error.message : String(error) }),
  })
}

const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* Tools.Service

    yield* tools
      .register({
        chat_rag_search: Tool.withPermission(
          Tool.make({
            description:
              "RAG search across earlier messages in the CURRENT chat (pass sessionId) AND ALL previous Sutradhar chats (Agent, IDE, and Chat sessions) to recall prior decisions, preferences, project context, or earlier turns.",
            input: Schema.Struct({
              query: Schema.String,
              sessionId: Schema.optional(Schema.String),
              directory: Schema.optional(Schema.String),
              excludeSessionId: Schema.optional(Schema.String),
              limit: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) => runSync(() => JSON.stringify(searchCrossChatRag(input), null, 2)),
          }),
          "chat_rag_search",
        ),

        chat_rag_read: Tool.withPermission(
          Tool.make({
            description:
              "Read the chronological transcript of the current chat or any past chat session (discovered via chat_rag_search) with optional offset/maxMessages pagination to retrieve earlier messages via RAG.",
            input: Schema.Struct({
              sessionId: Schema.String,
              maxMessages: Schema.optional(Schema.Number),
              offset: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) => runSync(() => JSON.stringify(readCrossChatSession(input), null, 2)),
          }),
          "chat_rag_read",
        ),

        memory_observe_user: Tool.withPermission(
          Tool.make({
            description:
              "Record or update a durable local observation about the user (preferences, workflow, tech stack, design taste, recurring projects, communication style) so you personalize and improve over time.",
            input: Schema.Struct({
              fact: Schema.String,
              category: Schema.optional(
                Schema.Literals(["preference", "workflow", "tech_stack", "design_taste", "project", "communication", "general"]),
              ),
              confidence: Schema.optional(Schema.Literals(["low", "medium", "high"])),
              tags: Schema.optional(Schema.Array(Schema.String)),
            }),
            output: Schema.String,
            execute: (input) => runSync(() => JSON.stringify(observeUser(input), null, 2)),
          }),
          "memory_observe_user",
        ),

        memory_record_mistake: Tool.withPermission(
          Tool.make({
            description:
              "Mark an agent mistake with its root cause, correction, and a permanent rule to follow so you never repeat it and continuously upgrade your reliability.",
            input: Schema.Struct({
              mistake: Schema.String,
              rootCause: Schema.String,
              correction: Schema.String,
              ruleToFollow: Schema.String,
              severity: Schema.optional(Schema.Literals(["low", "medium", "high", "critical"])),
              tags: Schema.optional(Schema.Array(Schema.String)),
            }),
            output: Schema.String,
            execute: (input) => runSync(() => JSON.stringify(recordMistake(input), null, 2)),
          }),
          "memory_record_mistake",
        ),

        memory_record_upgrade: Tool.withPermission(
          Tool.make({
            description:
              "Log a self-upgrade, refined engineering playbook, or newly discovered optimization so you apply it automatically in future chats.",
            input: Schema.Struct({
              title: Schema.String,
              lesson: Schema.String,
              whenToApply: Schema.String,
              tags: Schema.optional(Schema.Array(Schema.String)),
            }),
            output: Schema.String,
            execute: (input) => runSync(() => JSON.stringify(recordUpgrade(input), null, 2)),
          }),
          "memory_record_upgrade",
        ),

        memory_recall: Tool.withPermission(
          Tool.make({
            description:
              "Search, list, summarize, or delete entries in your local self-improving memory store (user observations, logged mistake rules, and self-upgrades).",
            input: Schema.Struct({
              action: Schema.optional(Schema.Literals(["search", "list", "delete", "summary"])),
              query: Schema.optional(Schema.String),
              kind: Schema.optional(Schema.Literals(["all", "observation", "mistake", "upgrade"])),
              id: Schema.optional(Schema.String),
              limit: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) => runSync(() => JSON.stringify(recallMemory(input), null, 2)),
          }),
          "memory_recall",
        ),
      })
      .pipe(Effect.orDie)
  }),
)

export const node = makeLocationNode({
  name: "tool/memory-rag",
  layer,
  deps: [ToolRegistry.node],
})
