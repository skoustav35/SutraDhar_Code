import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"

export type UserObservationRecord = {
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
  observations: UserObservationRecord[]
  mistakes: AgentMistakeRecord[]
  upgrades: AgentUpgradeRecord[]
}

export type AgentMemoryPayload = {
  store: AgentMemoryStore
  jsonPath: string
  markdownPath: string
}

export type ChatRagSearchHit = {
  sessionId: string
  sessionTitle: string
  directory: string
  role: string
  timestamp: number
  snippet: string
  score: number
}

export type GlobalTokenAnalytics = {
  scannedDatabases: number
  totals: {
    sessions: number
    turns: number
    input: number
    output: number
    reasoning: number
    cacheRead: number
    cacheWrite: number
    grandTotal: number
    cost: number
    cacheHitPct: number
  }
  byModel: Array<{
    model: string
    provider: string
    turns: number
    input: number
    output: number
    reasoning: number
    cacheRead: number
    total: number
    cost: number
  }>
  daily: Array<{
    date: string
    label: string
    input: number
    output: number
    total: number
    cost: number
    turns: number
  }>
  topSessions: Array<{
    id: string
    title: string
    directory: string
    updatedAt: number
    turns: number
    input: number
    output: number
    cacheRead: number
    total: number
    cost: number
  }>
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
      lines.push(
        `- **[${m.severity.toUpperCase()}]** ${m.ruleToFollow} _(Mistake: ${m.mistake} | Root cause: ${m.rootCause} | Seen ${m.occurrences}x)_`,
      )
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
  lines.push("")
  return lines.join("\n")
}

export function loadAgentMemoryPayload(): AgentMemoryPayload {
  const jsonPath = getMemoryJsonPath()
  const markdownPath = getMemoryMarkdownPath()
  if (!existsSync(jsonPath)) {
    return { store: emptyStore(), jsonPath, markdownPath }
  }
  try {
    const parsed = JSON.parse(readFileSync(jsonPath, "utf8")) as Partial<AgentMemoryStore>
    return {
      store: {
        version: 1,
        updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : Date.now(),
        observations: Array.isArray(parsed.observations) ? parsed.observations : [],
        mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes : [],
        upgrades: Array.isArray(parsed.upgrades) ? parsed.upgrades : [],
      },
      jsonPath,
      markdownPath,
    }
  } catch {
    return { store: emptyStore(), jsonPath, markdownPath }
  }
}

function saveAgentMemory(store: AgentMemoryStore): AgentMemoryPayload {
  const dir = getMemoryDir()
  mkdirSync(dir, { recursive: true })
  const next: AgentMemoryStore = {
    version: 1,
    updatedAt: Date.now(),
    observations: store.observations,
    mistakes: store.mistakes,
    upgrades: store.upgrades,
  }
  const jsonPath = getMemoryJsonPath()
  const markdownPath = getMemoryMarkdownPath()
  writeFileSync(jsonPath, JSON.stringify(next, null, 2), "utf8")
  writeFileSync(markdownPath, renderMemoryMarkdown(next), "utf8")
  return { store: next, jsonPath, markdownPath }
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

export function upsertAgentMemoryItem(input: {
  kind: "observation" | "mistake" | "upgrade"
  item: Record<string, unknown>
}): AgentMemoryPayload {
  const { store } = loadAgentMemoryPayload()
  const now = Date.now()
  const tags = Array.isArray(input.item.tags)
    ? input.item.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 12)
    : typeof input.item.tags === "string"
      ? input.item.tags
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 12)
      : []

  if (input.kind === "observation") {
    const id = typeof input.item.id === "string" && input.item.id.trim() ? input.item.id.trim() : makeId("obs")
    const fact = String(input.item.fact ?? "").trim()
    if (!fact) throw new Error("Observation fact is required")
    const category = (
      ["preference", "workflow", "tech_stack", "design_taste", "project", "communication", "general"].includes(
        String(input.item.category),
      )
        ? String(input.item.category)
        : "general"
    ) as UserObservationRecord["category"]
    const confidence = (
      ["low", "medium", "high"].includes(String(input.item.confidence)) ? String(input.item.confidence) : "high"
    ) as UserObservationRecord["confidence"]
    const idx = store.observations.findIndex((o) => o.id === id)
    if (idx >= 0) {
      const existing = store.observations[idx]!
      store.observations[idx] = { ...existing, category, fact, confidence, tags, updatedAt: now }
    } else {
      store.observations.unshift({
        id,
        category,
        fact,
        confidence,
        tags,
        createdAt: now,
        updatedAt: now,
        hits: 1,
      })
    }
    return saveAgentMemory(store)
  }

  if (input.kind === "mistake") {
    const id = typeof input.item.id === "string" && input.item.id.trim() ? input.item.id.trim() : makeId("mst")
    const mistake = String(input.item.mistake ?? "").trim()
    const ruleToFollow = String(input.item.ruleToFollow ?? "").trim()
    if (!mistake || !ruleToFollow) throw new Error("Mistake and prevention rule are required")
    const rootCause = String(input.item.rootCause ?? "").trim() || "Unspecified"
    const correction = String(input.item.correction ?? "").trim() || ruleToFollow
    const severity = (
      ["low", "medium", "high", "critical"].includes(String(input.item.severity)) ? String(input.item.severity) : "high"
    ) as AgentMistakeRecord["severity"]
    const idx = store.mistakes.findIndex((m) => m.id === id)
    if (idx >= 0) {
      const existing = store.mistakes[idx]!
      store.mistakes[idx] = {
        ...existing,
        mistake,
        rootCause,
        correction,
        ruleToFollow,
        severity,
        tags,
        updatedAt: now,
      }
    } else {
      store.mistakes.unshift({
        id,
        mistake,
        rootCause,
        correction,
        ruleToFollow,
        severity,
        tags,
        createdAt: now,
        updatedAt: now,
        occurrences: 1,
      })
    }
    return saveAgentMemory(store)
  }

  const id = typeof input.item.id === "string" && input.item.id.trim() ? input.item.id.trim() : makeId("upg")
  const title = String(input.item.title ?? "").trim()
  const lesson = String(input.item.lesson ?? "").trim()
  if (!title || !lesson) throw new Error("Upgrade title and lesson are required")
  const whenToApply = String(input.item.whenToApply ?? "").trim() || "Always when relevant"
  const idx = store.upgrades.findIndex((u) => u.id === id)
  if (idx >= 0) {
    const existing = store.upgrades[idx]!
    store.upgrades[idx] = { ...existing, title, lesson, whenToApply, tags, updatedAt: now }
  } else {
    store.upgrades.unshift({ id, title, lesson, whenToApply, tags, createdAt: now, updatedAt: now })
  }
  return saveAgentMemory(store)
}

export function deleteAgentMemoryItem(input: { kind: "observation" | "mistake" | "upgrade"; id: string }): AgentMemoryPayload {
  const { store } = loadAgentMemoryPayload()
  if (input.kind === "observation") {
    store.observations = store.observations.filter((o) => o.id !== input.id)
  } else if (input.kind === "mistake") {
    store.mistakes = store.mistakes.filter((m) => m.id !== input.id)
  } else {
    store.upgrades = store.upgrades.filter((u) => u.id !== input.id)
  }
  return saveAgentMemory(store)
}

export function clearAgentMemoryStore(): AgentMemoryPayload {
  return saveAgentMemory(emptyStore())
}

function discoverLocalSutradharDatabases(): string[] {
  const found = new Set<string>()
  const home = homedir()
  const appData = process.env.APPDATA || join(home, "AppData", "Roaming")
  const localAppData = process.env.LOCALAPPDATA || join(home, "AppData", "Local")
  const xdgData = process.env.XDG_DATA_HOME || join(home, ".local", "share")

  const candidateDirs = [
    join(home, ".local", "share", "sutradhar"),
    join(home, ".local", "share", "opencode"),
    join(xdgData, "sutradhar"),
    join(xdgData, "opencode"),
    join(appData, "sutradhar"),
    join(appData, "opencode"),
    join(localAppData, "sutradhar"),
    join(localAppData, "opencode"),
    join(home, ".sutradhar"),
  ]

  for (const dir of candidateDirs) {
    if (!existsSync(dir)) continue
    try {
      for (const entry of readdirSync(dir)) {
        if (entry.endsWith(".db") || entry.endsWith(".sqlite")) {
          found.add(join(dir, entry))
        }
      }
    } catch {
      // ignore unreadable directories
    }
  }
  return [...found]
}

function extractTextFromJson(raw: unknown): string {
  if (typeof raw !== "string" || !raw) return ""
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    if (typeof parsed.text === "string") return parsed.text
    if (typeof parsed.content === "string") return parsed.content
    if (typeof parsed.prompt === "string") return parsed.prompt
    if (Array.isArray(parsed.parts)) {
      return parsed.parts
        .map((p) => (p && typeof p === "object" && "text" in p && typeof p.text === "string" ? p.text : ""))
        .filter(Boolean)
        .join("\n")
    }
  } catch {
    return raw
  }
  return ""
}

export function searchLocalChatRag(query: string, limit = 16): ChatRagSearchHit[] {
  const clean = query.trim().toLowerCase()
  if (!clean) return []
  const tokens = clean.split(/\s+/).filter((t) => t.length >= 2)
  if (tokens.length === 0) return []

  const hits: ChatRagSearchHit[] = []
  const dbs = discoverLocalSutradharDatabases()

  for (const dbPath of dbs) {
    let db: DatabaseSync | undefined
    try {
      db = new DatabaseSync(dbPath, { readOnly: true })
      const tables = new Set(
        (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(
          (r) => r.name,
        ),
      )

      if (tables.has("session") && tables.has("part")) {
        const rows = db
          .prepare(
            `SELECT s.id AS sessionId, s.title AS title, s.directory AS directory,
                    p.data AS partData, p.time_created AS createdAt, m.data AS msgData
             FROM part p
             JOIN session s ON s.id = p.session_id
             LEFT JOIN message m ON m.id = p.message_id
             WHERE lower(p.data) LIKE ?
             ORDER BY p.time_created DESC
             LIMIT 60`,
          )
          .all(`%${tokens[0]}%`) as Array<{
          sessionId: string
          title: string
          directory: string
          partData: string
          createdAt: number
          msgData: string | null
        }>

        for (const row of rows) {
          const text = extractTextFromJson(row.partData).trim()
          if (!text) continue
          const lower = text.toLowerCase()
          let score = 0
          for (const tok of tokens) {
            if (lower.includes(tok)) score += 2
          }
          if (lower.includes(clean)) score += 4
          if (score === 0) continue

          let role = "assistant"
          if (row.msgData) {
            try {
              const msgParsed = JSON.parse(row.msgData) as { role?: string }
              if (msgParsed.role) role = msgParsed.role
            } catch {
              // ignore
            }
          }
          const idx = Math.max(0, lower.indexOf(tokens[0]!))
          const start = Math.max(0, idx - 60)
          const snippet = `${start > 0 ? "…" : ""}${text.slice(start, start + 220).replace(/\s+/g, " ")}${start + 220 < text.length ? "…" : ""}`
          hits.push({
            sessionId: row.sessionId,
            sessionTitle: row.title || "Untitled session",
            directory: row.directory || "",
            role,
            timestamp: Number(row.createdAt || 0),
            snippet,
            score,
          })
        }
      }
    } catch {
      // ignore incompatible DB files
    } finally {
      try {
        db?.close()
      } catch {
        // ignore
      }
    }
  }

  hits.sort((a, b) => b.score - a.score || b.timestamp - a.timestamp)
  return hits.slice(0, Math.min(40, Math.max(1, limit)))
}

export function getGlobalTokenAnalytics(): GlobalTokenAnalytics {
  const dbs = discoverLocalSutradharDatabases()
  const modelMap = new Map<
    string,
    {
      model: string
      provider: string
      turns: number
      input: number
      output: number
      reasoning: number
      cacheRead: number
      total: number
      cost: number
    }
  >()
  const sessionMap = new Map<
    string,
    {
      id: string
      title: string
      directory: string
      updatedAt: number
      turns: number
      input: number
      output: number
      cacheRead: number
      total: number
      cost: number
    }
  >()
  const dayMap = new Map<
    string,
    { date: string; label: string; input: number; output: number; total: number; cost: number; turns: number }
  >()

  // Pre-seed last 14 days so the activity sparkline always has clean chronology
  const now = new Date()
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000)
    const key = d.toISOString().slice(0, 10)
    const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" })
    dayMap.set(key, { date: key, label, input: 0, output: 0, total: 0, cost: 0, turns: 0 })
  }

  let scannedDatabases = 0
  let totalTurns = 0
  let totalInput = 0
  let totalOutput = 0
  let totalReasoning = 0
  let totalCacheRead = 0
  let totalCacheWrite = 0
  let totalCost = 0
  const seenMessageIds = new Set<string>()

  for (const dbPath of dbs) {
    let db: DatabaseSync | undefined
    try {
      db = new DatabaseSync(dbPath, { readOnly: true })
      const tables = new Set(
        (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as Array<{ name: string }>).map(
          (r) => r.name,
        ),
      )
      if (!tables.has("session") || !tables.has("message")) continue
      scannedDatabases += 1

      const sessionMeta = new Map<string, { title: string; directory: string; updatedAt: number }>()
      const sessions = db
        .prepare("SELECT id, title, directory, time_updated AS updatedAt FROM session")
        .all() as Array<{ id: string; title: string; directory: string; updatedAt: number }>
      for (const s of sessions) {
        sessionMeta.set(s.id, {
          title: s.title || "Untitled chat",
          directory: s.directory || "",
          updatedAt: Number(s.updatedAt || 0),
        })
      }

      const messages = db
        .prepare("SELECT id, session_id AS sessionId, time_created AS createdAt, data FROM message")
        .all() as Array<{ id: string; sessionId: string; createdAt: number; data: string }>

      for (const row of messages) {
        if (seenMessageIds.has(row.id)) continue
        seenMessageIds.add(row.id)
        let parsed: Record<string, unknown>
        try {
          parsed = JSON.parse(row.data) as Record<string, unknown>
        } catch {
          continue
        }
        if (parsed.role !== "assistant") continue
        const tokens = (parsed.tokens ?? {}) as {
          input?: number
          output?: number
          reasoning?: number
          cache?: { read?: number; write?: number }
        }
        const input = Number(tokens.input ?? 0) || 0
        const output = Number(tokens.output ?? 0) || 0
        const reasoning = Number(tokens.reasoning ?? 0) || 0
        const cacheRead = Number(tokens.cache?.read ?? 0) || 0
        const cacheWrite = Number(tokens.cache?.write ?? 0) || 0
        const cost = Number(parsed.cost ?? 0) || 0
        const rowTotal = input + output + reasoning + cacheRead + cacheWrite
        if (rowTotal <= 0 && cost <= 0) continue

        totalTurns += 1
        totalInput += input
        totalOutput += output
        totalReasoning += reasoning
        totalCacheRead += cacheRead
        totalCacheWrite += cacheWrite
        totalCost += cost

        const modelID = typeof parsed.modelID === "string" && parsed.modelID ? parsed.modelID : "Unknown model"
        const providerID = typeof parsed.providerID === "string" && parsed.providerID ? parsed.providerID : "provider"
        const mKey = `${providerID}/${modelID}`
        const mAcc = modelMap.get(mKey) ?? {
          model: modelID,
          provider: providerID,
          turns: 0,
          input: 0,
          output: 0,
          reasoning: 0,
          cacheRead: 0,
          total: 0,
          cost: 0,
        }
        mAcc.turns += 1
        mAcc.input += input
        mAcc.output += output
        mAcc.reasoning += reasoning
        mAcc.cacheRead += cacheRead
        mAcc.total += rowTotal
        mAcc.cost += cost
        modelMap.set(mKey, mAcc)

        const meta = sessionMeta.get(row.sessionId)
        const sAcc = sessionMap.get(row.sessionId) ?? {
          id: row.sessionId,
          title: meta?.title || "Untitled chat",
          directory: meta?.directory || "",
          updatedAt: meta?.updatedAt || Number(row.createdAt || 0),
          turns: 0,
          input: 0,
          output: 0,
          cacheRead: 0,
          total: 0,
          cost: 0,
        }
        sAcc.turns += 1
        sAcc.input += input
        sAcc.output += output
        sAcc.cacheRead += cacheRead
        sAcc.total += rowTotal
        sAcc.cost += cost
        sessionMap.set(row.sessionId, sAcc)

        const createdMs = Number(row.createdAt || 0)
        if (createdMs > 0) {
          const dayKey = new Date(createdMs).toISOString().slice(0, 10)
          const dAcc = dayMap.get(dayKey)
          if (dAcc) {
            dAcc.input += input
            dAcc.output += output
            dAcc.total += rowTotal
            dAcc.cost += cost
            dAcc.turns += 1
          }
        }
      }
    } catch {
      // skip incompatible sqlite DB
    } finally {
      try {
        db?.close()
      } catch {
        // ignore
      }
    }
  }

  const grandTotal = totalInput + totalOutput + totalReasoning + totalCacheRead + totalCacheWrite
  const cacheBase = totalInput + totalCacheRead
  const cacheHitPct = cacheBase > 0 ? Math.round((totalCacheRead / cacheBase) * 100) : 0

  return {
    scannedDatabases,
    totals: {
      sessions: sessionMap.size,
      turns: totalTurns,
      input: totalInput,
      output: totalOutput,
      reasoning: totalReasoning,
      cacheRead: totalCacheRead,
      cacheWrite: totalCacheWrite,
      grandTotal,
      cost: totalCost,
      cacheHitPct,
    },
    byModel: [...modelMap.values()].sort((a, b) => b.total - a.total).slice(0, 16),
    daily: [...dayMap.values()],
    topSessions: [...sessionMap.values()].sort((a, b) => b.total - a.total).slice(0, 20),
  }
}
