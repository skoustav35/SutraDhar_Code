export interface WhatsNewEntry {
  readonly version: string
  readonly title?: string
  readonly notes: string
  readonly publishedAt: number
  readonly mandatory?: boolean
}

export interface WhatsNewPayload {
  readonly ok: boolean
  readonly currentVersion: string
  readonly latestVersion: string
  readonly hasUpdate: boolean
  readonly latestTitle: string
  readonly latestNotes: string
  readonly updatedAt: number
  readonly mandatory?: boolean
  readonly entries: readonly WhatsNewEntry[]
  readonly fetchedAt: number
}

export type InlineSpan = {
  readonly kind: "text" | "bold" | "code"
  readonly text: string
}

export type ReleaseBlock =
  | { readonly kind: "heading"; readonly level: 1 | 2 | 3; readonly spans: readonly InlineSpan[] }
  | { readonly kind: "bullet"; readonly spans: readonly InlineSpan[]; readonly marker?: string }
  | { readonly kind: "paragraph"; readonly spans: readonly InlineSpan[] }

export function parseInlineSpans(line: string): InlineSpan[] {
  const spans: InlineSpan[] = []
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = pattern.exec(line)) !== null) {
    if (match.index > lastIndex) {
      spans.push({ kind: "text", text: line.slice(lastIndex, match.index) })
    }
    const token = match[0]
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      spans.push({ kind: "bold", text: token.slice(2, -2) })
    } else if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      spans.push({ kind: "code", text: token.slice(1, -1) })
    } else {
      spans.push({ kind: "text", text: token })
    }
    lastIndex = match.index + token.length
  }
  if (lastIndex < line.length) {
    spans.push({ kind: "text", text: line.slice(lastIndex) })
  }
  return spans.length > 0 ? spans : [{ kind: "text", text: line }]
}

export function parseReleaseNotes(markdown: string): ReleaseBlock[] {
  const cleaned = markdown.replace(/\r\n/g, "\n").trim()
  if (!cleaned) return []
  const blocks: ReleaseBlock[] = []
  const lines = cleaned.split("\n")

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue

    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/)
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1].length) as 1 | 2 | 3
      blocks.push({ kind: "heading", level, spans: parseInlineSpans(headingMatch[2].trim()) })
      continue
    }

    const bulletMatch = line.match(/^(?:[-*•]|(\d+)\.)\s+(.+)$/)
    if (bulletMatch) {
      blocks.push({
        kind: "bullet",
        marker: bulletMatch[1] ? `${bulletMatch[1]}.` : undefined,
        spans: parseInlineSpans(bulletMatch[2].trim()),
      })
      continue
    }

    blocks.push({ kind: "paragraph", spans: parseInlineSpans(line) })
  }
  return blocks
}

export function formatReleaseDate(timestamp: number): string {
  if (!timestamp || !Number.isFinite(timestamp) || timestamp <= 0) return "Recently published"
  const diffMs = Date.now() - timestamp
  if (diffMs >= 0 && diffMs < 60_000) return "Just now"
  if (diffMs >= 0 && diffMs < 3_600_000) {
    const mins = Math.max(1, Math.floor(diffMs / 60_000))
    return `${mins} min${mins === 1 ? "" : "s"} ago`
  }
  if (diffMs >= 0 && diffMs < 86_400_000) {
    const hrs = Math.max(1, Math.floor(diffMs / 3_600_000))
    return `${hrs} hour${hrs === 1 ? "" : "s"} ago`
  }
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(timestamp))
  } catch {
    return new Date(timestamp).toDateString()
  }
}
