import { createTwoFilesPatch, diffLines } from "diff"
import { Effect, Semaphore } from "effect"
import { FSUtil } from "@sutradhar/core/fs-util"
import { Hash } from "@sutradhar/core/util/hash"
import { LSP } from "@/lsp/lsp"
import type { Snapshot } from "@/snapshot"

const MAX_SESSIONS = 128
const MAX_FILES_PER_SESSION = 512
const MAX_PROJECT_DIAGNOSTICS_FILES = 5

const fileLocks = new Map<string, Semaphore.Semaphore>()

export function lockFile(filePath: string): Semaphore.Semaphore {
  const resolved = FSUtil.normalizePath(FSUtil.resolve(filePath))
  const hit = fileLocks.get(resolved)
  if (hit) return hit
  const next = Semaphore.makeUnsafe(1)
  fileLocks.set(resolved, next)
  return next
}

interface RecordedFileSnapshot {
  size?: number
  hash?: string
  readAt: number
}

const sessionReads = new Map<string, Map<string, RecordedFileSnapshot>>()

function extractSize(stat: unknown): number | undefined {
  if (!stat || typeof stat !== "object") return undefined
  const size = (stat as Record<string, unknown>).size
  if (typeof size === "number" && Number.isFinite(size)) return size
  if (typeof size === "bigint") return Number(size)
  return undefined
}

function sessionMap(sessionID: string): Map<string, RecordedFileSnapshot> {
  let map = sessionReads.get(sessionID)
  if (map) return map
  if (sessionReads.size >= MAX_SESSIONS) {
    const oldest = sessionReads.keys().next().value
    if (oldest) sessionReads.delete(oldest)
  }
  map = new Map()
  sessionReads.set(sessionID, map)
  return map
}

export const FileState = {
  record(sessionID: string, filePath: string, stat?: unknown, contentText?: string) {
    if (!sessionID) return
    const size = extractSize(stat)
    const hash = contentText !== undefined ? Hash.fast(contentText) : undefined
    if (size === undefined && hash === undefined) return
    const key = FSUtil.normalizePath(FSUtil.resolve(filePath))
    const map = sessionMap(sessionID)
    if (map.size >= MAX_FILES_PER_SESSION && !map.has(key)) {
      const oldest = map.keys().next().value
      if (oldest) map.delete(oldest)
    }
    map.set(key, { size, hash, readAt: Date.now() })
  },

  wasRead(sessionID: string, filePath: string): boolean {
    if (!sessionID) return false
    const key = FSUtil.normalizePath(FSUtil.resolve(filePath))
    return sessionReads.get(sessionID)?.has(key) ?? false
  },

  checkStale(sessionID: string, filePath: string, stat: unknown, contentText?: string): string | undefined {
    if (!sessionID) return undefined
    const key = FSUtil.normalizePath(FSUtil.resolve(filePath))
    const prev = sessionReads.get(sessionID)?.get(key)
    if (!prev) return undefined
    if (prev.hash !== undefined && contentText !== undefined) {
      if (Hash.fast(contentText) !== prev.hash) {
        return `File content changed on disk since you last read it (${filePath}). Re-read the file before modifying it to avoid overwriting external changes.`
      }
      return undefined
    }
    const size = extractSize(stat)
    if (prev.size !== undefined && size !== undefined && size !== prev.size) {
      return `File size changed on disk since you last read it (${filePath}). Re-read the file before modifying it to avoid overwriting external changes.`
    }
    return undefined
  },
}

export function trimDiff(diff: string): string {
  const lines = diff.split("\n")
  const contentLines = lines.filter(
    (line) =>
      (line.startsWith("+") || line.startsWith("-") || line.startsWith(" ")) &&
      !line.startsWith("---") &&
      !line.startsWith("+++"),
  )

  if (contentLines.length === 0) return diff

  let min = Infinity
  for (const line of contentLines) {
    const content = line.slice(1)
    if (content.trim().length > 0) {
      const match = content.match(/^(\s*)/)
      if (match) min = Math.min(min, match[1].length)
    }
  }
  if (min === Infinity || min === 0) return diff
  return lines
    .map((line) => {
      if (
        (line.startsWith("+") || line.startsWith("-") || line.startsWith(" ")) &&
        !line.startsWith("---") &&
        !line.startsWith("+++")
      ) {
        return line[0] + line.slice(1).slice(min)
      }
      return line
    })
    .join("\n")
}

export function buildFileDiffStats(
  filePath: string,
  contentOld: string,
  contentNew: string,
  status: "added" | "modified" = "modified",
): { diff: string; filediff: Snapshot.FileDiff } {
  const normOld = contentOld.replaceAll("\r\n", "\n")
  const normNew = contentNew.replaceAll("\r\n", "\n")
  const diff = trimDiff(createTwoFilesPatch(filePath, filePath, normOld, normNew))

  let additions = 0
  let deletions = 0
  for (const change of diffLines(normOld, normNew)) {
    if (change.added) additions += change.count || 0
    if (change.removed) deletions += change.count || 0
  }

  return {
    diff,
    filediff: {
      file: filePath,
      patch: diff,
      additions,
      deletions,
      status,
    },
  }
}

export const collectProjectDiagnostics = Effect.fn("FileTool.collectProjectDiagnostics")(function* (
  lsp: LSP.Interface,
  filePath: string,
  includeOtherFiles = true,
) {
  yield* lsp.touchFile(filePath, "document")
  const diagnostics = yield* lsp.diagnostics()
  const normalizedFilePath = FSUtil.normalizePath(filePath)
  let output = ""
  let projectDiagnosticsCount = 0

  for (const [file, issues] of Object.entries(diagnostics)) {
    const current = file === normalizedFilePath
    if (!current && (!includeOtherFiles || projectDiagnosticsCount >= MAX_PROJECT_DIAGNOSTICS_FILES)) continue
    const block = LSP.Diagnostic.report(current ? filePath : file, issues)
    if (!block) continue
    if (current) {
      output += `\n\nLSP errors detected in this file, please fix:\n${block}`
      continue
    }
    projectDiagnosticsCount++
    output += `\n\nLSP errors detected in other files:\n${block}`
  }

  return { diagnostics, report: output }
})
