import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import path from "node:path"
import { Global } from "./global"

export type ChatSessionRecord = {
  readonly id: string
  readonly title: string
  readonly directory: string
  readonly agent?: string
  readonly created: number
  readonly updated: number
}

const normalize = (value: string) => {
  const cleaned = value.replaceAll("\\", "/").replace(/\/+$/, "") || "/"
  return process.platform === "win32" ? cleaned.toLowerCase() : cleaned
}

export function getChatStorageDir() {
  const dir = Global.Path.chats
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

export function isChatDirectory(directory?: string | null) {
  if (!directory) return false
  const key = normalize(directory)
  const expected = normalize(Global.Path.chats)
  return key === expected || key.endsWith("/.sutradhar/state/chats") || key.endsWith("/sutradhar/chats")
}

function indexPath() {
  return path.join(getChatStorageDir(), "sessions.json")
}

function readIndex(): Record<string, ChatSessionRecord> {
  const file = indexPath()
  if (!existsSync(file)) return {}
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8"))
    if (parsed && typeof parsed === "object") return parsed as Record<string, ChatSessionRecord>
  } catch {
    // Ignore corrupt index and rebuild on next write.
  }
  return {}
}

function writeIndex(records: Record<string, ChatSessionRecord>) {
  const dir = getChatStorageDir()
  const file = path.join(dir, "sessions.json")
  writeFileSync(file, JSON.stringify(records, null, 2), "utf8")
}

export const ChatStore = {
  dir: getChatStorageDir,
  isChatDirectory,
  list(): ChatSessionRecord[] {
    return Object.values(readIndex()).sort((a, b) => b.updated - a.updated)
  },
  upsert(record: ChatSessionRecord) {
    try {
      const dir = getChatStorageDir()
      const index = readIndex()
      index[record.id] = record
      writeIndex(index)
      writeFileSync(path.join(dir, `${record.id}.json`), JSON.stringify(record, null, 2), "utf8")
    } catch {
      // Non-fatal mirror write.
    }
  },
  remove(sessionID: string) {
    try {
      const dir = getChatStorageDir()
      const index = readIndex()
      if (sessionID in index) {
        delete index[sessionID]
        writeIndex(index)
      }
      const file = path.join(dir, `${sessionID}.json`)
      if (existsSync(file)) unlinkSync(file)
    } catch {
      // Non-fatal mirror cleanup.
    }
  },
}
