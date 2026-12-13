import type { ComputerRect } from "./protocol"

export interface GroundableControl {
  readonly ref: string
  readonly windowId: string
  readonly path: number[]
  readonly name?: string
  readonly role?: string
  readonly value?: string
  readonly automationId?: string
  readonly helpText?: string
  readonly acceleratorKey?: string
  readonly enabled?: boolean
  readonly offscreen?: boolean
  readonly hasFocus?: boolean
  readonly toggleState?: string
  readonly selected?: boolean
  readonly bounds?: ComputerRect
  readonly clickPoint?: { x: number; y: number }
  readonly actions?: string[]
  readonly source?: "uia" | "ocr" | "som"
}

export interface OcrWordBox {
  readonly text: string
  readonly x: number
  readonly y: number
  readonly bounds?: ComputerRect
}

export interface OcrLineBox {
  readonly text: string
  readonly x: number
  readonly y: number
  readonly bounds?: ComputerRect
  readonly words?: readonly OcrWordBox[]
}

export interface GroundedMatch {
  readonly ref?: string
  readonly source: "ref" | "uia-cached" | "uia-live" | "ocr-phrase" | "ocr-word" | "ocr-line"
  readonly score: number
  readonly label: string
  readonly role?: string
  readonly x: number
  readonly y: number
  readonly bounds?: ComputerRect
  readonly control?: GroundableControl
}

const INTERACTIVE_ROLES = new Set([
  "button",
  "splitbutton",
  "menuitem",
  "tabitem",
  "hyperlink",
  "edit",
  "combobox",
  "checkbox",
  "radiobutton",
  "listitem",
  "treeitem",
  "dataitem",
  "slider",
  "document",
])

const INPUT_ROLES = new Set(["edit", "combobox", "document", "spinner"])

export function normalizeRole(role?: string): string {
  return (role ?? "").replace(/^ControlType\./i, "").trim().toLowerCase()
}

export function normalizeSearchText(text?: string): string {
  return (text ?? "")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^a-z0-9@._/+ -]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export function tokenizeSearchText(text?: string): string[] {
  const norm = normalizeSearchText(text)
  if (!norm) return []
  return norm.split(" ").filter((t) => t.length > 0)
}

export function controlClickPoint(control: GroundableControl): { x: number; y: number } | undefined {
  if (
    control.clickPoint &&
    Number.isFinite(control.clickPoint.x) &&
    Number.isFinite(control.clickPoint.y) &&
    (control.clickPoint.x !== 0 || control.clickPoint.y !== 0)
  ) {
    return { x: Math.round(control.clickPoint.x), y: Math.round(control.clickPoint.y) }
  }
  const b = control.bounds
  if (b && b.width > 0 && b.height > 0) {
    return {
      x: Math.round(b.x + b.width / 2),
      y: Math.round(b.y + b.height / 2),
    }
  }
  return undefined
}

/**
 * Scores a desktop control against a natural-language target query + optional role hint.
 * Designed so non-vision / text-first models (like DeepSeek) accurately hit the right button
 * instead of matching a random static label or container.
 */
export function scoreDesktopControl(
  control: GroundableControl,
  queryRaw: string,
  options?: { roleHint?: string; preferInput?: boolean },
): number {
  const query = normalizeSearchText(queryRaw)
  if (!query) return 0
  const queryTokens = tokenizeSearchText(queryRaw)
  const role = normalizeRole(control.role)

  const nameNorm = normalizeSearchText(control.name)
  const autoIdNorm = normalizeSearchText(control.automationId)
  const helpNorm = normalizeSearchText(control.helpText)
  const valueNorm = normalizeSearchText(control.value)

  let textScore = 0
  const evaluateField = (field: string, weight: number) => {
    if (!field) return
    if (field === query) {
      textScore = Math.max(textScore, 120 * weight)
      return
    }
    if (field.startsWith(`${query} `) || field.endsWith(` ${query}`) || field.includes(` ${query} `)) {
      textScore = Math.max(textScore, 96 * weight)
      return
    }
    if (field.startsWith(query)) {
      textScore = Math.max(textScore, 84 * weight)
      return
    }
    if (field.includes(query)) {
      // Penalize very long container labels where query is a tiny substring
      const ratio = Math.min(1, query.length / Math.max(query.length, field.length))
      textScore = Math.max(textScore, (58 + ratio * 24) * weight)
      return
    }
    if (queryTokens.length > 0) {
      const fieldTokens = new Set(field.split(" "))
      let exactTokenHits = 0
      let partialTokenHits = 0
      for (const tok of queryTokens) {
        if (fieldTokens.has(tok)) exactTokenHits++
        else if (tok.length >= 2 && field.includes(tok)) partialTokenHits++
      }
      const coverage = (exactTokenHits + partialTokenHits * 0.6) / queryTokens.length
      if (coverage >= 0.6) {
        textScore = Math.max(textScore, (42 + coverage * 36) * weight)
      }
    }
  }

  evaluateField(nameNorm, 1.0)
  evaluateField(autoIdNorm, 0.92)
  evaluateField(helpNorm, 0.78)
  evaluateField(valueNorm, options?.preferInput ? 0.85 : 0.55)

  if (textScore <= 0) return 0

  let bonus = 0

  // Role hint matching
  const roleHint = normalizeRole(options?.roleHint)
  if (roleHint) {
    if (role === roleHint || role.includes(roleHint) || roleHint.includes(role)) {
      bonus += 34
    } else if (role) {
      bonus -= 22
    }
  }

  // Prefer actionable controls over passive static Text/Pane/Group labels
  if (options?.preferInput) {
    if (INPUT_ROLES.has(role)) bonus += 32
    else if (INTERACTIVE_ROLES.has(role)) bonus += 8
    else bonus -= 18
  } else {
    if (INTERACTIVE_ROLES.has(role)) bonus += 24
    else if (role === "text" || role === "pane" || role === "group" || role === "window") bonus -= 14
  }

  if ((control.actions?.length ?? 0) > 0) bonus += 12
  if (control.enabled === false) bonus -= 40
  if (control.offscreen === true) bonus -= 28

  const pt = controlClickPoint(control)
  if (!pt) bonus -= 35

  // Penalize giant full-window containers that happen to contain matching text
  if (control.bounds && control.bounds.width > 900 && control.bounds.height > 450 && !INPUT_ROLES.has(role)) {
    bonus -= 30
  }

  return Math.max(0, Math.round(textScore + bonus))
}

export function rankDesktopControls(
  controls: Iterable<GroundableControl>,
  queryRaw: string,
  options?: { roleHint?: string; preferInput?: boolean; minScore?: number; limit?: number },
): GroundedMatch[] {
  const minScore = options?.minScore ?? 40
  const limit = options?.limit ?? 8
  const scored: GroundedMatch[] = []

  for (const control of controls) {
    const score = scoreDesktopControl(control, queryRaw, options)
    if (score < minScore) continue
    const pt = controlClickPoint(control)
    if (!pt) continue
    scored.push({
      ref: control.ref,
      source: control.source === "ocr" ? "ocr-line" : "uia-cached",
      score,
      label: control.name?.trim() || control.automationId?.trim() || control.value?.trim() || control.ref,
      role: control.role,
      x: pt.x,
      y: pt.y,
      bounds: control.bounds,
      control,
    })
  }

  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, limit)
}

/**
 * Slides across consecutive WinRT OCR word boxes inside each line so multi-word buttons
 * (like "Sign In" or "Save Changes") resolve to the exact center of those exact words,
 * NOT the center of an entire wide toolbar line.
 */
export function findPhraseMatchesInOcr(lines: readonly OcrLineBox[], queryRaw: string, limit = 10): GroundedMatch[] {
  const queryNorm = normalizeSearchText(queryRaw)
  const queryTokens = tokenizeSearchText(queryRaw)
  if (!queryNorm || queryTokens.length === 0) return []

  const matches: GroundedMatch[] = []

  for (const line of lines) {
    const words = line.words ?? []
    let matchedInsideWords = false

    if (words.length > 0) {
      const normWords = words.map((w) => normalizeSearchText(w.text))

      // 1. Exact consecutive multi-word span match
      const spanLen = queryTokens.length
      for (let i = 0; i <= normWords.length - spanLen; i++) {
        let exact = true
        for (let k = 0; k < spanLen; k++) {
          if (normWords[i + k] !== queryTokens[k]) {
            exact = false
            break
          }
        }
        if (exact) {
          const slice = words.slice(i, i + spanLen)
          const box = mergeWordBounds(slice)
          if (box) {
            matchedInsideWords = true
            matches.push({
              source: spanLen > 1 ? "ocr-phrase" : "ocr-word",
              score: 118,
              label: slice.map((w) => w.text).join(" "),
              role: "OcrText",
              x: Math.round(box.x + box.width / 2),
              y: Math.round(box.y + box.height / 2),
              bounds: box,
            })
          }
        }
      }

      // 2. Partial/substring single-word or compact span match
      if (!matchedInsideWords) {
        for (let i = 0; i < words.length; i++) {
          const wNorm = normWords[i]!
          if (!wNorm) continue
          if (wNorm === queryNorm || (queryTokens.length === 1 && wNorm.includes(queryNorm))) {
            const w = words[i]!
            matchedInsideWords = true
            matches.push({
              source: "ocr-word",
              score: wNorm === queryNorm ? 110 : 86,
              label: w.text,
              role: "OcrText",
              x: Math.round(w.x),
              y: Math.round(w.y),
              bounds: w.bounds,
            })
          }
        }
      }
    }

    // 3. Line-level fallback
    if (!matchedInsideWords) {
      const lineNorm = normalizeSearchText(line.text)
      if (lineNorm.includes(queryNorm)) {
        const ratio = Math.min(1, queryNorm.length / Math.max(queryNorm.length, lineNorm.length))
        matches.push({
          source: "ocr-line",
          score: Math.round(62 + ratio * 30),
          label: line.text.slice(0, 100),
          role: "OcrText",
          x: Math.round(line.x),
          y: Math.round(line.y),
          bounds: line.bounds,
        })
      }
    }
  }

  matches.sort((a, b) => b.score - a.score)
  return matches.slice(0, limit)
}

function mergeWordBounds(words: readonly OcrWordBox[]): ComputerRect | undefined {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  for (const w of words) {
    if (w.bounds && w.bounds.width > 0 && w.bounds.height > 0) {
      minX = Math.min(minX, w.bounds.x)
      minY = Math.min(minY, w.bounds.y)
      maxX = Math.max(maxX, w.bounds.x + w.bounds.width)
      maxY = Math.max(maxY, w.bounds.y + w.bounds.height)
    } else if (Number.isFinite(w.x) && Number.isFinite(w.y)) {
      minX = Math.min(minX, w.x - 10)
      minY = Math.min(minY, w.y - 8)
      maxX = Math.max(maxX, w.x + 10)
      maxY = Math.max(maxY, w.y + 8)
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || maxX <= minX || maxY <= minY) return undefined
  return {
    x: Math.round(minX),
    y: Math.round(minY),
    width: Math.round(maxX - minX),
    height: Math.round(maxY - minY),
  }
}

export function classifySpatialZone(
  bounds: ComputerRect | undefined,
  windowBounds: ComputerRect | undefined,
): "Top/Toolbar" | "Left" | "Center" | "Right" | "Bottom" {
  if (!bounds || !windowBounds || windowBounds.width <= 0 || windowBounds.height <= 0) return "Center"
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2
  const relX = (cx - windowBounds.x) / windowBounds.width
  const relY = (cy - windowBounds.y) / windowBounds.height
  if (relY < 0.16) return "Top/Toolbar"
  if (relY > 0.86) return "Bottom"
  if (relX < 0.24) return "Left"
  if (relX > 0.76) return "Right"
  return "Center"
}
