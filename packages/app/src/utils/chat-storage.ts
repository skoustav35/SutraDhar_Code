import { pathKey } from "@/utils/path-key"

const STORAGE_KEY = "sutradhar.chat-mode-sessions.v1"

function readTracked(): Record<string, boolean> {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === "object") return parsed as Record<string, boolean>
  } catch {
    // Ignore storage failures in SSR or restricted environments.
  }
  return {}
}

function writeTracked(map: Record<string, boolean>) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // Ignore storage quota or SSR errors.
  }
}

export function trackChatSession(sessionID: string | undefined) {
  if (!sessionID) return
  const map = readTracked()
  if (map[sessionID]) return
  map[sessionID] = true
  writeTracked(map)
}

export function untrackChatSession(sessionID: string | undefined) {
  if (!sessionID) return
  const map = readTracked()
  if (!map[sessionID]) return
  delete map[sessionID]
  writeTracked(map)
}

export function getTrackedChatSessions(): Readonly<Record<string, boolean>> {
  return readTracked()
}

export function isTrackedChatSession(sessionID: string | undefined): boolean {
  if (!sessionID) return false
  return Boolean(readTracked()[sessionID])
}

export function getChatStorageDirectory(pathInfo?: { state?: string; home?: string }): string | undefined {
  const state = pathInfo?.state?.trim()
  if (state) {
    const normalized = state.replaceAll("\\", "/").replace(/\/+$/, "")
    return `${normalized}/chats`
  }
  const home = pathInfo?.home?.trim()
  if (home) {
    const normalized = home.replaceAll("\\", "/").replace(/\/+$/, "")
    return `${normalized}/.sutradhar/state/chats`
  }
  return undefined
}

export function isChatStorageDirectory(directory: string | undefined, chatDir?: string): boolean {
  if (!directory) return false
  const dirKey = pathKey(directory).toLowerCase()
  if (chatDir) {
    const chatKey = pathKey(chatDir).toLowerCase()
    if (dirKey === chatKey) return true
  }
  return (
    dirKey.endsWith("/.sutradhar/state/chats") ||
    dirKey.endsWith("/sutradhar/state/chats") ||
    dirKey.endsWith("/sutradhar/chats")
  )
}

export function isChatModeSession(
  session: { id?: string; directory?: string; agent?: string } | undefined,
  chatDir?: string,
  tracked?: Readonly<Record<string, boolean>>,
): boolean {
  if (!session) return false
  if (isChatStorageDirectory(session.directory, chatDir)) return true
  if (session.agent === "chat") return true
  if (session.id) {
    if (tracked ? Boolean(tracked[session.id]) : isTrackedChatSession(session.id)) return true
  }
  return false
}
