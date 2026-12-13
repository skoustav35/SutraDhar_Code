import { createSignal } from "solid-js"

export const DEFAULT_AD_ROTATION_INTERVAL_MS = 60_000
export const TYPING_ACTIVE_WINDOW_MS = 12_000

const [agentWorkingFlag, setAgentWorkingFlag] = createSignal(false)
const [activeSessions, setActiveSessions] = createSignal<ReadonlySet<string>>(new Set())

let lastPromptTypingAt = 0
let typingListenerAttached = false
const activityListeners = new Set<() => void>()

function emitActivityStart() {
  for (const listener of activityListeners) {
    try {
      listener()
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeAdActivityStart(listener: () => void): () => void {
  activityListeners.add(listener)
  return () => activityListeners.delete(listener)
}

export function notifyAdUserTyping(now = Date.now()) {
  const wasActive = now - lastPromptTypingAt <= TYPING_ACTIVE_WINDOW_MS
  lastPromptTypingAt = now
  if (!wasActive) {
    emitActivityStart()
  }
}

export function setAdAgentWorking(working: boolean) {
  const prev = agentWorkingFlag()
  if (prev !== working) {
    setAgentWorkingFlag(working)
    if (working) emitActivityStart()
  }
}

export function setAdSessionWorking(sessionID: string, working: boolean) {
  if (!sessionID) return
  const current = activeSessions()
  const has = current.has(sessionID)
  if (working && !has) {
    const next = new Set(current)
    next.add(sessionID)
    setActiveSessions(next)
    if (current.size === 0) emitActivityStart()
  } else if (!working && has) {
    const next = new Set(current)
    next.delete(sessionID)
    setActiveSessions(next)
  }
}

export function isUserActivelyTypingNow(now = Date.now()): boolean {
  return lastPromptTypingAt > 0 && now - lastPromptTypingAt <= TYPING_ACTIVE_WINDOW_MS
}

export function isAgentWorkingNow(): boolean {
  return agentWorkingFlag() || activeSessions().size > 0
}

export function isAdActivityActiveNow(now = Date.now()): boolean {
  return isUserActivelyTypingNow(now) || isAgentWorkingNow()
}

export function resetAdActivityStateForTests() {
  lastPromptTypingAt = 0
  setAgentWorkingFlag(false)
  setActiveSessions(new Set<string>())
}

export function ensureGlobalPromptTypingListener() {
  if (typingListenerAttached || typeof document === "undefined") return
  typingListenerAttached = true
  const onPromptActivity = (e: Event) => {
    const target = e.target as HTMLElement | null
    if (!target) return
    const tag = target.tagName
    if (
      tag === "TEXTAREA" ||
      tag === "INPUT" ||
      target.isContentEditable ||
      Boolean(
        target.closest?.(
          '[data-component="prompt-input-v2"], [data-component="prompt-input"], [contenteditable="true"], [role="textbox"]',
        ),
      )
    ) {
      notifyAdUserTyping()
    }
  }
  document.addEventListener("input", onPromptActivity, { capture: true, passive: true })
  document.addEventListener("keydown", onPromptActivity, { capture: true, passive: true })
  document.addEventListener("compositionupdate", onPromptActivity, { capture: true, passive: true })
  document.addEventListener("paste", onPromptActivity, { capture: true, passive: true })
}

export interface ActiveRotationTickInput {
  readonly intervalMs: number
  readonly stepMs: number
  readonly isVisible: boolean
  readonly isActive: boolean
  readonly elapsedMs: number
}

export function advanceActiveRotationClock(input: ActiveRotationTickInput): {
  nextElapsedMs: number
  shouldRotate: boolean
} {
  if (!input.isVisible || !input.isActive) {
    return { nextElapsedMs: input.elapsedMs, shouldRotate: false }
  }
  const threshold = Math.max(DEFAULT_AD_ROTATION_INTERVAL_MS, input.intervalMs || DEFAULT_AD_ROTATION_INTERVAL_MS)
  const next = input.elapsedMs + Math.max(0, input.stepMs)
  if (next >= threshold) {
    return { nextElapsedMs: 0, shouldRotate: true }
  }
  return { nextElapsedMs: next, shouldRotate: false }
}
