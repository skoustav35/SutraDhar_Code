import { createSignal } from "solid-js"
import { usePlatform } from "@/context/platform"
import { useServer } from "@/context/server"
import { useLayout } from "@/context/layout"
import { useServerSync } from "@/context/server-sync"
import { isAppUpdateRequired } from "@/updater"
import { sanitizePublicErrorMessage } from "@/utils/server-errors"
import {
  formatReleaseDate,
  parseInlineSpans,
  parseReleaseNotes,
  type InlineSpan,
  type ReleaseBlock,
  type WhatsNewEntry,
  type WhatsNewPayload,
} from "./whats-new-parser"

export {
  formatReleaseDate,
  parseInlineSpans,
  parseReleaseNotes,
  type InlineSpan,
  type ReleaseBlock,
  type WhatsNewEntry,
  type WhatsNewPayload,
}

const SEEN_VERSION_STORAGE_KEY = "sutradhar:whats-new:seen-version"

function readSeenVersion(): string {
  try {
    return window.localStorage.getItem(SEEN_VERSION_STORAGE_KEY) || ""
  } catch {
    return ""
  }
}

function persistSeenVersion(version: string) {
  try {
    if (version.trim()) {
      window.localStorage.setItem(SEEN_VERSION_STORAGE_KEY, version.trim())
    }
  } catch {
    // ignore storage restrictions
  }
}

const [whatsNewData, setWhatsNewData] = createSignal<WhatsNewPayload | undefined>(undefined)
const [whatsNewLoading, setWhatsNewLoading] = createSignal(false)
const [whatsNewError, setWhatsNewError] = createSignal<string | undefined>(undefined)
const [seenVersion, setSeenVersion] = createSignal<string>(typeof window !== "undefined" ? readSeenVersion() : "")

let inflightFetch: Promise<WhatsNewPayload | undefined> | undefined
let lastFetchedAt = 0

export function useWhatsNew() {
  const server = useServer()
  const serverSync = useServerSync()
  const layout = useLayout()
  const platform = usePlatform()

  const refresh = async (opts?: { force?: boolean }): Promise<WhatsNewPayload | undefined> => {
    const force = Boolean(opts?.force)
    if (force && isAppUpdateRequired(platform.updater?.state())) {
      // Preserve update-gate invariant: serve already-cached notes when outdated instead of issuing network API calls.
      if (whatsNewData()) return whatsNewData()
    }
    if (!force && whatsNewData() && Date.now() - lastFetchedAt < 30_000) {
      return whatsNewData()
    }
    if (inflightFetch) return inflightFetch

    const conn = server.current
    if (!conn?.http?.url) {
      setWhatsNewError("Connect to a Sutradhar workspace to load release notes.")
      return whatsNewData()
    }

    setWhatsNewLoading(true)
    setWhatsNewError(undefined)

    inflightFetch = (async () => {
      try {
        const base = conn.http.url.replace(/\/+$/, "")
        const url = new URL(`${base}/studio/whats-new`)
        const dir =
          layout.home.selection()?.directory ||
          server.projects.list()[0]?.worktree ||
          serverSync().data.project[0]?.worktree ||
          serverSync().data.path?.directory ||
          ""
        if (dir) url.searchParams.set("directory", dir)
        if (platform.version) url.searchParams.set("currentVersion", platform.version)
        if (force && !isAppUpdateRequired(platform.updater?.state())) {
          url.searchParams.set("force", "true")
        }

        const headers: Record<string, string> = { Accept: "application/json" }
        if (conn.http.username && conn.http.password) {
          headers.Authorization = `Basic ${btoa(`${conn.http.username}:${conn.http.password}`)}`
        }
        const fetcher = platform.fetch ?? globalThis.fetch
        const res = await fetcher(url.toString(), { method: "GET", headers })
        if (!res.ok) {
          throw new Error(`Unable to load release notes (${res.status}).`)
        }
        const payload = (await res.json()) as WhatsNewPayload
        setWhatsNewData(payload)
        lastFetchedAt = Date.now()
        return payload
      } catch (err) {
        setWhatsNewError(sanitizePublicErrorMessage(err instanceof Error ? err.message : String(err)))
        return whatsNewData()
      } finally {
        setWhatsNewLoading(false)
        inflightFetch = undefined
      }
    })()

    return inflightFetch
  }

  const markSeen = () => {
    const version = whatsNewData()?.latestVersion?.trim()
    if (!version) return
    setSeenVersion(version)
    persistSeenVersion(version)
  }

  const hasUnread = () => {
    const payload = whatsNewData()
    if (!payload) return false
    const hasNotes = Boolean(payload.latestNotes.trim() || payload.entries.length > 0)
    if (!hasNotes) return false
    return seenVersion() !== payload.latestVersion.trim()
  }

  return {
    data: whatsNewData,
    loading: whatsNewLoading,
    error: whatsNewError,
    seenVersion,
    hasUnread,
    refresh,
    markSeen,
  }
}
