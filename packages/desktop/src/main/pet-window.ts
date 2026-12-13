import { BrowserWindow, screen } from "electron"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import type { ComputerLiveEvent } from "./computer-use/service"
import { getStore } from "./store"
import { allowWindowPermissions, getAllMainWindows, getLastFocusedWindow, loadRendererHtml } from "./windows"

const root = dirname(fileURLToPath(import.meta.url))
const PET_STORE_KEY = "sutradhar.pet.desktop.v1"

export type PetWindowConfig = {
  designId: string
  customName: string
  size: "compact" | "normal" | "large"
  anchor: "top-center" | "top-right" | "top-left" | "bottom-right" | "bottom-left"
  opacity: number
  expanded: boolean
  liveMode: boolean
  liveModel: string
  liveVoice: string
  liveScreenVision: boolean
  alwaysOnTop: boolean
  hideFromScreenshots: boolean
  autoOpenOnComputerUse: boolean
  voiceOutputEnabled: boolean
  voiceAutoSend: boolean
  voiceRate: number
  voiceURI: string
  theme: "paper" | "ink" | "auto"
}

const DEFAULT_CONFIG: PetWindowConfig = {
  designId: "kitsune",
  customName: "Sutradhar",
  size: "compact",
  anchor: "top-center",
  opacity: 0.98,
  expanded: false,
  liveMode: false,
  liveModel: "models/gemini-4-live",
  liveVoice: "Aoede",
  liveScreenVision: true,
  alwaysOnTop: true,
  hideFromScreenshots: true,
  autoOpenOnComputerUse: true,
  voiceOutputEnabled: true,
  voiceAutoSend: true,
  voiceRate: 1.04,
  voiceURI: "",
  theme: "ink",
}

export class PetWindowController {
  #win: BrowserWindow | null = null
  #config: PetWindowConfig
  #feed: Record<string, unknown> = {
    status: "idle",
    responseText:
      "Ready beside your workspace. Type or tap the mic anytime — I'll narrate replies and guide Computer Use live.",
    updatedAt: Date.now(),
  }
  #customPos: { x: number; y: number } | null = null
  #measuredSize: { width: number; height: number } | null = null
  #programmaticMove = false
  #dodgeTimer: ReturnType<typeof setTimeout> | undefined
  #topMostInterval: ReturnType<typeof setInterval> | undefined
  #onPromoteTopMost: ((hwnd: string | null) => void) | undefined

  constructor() {
    this.#config = this.#loadPersistedConfig()
  }

  setOnPromoteTopMost(fn: ((hwnd: string | null) => void) | undefined) {
    this.#onPromoteTopMost = fn
  }

  #getNativeHwnd(): string | null {
    const win = this.#win
    if (!win || win.isDestroyed()) return null
    try {
      const buf = win.getNativeWindowHandle()
      if (buf.length >= 8) return buf.readBigInt64LE(0).toString()
      if (buf.length >= 4) return String(buf.readUInt32LE(0))
    } catch {}
    return null
  }

  reassertTopMost() {
    const win = this.#win
    if (!win || win.isDestroyed() || this.#config.alwaysOnTop === false) return
    try {
      win.setAlwaysOnTop(true, "screen-saver", 1)
      win.moveTop()
    } catch {}
    const hwnd = this.#getNativeHwnd()
    if (hwnd) this.#onPromoteTopMost?.(hwnd)
  }

  #startTopMostWatchdog() {
    this.#stopTopMostWatchdog()
    this.#topMostInterval = setInterval(() => {
      const win = this.#win
      if (!win || win.isDestroyed() || !win.isVisible()) return
      this.reassertTopMost()
    }, 700)
  }

  #stopTopMostWatchdog() {
    if (this.#topMostInterval) {
      clearInterval(this.#topMostInterval)
      this.#topMostInterval = undefined
    }
  }

  #loadPersistedConfig(): PetWindowConfig {
    try {
      const raw = getStore().get(PET_STORE_KEY)
      if (!raw) return DEFAULT_CONFIG
      const parsed = typeof raw === "string" ? (JSON.parse(raw) as Partial<PetWindowConfig>) : (raw as Partial<PetWindowConfig>)
      const merged: PetWindowConfig = { ...DEFAULT_CONFIG, ...(parsed || {}) }
      // Always migrate legacy bottom-corner cartoon pet defaults onto the top-center Siri Island dock
      if (!parsed || parsed.anchor === "bottom-right") {
        merged.anchor = "top-center"
      }
      // Never auto-resume an old live mic session across app restarts
      merged.liveMode = false
      return merged
    } catch {
      return DEFAULT_CONFIG
    }
  }

  #persistConfig() {
    try {
      getStore().set(PET_STORE_KEY, JSON.stringify(this.#config))
    } catch {}
  }

  #targetDimensions() {
    if (this.#measuredSize && this.#measuredSize.width >= 240 && this.#measuredSize.height >= 64) {
      return {
        width: Math.min(620, Math.max(260, Math.ceil(this.#measuredSize.width))),
        height: Math.min(540, Math.max(76, Math.ceil(this.#measuredSize.height))),
      }
    }
    const cuObj = this.#feed.computerUse as { active?: boolean; paused?: boolean; plan?: { status?: string } } | undefined
    const hasCuStrip = Boolean(cuObj?.active || cuObj?.paused || cuObj?.plan?.status === "active")
    const isBusy = ["thinking", "streaming", "tool", "computer_use"].includes(String(this.#feed.status || ""))
    if (this.#config.liveMode) {
      if (!this.#config.expanded) {
        return { width: 468, height: 148 }
      }
      return { width: 520, height: 392 + (hasCuStrip ? 52 : 0) }
    }
    if (!this.#config.expanded) {
      return { width: hasCuStrip || isBusy ? 430 : 360, height: 106 }
    }
    const baseW = this.#config.size === "large" ? 540 : 522
    const baseH = (this.#config.size === "large" ? 456 : 436) + (hasCuStrip ? 52 : 0)
    return { width: baseW, height: baseH }
  }

  #computeAnchorBounds(anchor = this.#config.anchor) {
    const display = screen.getPrimaryDisplay()
    const wa = display.workArea
    const { width, height } = this.#targetDimensions()
    const topMargin = 2
    let x: number
    if (anchor === "top-center") {
      x = wa.x + Math.round((wa.width - width) / 2)
    } else if (anchor.includes("right")) {
      x = wa.x + wa.width - width - 16
    } else {
      x = wa.x + 16
    }
    const y = anchor.includes("bottom") ? wa.y + wa.height - height - 16 : wa.y + topMargin
    return { x: Math.round(x), y: Math.round(y), width, height }
  }

  #safeSetBounds(win: BrowserWindow, bounds: { x: number; y: number; width: number; height: number }) {
    // On Windows, frameless transparent windows with resizable=false ignore or clip setBounds() changes.
    // Unlock resizable + setContentSize + setBounds so every side has full breathing room at any DPI.
    const wasResizable = win.isResizable()
    try {
      if (!wasResizable) win.setResizable(true)
      win.setMinimumSize(100, 40)
      win.setMaximumSize(960, 760)
      win.setBounds(bounds, false)
      win.setContentSize(bounds.width, bounds.height, false)
      win.setPosition(bounds.x, bounds.y, false)
    } finally {
      if (!wasResizable) {
        try {
          win.setResizable(false)
        } catch {}
      }
    }
  }

  syncContentSize(width: number, height: number) {
    const win = this.#win
    if (!win || win.isDestroyed()) return
    const nextW = Math.min(640, Math.max(260, Math.ceil(width)))
    const nextH = Math.min(640, Math.max(76, Math.ceil(height)))
    if (
      this.#measuredSize &&
      Math.abs(this.#measuredSize.width - nextW) <= 2 &&
      Math.abs(this.#measuredSize.height - nextH) <= 2
    ) {
      return
    }
    this.#measuredSize = { width: nextW, height: nextH }
    this.#programmaticMove = true
    try {
      if (this.#config.anchor === "top-center" || !this.#customPos) {
        this.#safeSetBounds(win, this.#computeAnchorBounds())
      } else {
        this.#safeSetBounds(win, { x: this.#customPos.x, y: this.#customPos.y, width: nextW, height: nextH })
      }
    } finally {
      setTimeout(() => {
        this.#programmaticMove = false
      }, 80)
    }
  }

  #applyWindowTraits(reposition = false) {
    const win = this.#win
    if (!win || win.isDestroyed()) return
    win.setAlwaysOnTop(this.#config.alwaysOnTop !== false, "screen-saver", 1)
    try {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    } catch {}
    try {
      win.setContentProtection(this.#config.hideFromScreenshots !== false)
    } catch {}
    if (this.#config.alwaysOnTop !== false) {
      try {
        win.moveTop()
      } catch {}
      const hwnd = this.#getNativeHwnd()
      if (hwnd) this.#onPromoteTopMost?.(hwnd)
    } else {
      this.#onPromoteTopMost?.(null)
    }

    const { width, height } = this.#targetDimensions()
    this.#programmaticMove = true
    try {
      if (reposition || !this.#customPos || this.#config.anchor === "top-center") {
        const b = this.#computeAnchorBounds()
        this.#safeSetBounds(win, b)
      } else {
        this.#safeSetBounds(win, { x: this.#customPos.x, y: this.#customPos.y, width, height })
      }
    } finally {
      setTimeout(() => {
        this.#programmaticMove = false
      }, 90)
    }
  }

  status() {
    return {
      open: Boolean(this.#win && !this.#win.isDestroyed() && this.#win.isVisible()),
      config: this.#config,
      feed: this.#feed,
    }
  }

  setConfig(nextPartial: Partial<PetWindowConfig>) {
    const anchorChanged = Boolean(nextPartial.anchor && nextPartial.anchor !== this.#config.anchor)
    const layoutChanged =
      (nextPartial.expanded !== undefined && nextPartial.expanded !== this.#config.expanded) ||
      (nextPartial.liveMode !== undefined && nextPartial.liveMode !== this.#config.liveMode) ||
      (nextPartial.size !== undefined && nextPartial.size !== this.#config.size)
    this.#config = { ...this.#config, ...nextPartial }
    if (anchorChanged) this.#customPos = null
    if (layoutChanged) this.#measuredSize = null
    this.#persistConfig()
    this.#applyWindowTraits(anchorChanged || layoutChanged)
    this.#broadcastState()
    return this.status()
  }

  open(optionalConfig?: Partial<PetWindowConfig>) {
    if (optionalConfig && typeof optionalConfig === "object") {
      this.#config = { ...this.#config, ...optionalConfig }
      this.#persistConfig()
    }

    if (this.#win && !this.#win.isDestroyed()) {
      this.#applyWindowTraits(false)
      this.#win.showInactive()
      this.#sendToPet("pet-feed-updated", this.#feed)
      this.#broadcastState()
      return this.status()
    }

    const bounds = this.#computeAnchorBounds()
    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      resizable: false,
      minWidth: 140,
      minHeight: 44,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: "Sutradhar Live Dock",
      webPreferences: {
        preload: join(root, "../preload/index.js"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })

    this.#win = win
    allowWindowPermissions(win)

    win.on("move", () => {
      if (this.#programmaticMove || win.isDestroyed()) return
      const b = win.getBounds()
      this.#customPos = { x: b.x, y: b.y }
    })

    win.on("blur", () => {
      if (!win.isDestroyed() && this.#config.alwaysOnTop !== false) {
        setTimeout(() => this.reassertTopMost(), 40)
      }
    })

    win.on("closed", () => {
      this.#stopTopMostWatchdog()
      this.#onPromoteTopMost?.(null)
      if (this.#win === win) this.#win = null
      this.#broadcastState()
    })

    loadRendererHtml(win, "pet.html")

    win.once("ready-to-show", () => {
      if (win.isDestroyed()) return
      this.#applyWindowTraits(false)
      win.showInactive()
      this.reassertTopMost()
      this.#startTopMostWatchdog()
      this.#sendToPet("pet-state-changed", this.status())
      this.#sendToPet("pet-feed-updated", this.#feed)
      this.#broadcastState()
    })

    return { open: true, config: this.#config, feed: this.#feed }
  }

  close() {
    this.#stopTopMostWatchdog()
    this.#onPromoteTopMost?.(null)
    if (this.#dodgeTimer) {
      clearTimeout(this.#dodgeTimer)
      this.#dodgeTimer = undefined
    }
    const win = this.#win
    this.#win = null
    if (win && !win.isDestroyed()) {
      win.close()
    }
    this.#broadcastState()
    return { open: false, config: this.#config }
  }

  toggle(optionalConfig?: Partial<PetWindowConfig>) {
    if (this.#win && !this.#win.isDestroyed() && this.#win.isVisible()) {
      return this.close()
    }
    return this.open(optionalConfig)
  }

  publishFeed(feedPatch: Record<string, unknown>) {
    this.#feed = {
      ...this.#feed,
      ...feedPatch,
      updatedAt: Date.now(),
    }
    this.#applyWindowTraits(false)
    this.#sendToPet("pet-feed-updated", this.#feed)
  }

  /**
   * Auto-Dodge during Computer Use: if an OS pointer action lands near the Pet window,
   * hop to the opposite horizontal corner and momentarily pass mouse events through.
   */
  async dodgeIfOverlapping(point: { x: number; y: number }) {
    const win = this.#win
    if (!win || win.isDestroyed() || !win.isVisible()) return
    const b = win.getBounds()
    const pad = 26
    const overlaps =
      point.x >= b.x - pad &&
      point.x <= b.x + b.width + pad &&
      point.y >= b.y - pad &&
      point.y <= b.y + b.height + pad
    if (!overlaps) return

    if (this.#config.anchor === "top-center") {
      try {
        win.setIgnoreMouseEvents(true, { forward: true })
        const display = screen.getPrimaryDisplay()
        const wa = display.workArea
        const shiftRight = point.x < wa.x + wa.width / 2
        const dodgedX = shiftRight
          ? Math.min(wa.x + wa.width - b.width - 14, b.x + Math.round(b.width * 0.95))
          : Math.max(wa.x + 14, b.x - Math.round(b.width * 0.95))
        this.#programmaticMove = true
        win.setBounds({ x: dodgedX, y: b.y, width: b.width, height: b.height }, true)
        if (this.#dodgeTimer) clearTimeout(this.#dodgeTimer)
        this.#dodgeTimer = setTimeout(() => {
          this.#programmaticMove = false
          if (!win.isDestroyed()) {
            win.setIgnoreMouseEvents(false)
            this.#applyWindowTraits(true)
          }
        }, 420)
      } catch {}
      return
    }

    const flippedAnchor: PetWindowConfig["anchor"] = this.#config.anchor.includes("right")
      ? (this.#config.anchor.replace("right", "left") as PetWindowConfig["anchor"])
      : (this.#config.anchor.replace("left", "right") as PetWindowConfig["anchor"])

    this.#config = { ...this.#config, anchor: flippedAnchor }
    this.#customPos = null
    this.#applyWindowTraits(true)

    try {
      win.setIgnoreMouseEvents(true, { forward: true })
      if (this.#dodgeTimer) clearTimeout(this.#dodgeTimer)
      this.#dodgeTimer = setTimeout(() => {
        if (!win.isDestroyed()) win.setIgnoreMouseEvents(false)
      }, 260)
    } catch {}
  }

  /**
   * Direct real-time feed from ComputerUseService in Electron main so the Pet
   * updates every OS action & multi-step lookahead plan even when main UI is minimized.
   */
  handleComputerUseEvent(event: ComputerLiveEvent) {
    const activePlan = event.activePlan
    const planSummary = activePlan
      ? {
          goal: activePlan.goal,
          currentStepIndex: activePlan.currentStepIndex,
          totalSteps: activePlan.steps.length,
          currentIntent: activePlan.steps[activePlan.currentStepIndex]?.intent,
          expectedOutcome: activePlan.steps[activePlan.currentStepIndex]?.expectedOutcome,
          status: activePlan.status,
        }
      : null

    const isActiveAction = event.type === "action_start" || (event.type === "plan_updated" && activePlan?.status === "active")
    if (this.#config.autoOpenOnComputerUse && isActiveAction && (!this.#win || this.#win.isDestroyed())) {
      this.open()
    }

    const nextStatus = event.paused
      ? "paused"
      : event.type === "action_start"
        ? "computer_use"
        : (this.#feed.status as string) === "computer_use" && event.type === "action_done"
          ? "idle"
          : (this.#feed.status as string) || "idle"

    this.publishFeed({
      status: nextStatus,
      targetPoint: event.targetPoint,
      computerUse: {
        active: !event.paused && (event.type === "action_start" || activePlan?.status === "active"),
        paused: event.paused,
        pauseReason: event.pauseReason,
        latestAction: event.action,
        latestSummary: event.summary,
        plan: planSummary,
      },
    })
    // Immediately re-assert Win32 HWND_TOPMOST after any OS app launch / focus / action
    this.reassertTopMost()
    setTimeout(() => this.reassertTopMost(), 220)
    setTimeout(() => this.reassertTopMost(), 650)
  }

  forwardPromptToMain(text: string, source: "text" | "voice") {
    const mains = getAllMainWindows()
    const target = getLastFocusedWindow() ?? mains[0]
    if (target && !target.isDestroyed() && mains.includes(target)) {
      target.webContents.send("pet-prompt-from-pet", { text, source })
      return
    }
    for (const win of mains) {
      win.webContents.send("pet-prompt-from-pet", { text, source })
      break
    }
  }

  forwardActionToMain(action: "stop_generation" | "open_studio" | "focus_main" | "pause_cu" | "resume_cu") {
    const mains = getAllMainWindows()
    const target = getLastFocusedWindow() ?? mains[0]
    if (action === "focus_main" || action === "open_studio") {
      if (target && !target.isDestroyed()) {
        if (target.isMinimized()) target.restore()
        target.show()
        target.focus()
      }
    }
    if (target && !target.isDestroyed()) {
      target.webContents.send("pet-action-from-pet", { action })
    }
  }

  #sendToPet(channel: string, payload: unknown) {
    if (!this.#win || this.#win.isDestroyed() || this.#win.webContents.isDestroyed()) return
    this.#win.webContents.send(channel, payload)
  }

  #broadcastState() {
    const payload = this.status()
    this.#sendToPet("pet-state-changed", payload)
    for (const win of getAllMainWindows()) {
      if (!win.webContents.isDestroyed()) {
        win.webContents.send("pet-state-changed", payload)
      }
    }
  }
}
