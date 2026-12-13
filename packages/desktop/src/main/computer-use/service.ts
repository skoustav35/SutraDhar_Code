import { randomBytes, randomUUID } from "node:crypto"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { homedir } from "node:os"
import { join } from "node:path"
import { clipboard } from "electron"
import { ManagedBrowserController } from "./browser"

const RUNTIME_FILE = join(homedir(), ".sutradhar", "state", "computer-use-runtime.json")
import { WindowsComputerHelper } from "./windows-helper"
import { executeInbuiltBrowserAgentCommand } from "../inbuilt-browser"
import {
  asNumber,
  asString,
  isRecord,
  observationId,
  type ComputerCapabilities,
  type ComputerControl,
  type ComputerObservation,
  type ComputerRect,
  type ComputerResponse,
} from "./protocol"
import {
  classifySpatialZone,
  controlClickPoint,
  findPhraseMatchesInOcr,
  rankDesktopControls,
  type GroundableControl,
  type GroundedMatch,
  type OcrLineBox,
  type OcrWordBox,
} from "./grounding"

const MAX_REQUEST_BYTES = 2 * 1024 * 1024

type DesktopNode = {
  path: number[]
  name?: string
  role?: string
  value?: string
  description?: string
  enabled?: boolean
  bounds?: ComputerRect
  actions?: string[]
}

type DesktopSnapshot = {
  observationId: string
  windowId: string
  bounds?: ComputerRect
  nodes: Map<string, DesktopNode>
  text: string
}

type Logger = {
  log(message: string, metadata?: Record<string, unknown>): void
  warn(message: string, metadata?: Record<string, unknown>): void
  error(message: string, metadata?: Record<string, unknown>): void
}

export type ComputerPlanStep = {
  step: number
  intent: string
  tool?: string
  target?: string
  expectedOutcome?: string
  fallback?: string
  risk?: "low" | "medium" | "high"
  status: "pending" | "in_progress" | "completed" | "replanned"
}

export type ComputerActivePlan = {
  id: string
  goal: string
  currentState?: string
  reflection?: string
  currentStepIndex: number
  steps: ComputerPlanStep[]
  status: "active" | "completed" | "paused"
  updatedAt: number
}

export type ComputerLiveEvent = {
  type: "action_start" | "action_done" | "plan_updated" | "paused" | "resumed"
  action: string
  summary: string
  source?: "desktop" | "browser"
  ok?: boolean
  durationMs?: number
  targetPoint?: { x: number; y: number }
  paused: boolean
  pauseReason?: string
  activePlan?: ComputerActivePlan | null
  timestamp: number
}

type ComputerAuditEntry = {
  id: string
  timestamp: number
  source: "desktop" | "browser"
  action: string
  summary: string
  ok: boolean
  durationMs: number
  screenshotDataUrl?: string
}

export class ComputerUseService {
  readonly browser = new ManagedBrowserController()
  readonly windows = new WindowsComputerHelper()
  #server: Server | undefined
  #startPromise: Promise<Record<string, string>> | undefined
  #token = ""
  #url = ""
  #desktopSnapshots = new Map<string, DesktopSnapshot>()
  #latestComputerRefs = new Map<string, GroundableControl>()
  #latestOcrLines: OcrLineBox[] = []
  #latestWindowId = "focused-window"
  #latestWindowBounds: ComputerRect | undefined
  #lastCaptureFrame:
    | { x: number; y: number; width: number; height: number; imageWidth: number; imageHeight: number }
    | undefined
  #clipboardSlots = new Map<string, { text: string; sourceWindow?: string; savedAt: number }>()
  #clipboardHistory: Array<{ text: string; savedAt: number; source?: string }> = []
  #auditLog: ComputerAuditEntry[] = []
  #activePlan: ComputerActivePlan | null = null
  #listeners = new Set<(event: ComputerLiveEvent) => void>()
  #beforePointerAction: ((point: { x: number; y: number }) => Promise<void> | void) | undefined
  #lastScreenHash = ""
  #paused = false
  #pauseReason = ""
  #handoffs = new Map<string, string>()
  #logger: Logger

  constructor(logger: Logger = { log: () => {}, warn: () => {}, error: () => {} }) {
    this.#logger = logger
  }

  onActivity(listener: (event: ComputerLiveEvent) => void) {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  setBeforePointerAction(fn: ((point: { x: number; y: number }) => Promise<void> | void) | undefined) {
    this.#beforePointerAction = fn
  }

  promoteTopMostHwnd(hwnd: string | null) {
    if (process.platform !== "win32") return
    void this.windows.request("promote_topmost", { hwnd: hwnd ?? "0" }, 4_000).catch(() => undefined)
  }

  getActivePlan() {
    return this.#activePlan
  }

  #emitActivity(event: Omit<ComputerLiveEvent, "paused" | "pauseReason" | "activePlan" | "timestamp">) {
    const full: ComputerLiveEvent = {
      ...event,
      paused: this.#paused,
      pauseReason: this.#pauseReason || undefined,
      activePlan: this.#activePlan,
      timestamp: Date.now(),
    }
    for (const listener of this.#listeners) {
      try {
        listener(full)
      } catch {}
    }
  }

  async #preparePointer(x?: number, y?: number) {
    if (x === undefined || y === undefined || !this.#beforePointerAction) return
    try {
      await this.#beforePointerAction({ x, y })
    } catch {}
  }

  async start() {
    if (this.#server) return this.env()
    if (this.#startPromise) return this.#startPromise

    this.#startPromise = (async () => {
      this.#token = randomBytes(32).toString("hex")
      if (process.platform === "win32") {
        await this.windows.start().catch((error) => {
          this.#logger.warn("windows computer helper unavailable", { error: String(error) })
        })
      }

      this.#server = createServer((request, response) => {
        void this.#handle(request, response)
      })
      try {
        await new Promise<void>((resolve, reject) => {
          const server = this.#server
          if (!server) return reject(new Error("Computer-use service was not initialized"))
          const onError = (error: Error) => {
            server.off("listening", onListening)
            reject(error)
          }
          const onListening = () => {
            server.off("error", onError)
            resolve()
          }
          server.once("error", onError)
          server.once("listening", onListening)
          server.listen(0, "127.0.0.1")
        })
        const address = this.#server.address()
        if (!address || typeof address === "string")
          throw new Error("Computer-use service did not receive a loopback address")
        this.#url = `http://127.0.0.1:${address.port}`
        try {
          mkdirSync(join(homedir(), ".sutradhar", "state"), { recursive: true })
          writeFileSync(
            RUNTIME_FILE,
            JSON.stringify({ url: this.#url, token: this.#token, pid: process.pid, updatedAt: Date.now() }),
            "utf8",
          )
        } catch (err) {
          this.#logger.warn("failed to persist computer-use runtime file", { error: String(err) })
        }
        this.#logger.log("computer-use service ready", { url: this.#url, platform: process.platform })
        return this.env()
      } catch (error) {
        const server = this.#server
        this.#server = undefined
        this.#url = ""
        await new Promise<void>((resolve) => {
          if (!server) return resolve()
          server.close(() => resolve())
        })
        throw error
      }
    })().finally(() => {
      this.#startPromise = undefined
    })

    return this.#startPromise
  }

  env() {
    return {
      SUTRADHAR_COMPUTER_USE_URL: this.#url,
      SUTRADHAR_COMPUTER_USE_TOKEN: this.#token,
    }
  }

  pause(reason = "Paused by user") {
    this.#paused = true
    this.#pauseReason = reason
    if (this.#activePlan && this.#activePlan.status === "active") {
      this.#activePlan = { ...this.#activePlan, status: "paused", updatedAt: Date.now() }
    }
    if (process.platform === "win32") {
      void this.windows.request("hud_hide", {}).catch(() => undefined)
    }
    this.#recordAudit("pause", reason, true, 0)
    this.#emitActivity({ type: "paused", action: "pause", summary: reason, ok: true, durationMs: 0 })
    return { paused: true, reason }
  }

  resume() {
    this.#paused = false
    this.#pauseReason = ""
    if (this.#activePlan && this.#activePlan.status === "paused") {
      this.#activePlan = { ...this.#activePlan, status: "active", updatedAt: Date.now() }
    }
    this.#recordAudit("resume", "Resumed by user", true, 0)
    this.#emitActivity({ type: "resumed", action: "resume", summary: "Resumed by user", ok: true, durationMs: 0 })
    return { paused: false }
  }

  clearAuditLog() {
    this.#auditLog = []
    return { cleared: true }
  }

  async capturePreview() {
    if (process.platform !== "win32") {
      throw new Error("Live desktop visual capture is currently supported on Windows")
    }
    return this.#computerCommand("som_capture", { maxWidth: 1120 })
  }

  async captureLiveJpegFrame(maxWidth = 960, quality = 64) {
    if (process.platform !== "win32") {
      throw new Error("Live screen capture is currently supported on Windows")
    }
    const res = await this.windows.request("screenshot_jpeg", { maxWidth, quality }, 12_000)
    if (!res.ok || !isRecord(res.data)) {
      throw new Error(res.error ?? "Failed to capture live JPEG frame")
    }
    const raw = res.data
    const capX = asNumber(raw.x) ?? 0
    const capY = asNumber(raw.y) ?? 0
    const capW = asNumber(raw.width) ?? 0
    const capH = asNumber(raw.height) ?? 0
    const imgW = asNumber(raw.imageWidth) ?? capW
    const imgH = asNumber(raw.imageHeight) ?? capH
    if (capW > 0 && capH > 0 && imgW > 0 && imgH > 0) {
      this.#lastCaptureFrame = { x: capX, y: capY, width: capW, height: capH, imageWidth: imgW, imageHeight: imgH }
    }
    return {
      ok: true,
      mime: "image/jpeg",
      base64: asString(raw.data) ?? "",
      width: capW,
      height: capH,
      imageWidth: imgW,
      imageHeight: imgH,
      cursorX: asNumber(raw.cursorX),
      cursorY: asNumber(raw.cursorY),
    }
  }

  async executeLiveTool(name: string, args: Record<string, unknown> = {}) {
    if (name.startsWith("browser_")) {
      const action = name.replace(/^browser_/, "")
      return executeInbuiltBrowserAgentCommand(action, args)
    }
    const action = name.replace(/^computer_/, "")
    return this.#computerCommand(action, args)
  }

  #resolveCoordinate(x: number, y: number, coordSpace?: string): { x: number; y: number } {
    const space = (coordSpace ?? "screen").toLowerCase().trim()
    const frame = this.#lastCaptureFrame
    if (space === "normalized_1000" || space === "normalized" || space === "norm1000") {
      const fx = frame?.x ?? 0
      const fy = frame?.y ?? 0
      const fw = frame?.width ?? 1920
      const fh = frame?.height ?? 1080
      return {
        x: Math.round(fx + (Math.max(0, Math.min(1000, x)) / 1000) * fw),
        y: Math.round(fy + (Math.max(0, Math.min(1000, y)) / 1000) * fh),
      }
    }
    if (space === "image" && frame && frame.imageWidth > 0 && frame.imageHeight > 0) {
      return {
        x: Math.round(frame.x + (x / frame.imageWidth) * frame.width),
        y: Math.round(frame.y + (y / frame.imageHeight) * frame.height),
      }
    }
    return { x: Math.round(x), y: Math.round(y) }
  }

  #tessellateShapesToStrokes(
    rawShapes: Record<string, unknown>[],
    coordSpace?: string,
  ): Array<{ points: Array<{ x: number; y: number }>; button?: string; stepPx?: number; stepDelayMs?: number }> {
    const strokes: Array<{ points: Array<{ x: number; y: number }>; button?: string; stepPx?: number; stepDelayMs?: number }> = []
    const mapPt = (px: number, py: number) => this.#resolveCoordinate(px, py, coordSpace)

    for (const shape of rawShapes) {
      const type = (asString(shape.type) ?? "").toLowerCase().trim()
      const button = asString(shape.button) ?? "left"
      const stepPx = asNumber(shape.stepPx)
      const stepDelayMs = asNumber(shape.stepDelayMs)

      if (type === "line") {
        const x1 = asNumber(shape.x1)
        const y1 = asNumber(shape.y1)
        const x2 = asNumber(shape.x2)
        const y2 = asNumber(shape.y2)
        if (x1 !== undefined && y1 !== undefined && x2 !== undefined && y2 !== undefined) {
          strokes.push({ points: [mapPt(x1, y1), mapPt(x2, y2)], button, stepPx, stepDelayMs })
        }
      } else if (type === "rect" || type === "rectangle" || type === "square") {
        const x = asNumber(shape.x) ?? asNumber(shape.x1)
        const y = asNumber(shape.y) ?? asNumber(shape.y1)
        const w = asNumber(shape.width) ?? (asNumber(shape.x2) !== undefined && x !== undefined ? asNumber(shape.x2)! - x : undefined)
        const h = asNumber(shape.height) ?? (asNumber(shape.y2) !== undefined && y !== undefined ? asNumber(shape.y2)! - y : w)
        if (x !== undefined && y !== undefined && w !== undefined && h !== undefined) {
          strokes.push({
            points: [mapPt(x, y), mapPt(x + w, y), mapPt(x + w, y + h), mapPt(x, y + h), mapPt(x, y)],
            button,
            stepPx,
            stepDelayMs,
          })
        }
      } else if (type === "circle" || type === "ellipse" || type === "arc") {
        const cx = asNumber(shape.cx) ?? asNumber(shape.x)
        const cy = asNumber(shape.cy) ?? asNumber(shape.y)
        const rx = asNumber(shape.rx) ?? asNumber(shape.radius) ?? asNumber(shape.r)
        const ry = asNumber(shape.ry) ?? rx
        if (cx !== undefined && cy !== undefined && rx !== undefined && ry !== undefined && rx > 0 && ry > 0) {
          const startDeg = asNumber(shape.startAngleDeg) ?? 0
          const endDeg = asNumber(shape.endAngleDeg) ?? 360
          const segments = Math.max(16, Math.min(96, asNumber(shape.segments) ?? Math.round(Math.max(rx, ry) * 0.45)))
          const pts: Array<{ x: number; y: number }> = []
          for (let i = 0; i <= segments; i++) {
            const deg = startDeg + ((endDeg - startDeg) * i) / segments
            const rad = (deg * Math.PI) / 180
            pts.push(mapPt(cx + rx * Math.cos(rad), cy + ry * Math.sin(rad)))
          }
          strokes.push({ points: pts, button, stepPx: stepPx ?? 3, stepDelayMs })
        }
      } else if (type === "triangle") {
        const x1 = asNumber(shape.x1)
        const y1 = asNumber(shape.y1)
        const x2 = asNumber(shape.x2)
        const y2 = asNumber(shape.y2)
        const x3 = asNumber(shape.x3)
        const y3 = asNumber(shape.y3)
        if (x1 !== undefined && y1 !== undefined && x2 !== undefined && y2 !== undefined && x3 !== undefined && y3 !== undefined) {
          strokes.push({
            points: [mapPt(x1, y1), mapPt(x2, y2), mapPt(x3, y3), mapPt(x1, y1)],
            button,
            stepPx,
            stepDelayMs,
          })
        }
      } else if (type === "star") {
        const cx = asNumber(shape.cx) ?? asNumber(shape.x)
        const cy = asNumber(shape.cy) ?? asNumber(shape.y)
        const outerR = asNumber(shape.outerRadius) ?? asNumber(shape.radius) ?? asNumber(shape.r)
        const innerR = asNumber(shape.innerRadius) ?? (outerR ? outerR * 0.42 : undefined)
        const spikes = Math.max(3, Math.min(16, Math.round(asNumber(shape.spikes) ?? 5)))
        if (cx !== undefined && cy !== undefined && outerR && innerR) {
          const pts: Array<{ x: number; y: number }> = []
          for (let i = 0; i <= spikes * 2; i++) {
            const r = i % 2 === 0 ? outerR : innerR
            const rad = (-Math.PI / 2) + (i * Math.PI) / spikes
            pts.push(mapPt(cx + r * Math.cos(rad), cy + r * Math.sin(rad)))
          }
          strokes.push({ points: pts, button, stepPx, stepDelayMs })
        }
      } else if (type === "bezier") {
        const rawPts = arrayOfRecords(shape.points)
          .map((p) => ({ x: asNumber(p.x), y: asNumber(p.y) }))
          .filter((p): p is { x: number; y: number } => p.x !== undefined && p.y !== undefined)
        if (rawPts.length >= 3) {
          const p0 = rawPts[0]!
          const p1 = rawPts[1]!
          const p2 = rawPts[2]!
          const p3 = rawPts[3]
          const steps = Math.max(14, Math.min(64, asNumber(shape.segments) ?? 28))
          const pts: Array<{ x: number; y: number }> = []
          for (let i = 0; i <= steps; i++) {
            const t = i / steps
            const u = 1 - t
            const bx = p3
              ? u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x
              : u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x
            const by = p3
              ? u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y
              : u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y
            pts.push(mapPt(bx, by))
          }
          strokes.push({ points: pts, button, stepPx: stepPx ?? 3, stepDelayMs })
        }
      } else if (type === "polygon" || type === "polyline" || type === "path") {
        const pts = arrayOfRecords(shape.points)
          .map((p) => ({ x: asNumber(p.x), y: asNumber(p.y) }))
          .filter((p): p is { x: number; y: number } => p.x !== undefined && p.y !== undefined)
          .map((p) => mapPt(p.x, p.y))
        if (pts.length >= 2) {
          if (type === "polygon" && (pts[0]!.x !== pts[pts.length - 1]!.x || pts[0]!.y !== pts[pts.length - 1]!.y)) {
            pts.push(pts[0]!)
          }
          strokes.push({ points: pts, button, stepPx, stepDelayMs })
        }
      }
    }
    return strokes
  }

  #extractScreenshotDataUrl(result: Record<string, unknown>): string | undefined {
    const dataUrl = asString(result.dataUrl)
    if (dataUrl && dataUrl.startsWith("data:image/")) return dataUrl
    const b64 = asString(result.base64) ?? asString(result.imageBase64) ?? asString(result.pngBase64)
    if (b64 && b64.length > 64) return `data:image/png;base64,${b64}`
    return undefined
  }

  #recordAudit(
    action: string,
    summary: string,
    ok: boolean,
    durationMs: number,
    source: "desktop" | "browser" = "desktop",
    screenshotDataUrl?: string,
  ) {
    this.#auditLog.unshift({
      id: `cu_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      source,
      action,
      summary: summary.slice(0, 140),
      ok,
      durationMs,
      screenshotDataUrl,
    })
    if (this.#auditLog.length > 80) this.#auditLog.length = 80
    // Keep at most 12 embedded visual frames in RAM
    let visualCount = 0
    for (const entry of this.#auditLog) {
      if (entry.screenshotDataUrl) {
        visualCount += 1
        if (visualCount > 12) entry.screenshotDataUrl = undefined
      }
    }
  }

  #pushClipboardHistory(text: string, source?: string) {
    if (!text) return
    this.#clipboardHistory = this.#clipboardHistory.filter((item) => item.text !== text)
    this.#clipboardHistory.unshift({ text: text.slice(0, 8000), savedAt: Date.now(), source })
    if (this.#clipboardHistory.length > 20) this.#clipboardHistory.length = 20
  }

  #showHud(label: string) {
    if (process.platform !== "win32") return
    void this.windows.request("hud_show", { text: `${label}  •  Ctrl+Alt+Esc to pause`, durationMs: 3600 }).catch(() => undefined)
  }

  async status() {
    const health =
      process.platform === "win32" ? await this.windows.request("health", {}).catch(() => undefined) : undefined
    const healthData = health?.ok && isRecord(health.data) ? health.data : undefined
    const desktop = Boolean(healthData)
    const ocrAvailable = Boolean(healthData?.ocrAvailable)
    return {
      ready: Boolean(this.#server),
      endpoint: this.#url,
      paused: this.#paused,
      pauseReason: this.#pauseReason || undefined,
      browser: { ready: Boolean(this.#server), backend: "electron-cdp" },
      desktop: {
        ready: desktop,
        backend: desktop ? (asString(healthData?.backend) ?? "windows-uia-ocr") : null,
        platform: process.platform,
        ocrAvailable,
        features: desktop
          ? [
              "Forward-Thinking Horizon Planner",
              "Smart Self-Healing Actions",
              "Minimum-Jerk Human Motion",
              "Windows UIA",
              ...(ocrAvailable ? ["WinRT OCR"] : []),
              "Set-of-Mark",
              "Dual-Window Split",
              "Cross-Window Transfer",
              "Named Clipboard Vault",
              "Guarded Speculative Batch",
              "Ctrl+Alt+Esc Kill-Switch",
            ]
          : [],
      },
      clipboardSlotCount: this.#clipboardSlots.size,
      activePlan: this.#activePlan,
      auditLog: this.#auditLog.slice(0, 60),
    }
  }

  async stop() {
    await this.browser.stop()
    await this.windows.stop()
    try {
      rmSync(RUNTIME_FILE, { force: true })
    } catch {}
    const server = this.#server
    this.#server = undefined
    this.#desktopSnapshots.clear()
    this.#handoffs.clear()
    if (!server) return
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  async #handle(request: IncomingMessage, response: ServerResponse) {
    response.setHeader("content-type", "application/json; charset=utf-8")
    response.setHeader("cache-control", "no-store")
    if (request.method !== "POST") {
      this.#send(response, 405, {
        ok: false,
        error: "Computer-use service only accepts POST requests",
        code: "method_not_allowed",
      })
      return
    }
    if (request.socket.remoteAddress !== "127.0.0.1" && request.socket.remoteAddress !== "::1") {
      this.#send(response, 403, {
        ok: false,
        error: "Computer-use service only accepts loopback requests",
        code: "forbidden",
      })
      return
    }
    if (request.headers["x-sutradhar-computer-use-version"] !== "1") {
      this.#send(response, 400, {
        ok: false,
        error: "Unsupported computer-use protocol version",
        code: "unsupported_version",
      })
      return
    }
    const authorization = request.headers.authorization
    if (authorization !== `Bearer ${this.#token}`) {
      this.#send(response, 401, {
        ok: false,
        error: "Computer-use service authentication failed",
        code: "unauthorized",
      })
      return
    }

    try {
      const body = await readBody(request)
      const payload = body ? JSON.parse(body) : {}
      const pathname = new URL(request.url ?? "/", this.#url || "http://127.0.0.1").pathname
      const result = await this.#dispatch(pathname.replace(/^\/v1\/?/, ""), isRecord(payload) ? payload : {})
      this.#send(response, 200, result)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.#logger.warn("computer-use request failed", { path: request.url, error: message })
      this.#send(response, 400, { ok: false, error: message, code: "request_failed", retryable: false })
    }
  }

  async #dispatch(path: string, payload: Record<string, unknown>): Promise<ComputerResponse> {
    if (path.startsWith("inbuilt-browser/")) {
      const action = path.slice("inbuilt-browser/".length)
      const startedAt = Date.now()
      const hint =
        asString(payload.url) ||
        asString(payload.ref) ||
        asString(payload.selector) ||
        asString(payload.text)?.slice(0, 36) ||
        asString(payload.key) ||
        action
      try {
        const data = await executeInbuiltBrowserAgentCommand(action, payload)
        this.#recordAudit(
          `browser_${action}`,
          hint,
          data.ok !== false,
          Date.now() - startedAt,
          "browser",
          this.#extractScreenshotDataUrl(data),
        )
        return { ok: data.ok !== false, data, error: typeof data.error === "string" ? data.error : undefined }
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error)
        this.#recordAudit(`browser_${action}`, `${hint} — ${msg}`, false, Date.now() - startedAt, "browser")
        throw error
      }
    }
    if (path.startsWith("computer/")) {
      const action = path.slice("computer/".length)
      const data = await this.#computerCommand(action, payload)
      return { ok: data.ok !== false, data, error: typeof data.error === "string" ? data.error : undefined }
    }
    if (path === "capabilities") return { ok: true, data: await this.#capabilities() }
    if (path === "observe") return this.#observe(payload)
    if (path === "action") return this.#action(payload)
    if (path === "handoff") {
      const sessionID = required(payload, "sessionID")
      const reason = asString(payload.reason) ?? "User takeover requested"
      this.#handoffs.set(sessionID, reason)
      return { ok: true, data: { handedOff: true, paused: true, reason } }
    }
    if (path === "verify") return this.#verify(payload)
    throw new Error(`Unknown computer-use endpoint: ${path}`)
  }

  async #capabilities(): Promise<ComputerCapabilities> {
    const desktopAvailable =
      process.platform === "win32" && Boolean(await this.windows.request("health", {}).catch(() => undefined))
    return {
      version: 2,
      surfaces: [
        {
          surface: "browser",
          available: true,
          backend: "electron-cdp",
          actions: [
            "observe",
            "tabs",
            "navigate",
            "click",
            "fill",
            "select",
            "key",
            "scroll",
            "wait",
            "close",
            "verify",
          ],
        },
        {
          surface: "desktop",
          available: desktopAvailable,
          backend: desktopAvailable ? "windows-uia" : undefined,
          actions: desktopAvailable
            ? ["windows", "observe", "focus", "click", "type", "key", "scroll", "drag", "wait", "verify"]
            : [],
          limitations: desktopAvailable
            ? []
            : ["Windows computer helper is unavailable on this platform or failed its health check"],
        },
      ],
      features: [
        "semantic-targets",
        "fresh-observation-ids",
        "postcondition-verification",
        "user-handoff",
        "redacted-audit",
      ],
    }
  }

  async #observe(payload: Record<string, unknown>): Promise<ComputerResponse> {
    const surface = asString(payload.surface)
    const sessionID = asString(payload.sessionID) ?? `anonymous_${randomUUID()}`
    this.#handoffs.delete(sessionID)
    if (surface === "browser") {
      const observation = await this.browser.observe(sessionID, {
        includeScreenshot: payload.includeScreenshot !== false,
        includeAccessibility: payload.includeAccessibility !== false,
      })
      return { ok: true, observationId: observation.observationId, data: observation }
    }
    if (surface === "desktop") return this.#desktopObserve(sessionID, payload)
    throw new Error("Computer-use observation requires surface browser or desktop")
  }

  async #action(payload: Record<string, unknown>): Promise<ComputerResponse> {
    const surface = asString(payload.surface)
    const name = asString(payload.action)
    const sessionID = asString(payload.sessionID) ?? `anonymous_${randomUUID()}`
    if (!surface || !name) throw new Error("Computer-use action requires surface and action")
    const handoffReason = this.#handoffs.get(sessionID)
    if (handoffReason)
      throw new Error(
        `Computer-use session is paused for user takeover: ${handoffReason}; observe again after takeover`,
      )
    this.#logger.log("computer-use action", { surface, action: name, sessionID })
    if (surface === "browser") return this.#browserAction(sessionID, name, payload)
    if (surface === "desktop") return this.#desktopAction(sessionID, name, payload)
    throw new Error("Computer-use action requires surface browser or desktop")
  }

  async #browserAction(sessionID: string, name: string, payload: Record<string, unknown>): Promise<ComputerResponse> {
    let data: unknown
    if (name === "navigate") data = await this.browser.navigate(sessionID, asString(payload.url) ?? "")
    else if (name === "click")
      data = await this.browser.click(sessionID, {
        observationId: required(payload, "observationId"),
        target: required(payload, "target"),
        clickCount: asNumber(payload.clickCount),
        button: asString(payload.button),
      })
    else if (name === "fill") {
      const target = required(payload, "target")
      const text = required(payload, "text")
      assertSafeEntry(target, text)
      data = await this.browser.fill(sessionID, { observationId: required(payload, "observationId"), target, text })
    } else if (name === "select")
      data = await this.browser.select(sessionID, {
        observationId: required(payload, "observationId"),
        target: required(payload, "target"),
        option: required(payload, "option"),
      })
    else if (name === "key")
      data = await this.browser.key(sessionID, {
        observationId: required(payload, "observationId"),
        key: required(payload, "key"),
        modifiers: arrayOfStrings(payload.modifiers),
      })
    else if (name === "scroll")
      data = await this.browser.scroll(sessionID, {
        observationId: required(payload, "observationId"),
        direction: required(payload, "direction"),
        amount: asNumber(payload.amount) ?? 600,
      })
    else if (name === "wait") data = await this.browser.wait(sessionID, asNumber(payload.milliseconds) ?? 300)
    else if (name === "tabs") data = { tabs: this.browser.list(sessionID) }
    else if (name === "close") {
      await this.browser.close(sessionID)
      data = { closed: true }
    } else throw new Error(`Unsupported browser action: ${name}`)
    const observationIdValue = isRecord(data) && typeof data.observationId === "string" ? data.observationId : undefined
    return { ok: true, observationId: observationIdValue, data }
  }

  async #desktopObserve(sessionID: string, payload: Record<string, unknown>): Promise<ComputerResponse> {
    if (process.platform !== "win32") throw new Error("Native desktop control is currently available on Windows only")
    const response = await this.windows.request("observe", {
      window: payload.window,
      includeScreenshot: payload.includeScreenshot !== false,
    })
    if (!response.ok) throw new Error(response.error ?? "Windows observation failed")
    const raw = isRecord(response.data) ? response.data : {}
    const observation = desktopObservation(sessionID, raw)
    const nodes = Array.isArray(raw.nodes) ? raw.nodes : []
    const mapped = new Map<string, DesktopNode>()
    for (let index = 0; index < nodes.length; index++) {
      const node = nodes[index]
      if (!isRecord(node) || !Array.isArray(node.path)) continue
      const ref = `desktop_${observation.observationId}_${index + 1}`
      mapped.set(ref, {
        path: node.path.filter((value): value is number => typeof value === "number"),
        name: asString(node.name),
        role: asString(node.role),
        value: asString(node.value),
        description: asString(node.automationId),
        enabled: node.enabled !== false,
        bounds: rect(node.bounds),
        actions: arrayOfStrings(node.actions),
      })
    }
    observation.controls = [...mapped.entries()].map(([ref, node]) => ({ ref, ...node }))
    observation.text = desktopText(observation.controls)
    const window = isRecord(raw.window) ? raw.window : {}
    const windowId = asString(window.id) ?? "focused-window"
    const windowBounds = rect(window.bounds)
    this.#desktopSnapshots.set(sessionID, {
      observationId: observation.observationId,
      windowId,
      bounds: windowBounds,
      nodes: mapped,
      text: desktopText(observation.controls),
    })
    return { ok: true, observationId: observation.observationId, data: observation }
  }

  async #desktopAction(sessionID: string, name: string, payload: Record<string, unknown>): Promise<ComputerResponse> {
    if (process.platform !== "win32") throw new Error("Native desktop control is currently available on Windows only")
    if (name === "windows") {
      const response = await this.windows.request("windows", {})
      if (!response.ok) throw new Error(response.error ?? "Windows enumeration failed")
      return { ok: true, data: response.data }
    }
    if (name === "focus") {
      const response = await this.windows.request("focus", { window: asString(payload.window) ?? "focused-window" })
      if (!response.ok) throw new Error(response.error ?? "Desktop focus failed")
      return this.#desktopObserve(sessionID, {
        window: response.data && isRecord(response.data) ? response.data.focused : payload.window,
        includeScreenshot: true,
      })
    }

    const snapshot = this.#desktopSnapshots.get(sessionID)
    const observation = required(payload, "observationId")
    if (!snapshot || snapshot.observationId !== observation)
      throw new Error("Desktop observation is stale; observe again")
    const target = asString(payload.target)
    const node = target ? snapshot.nodes.get(target) : undefined
    const request: Record<string, unknown> = { window: snapshot.windowId }
    if (node) request.path = node.path
    if (name === "click") {
      request.x = asNumber(payload.x) ?? (node?.bounds ? node.bounds.x + node.bounds.width / 2 : undefined)
      request.y = asNumber(payload.y) ?? (node?.bounds ? node.bounds.y + node.bounds.height / 2 : undefined)
      if (request.x === undefined || request.y === undefined)
        throw new Error("Desktop target has no usable click point")
      if (!node && snapshot.bounds && !pointInRect(request.x as number, request.y as number, snapshot.bounds))
        throw new Error("Desktop click is outside the latest observed window bounds")
      request.button = asString(payload.button) ?? "left"
      request.clickCount = asNumber(payload.clickCount) ?? 1
    } else if (name === "type") {
      const text = required(payload, "text")
      assertSafeEntry(asString(payload.target) ?? "focused desktop control", text)
      request.text = text
    } else if (name === "key") {
      request.key = required(payload, "key")
      request.modifiers = arrayOfStrings(payload.modifiers)
    } else if (name === "scroll") {
      request.deltaX = asNumber(payload.deltaX) ?? 0
      request.deltaY = asNumber(payload.deltaY) ?? 600
    } else if (name === "drag") {
      request.path = payload.path
      if (snapshot.bounds) {
        for (const point of arrayOfRecords(payload.path)) {
          const x = asNumber(point.x)
          const y = asNumber(point.y)
          if (x === undefined || y === undefined || !pointInRect(x, y, snapshot.bounds))
            throw new Error("Desktop drag leaves the latest observed window bounds")
        }
      }
    } else if (name === "wait") {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(50, Math.min(5000, asNumber(payload.milliseconds) ?? 300))),
      )
      return this.#desktopObserve(sessionID, { window: snapshot.windowId, includeScreenshot: true })
    } else throw new Error(`Unsupported desktop action: ${name}`)

    const response = await this.windows.request(name === "type" ? "type" : name, request)
    if (!response.ok) throw new Error(response.error ?? `Desktop ${name} failed`)
    return this.#desktopObserve(sessionID, { window: snapshot.windowId, includeScreenshot: true })
  }

  async #verify(payload: Record<string, unknown>): Promise<ComputerResponse> {
    const surface = asString(payload.surface)
    const sessionID = required(payload, "sessionID")
    const assertions = arrayOfStrings(payload.assertions)
    if (!assertions.length) throw new Error("Verification requires at least one assertion")
    if (surface === "browser") return { ok: true, data: await this.browser.verify(sessionID, assertions) }
    if (surface !== "desktop") throw new Error("Verification requires surface browser or desktop")
    const snapshot = this.#desktopSnapshots.get(sessionID)
    if (!snapshot || snapshot.observationId !== required(payload, "observationId"))
      throw new Error("Desktop observation is stale; observe again")
    const results = assertions.map((assertion) => ({
      assertion,
      passed: snapshot.text.toLowerCase().includes(assertion.toLowerCase()),
    }))
    return {
      ok: true,
      data: { passed: results.every((item) => item.passed), results, observationId: snapshot.observationId },
    }
  }

  async #computerCommand(action: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const startedAt = Date.now()
    const summaryHint =
      asString(payload.intent) ||
      asString(payload.goal) ||
      asString(payload.window) ||
      asString(payload.target) ||
      asString(payload.sourceWindow) ||
      asString(payload.text)?.slice(0, 32) ||
      asString(payload.key) ||
      action
    const startPoint =
      asNumber(payload.x) !== undefined && asNumber(payload.y) !== undefined
        ? { x: asNumber(payload.x)!, y: asNumber(payload.y)! }
        : undefined
    this.#emitActivity({
      type: "action_start",
      action,
      summary: summaryHint,
      source: "desktop",
      targetPoint: startPoint,
    })
    try {
      const result = await this.#computerCommandInner(action, payload)
      const durationMs = Date.now() - startedAt
      this.#recordAudit(
        action,
        summaryHint,
        result.ok !== false,
        durationMs,
        "desktop",
        this.#extractScreenshotDataUrl(result),
      )
      const endPoint =
        asNumber(result.x) !== undefined && asNumber(result.y) !== undefined
          ? { x: asNumber(result.x)!, y: asNumber(result.y)! }
          : startPoint
      this.#emitActivity({
        type: "action_done",
        action,
        summary: summaryHint,
        source: "desktop",
        ok: result.ok !== false,
        durationMs,
        targetPoint: endPoint,
      })
      return result
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      const durationMs = Date.now() - startedAt
      this.#recordAudit(action, `${summaryHint} — ${msg}`, false, durationMs, "desktop")
      this.#emitActivity({
        type: "action_done",
        action,
        summary: `${summaryHint} — ${msg}`,
        source: "desktop",
        ok: false,
        durationMs,
        targetPoint: startPoint,
      })
      throw error
    }
  }

  async #computerCommandInner(action: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    // Allow handoff/resume/read-only inspection even when paused, block mutating actions when paused
    if (action === "handoff") {
      const op = (asString(payload.action) ?? "pause").toLowerCase()
      if (op === "resume") {
        return { ok: true, ...this.resume() }
      }
      const reason = asString(payload.reason) ?? "Human takeover requested by agent"
      return { ok: true, ...this.pause(reason), message: `Paused for user takeover: ${reason}` }
    }

    const mutating = [
      "window_manage",
      "workspace_arrange",
      "launch_app",
      "click",
      "move",
      "drag",
      "draw",
      "type",
      "press_key",
      "scroll",
      "transfer",
      "batch",
      "smart_action",
    ].includes(action)

    if (this.#paused && mutating) {
      throw new Error(
        `Computer Use is currently paused (${this.#pauseReason || "Paused by user"}). Resume from Settings -> Computer Use or call computer_handoff(action="resume") after user confirms.`,
      )
    }

    // Multi-step forward-thinking cognitive planner (cross-platform horizon tracker)
    if (action === "plan") {
      const op = (asString(payload.action) ?? (payload.steps ? "set" : "get")).toLowerCase()
      if (op === "get") {
        return { ok: true, activePlan: this.#activePlan }
      }
      if (op === "complete" || op === "clear") {
        if (this.#activePlan) {
          this.#activePlan = {
            ...this.#activePlan,
            status: "completed",
            reflection: asString(payload.reflection) ?? this.#activePlan.reflection,
            steps: this.#activePlan.steps.map((s) => ({ ...s, status: "completed" as const })),
            currentStepIndex: this.#activePlan.steps.length,
            updatedAt: Date.now(),
          }
          if (op === "clear") this.#activePlan = null
        }
        this.#emitActivity({
          type: "plan_updated",
          action: "plan",
          summary: this.#activePlan ? `Completed plan: ${this.#activePlan.goal}` : "Cleared active plan",
          ok: true,
        })
        return { ok: true, activePlan: this.#activePlan }
      }
      if (op === "advance") {
        if (!this.#activePlan) throw new Error("No active computer_plan to advance. Call computer_plan with goal and steps first.")
        const nextIdx = Math.min(this.#activePlan.steps.length, this.#activePlan.currentStepIndex + 1)
        const updatedSteps = this.#activePlan.steps.map((s, idx) => {
          if (idx < nextIdx) return { ...s, status: "completed" as const }
          if (idx === nextIdx) return { ...s, status: "in_progress" as const }
          return { ...s, status: "pending" as const }
        })
        const done = nextIdx >= updatedSteps.length
        this.#activePlan = {
          ...this.#activePlan,
          currentState: asString(payload.currentState) ?? this.#activePlan.currentState,
          reflection: asString(payload.reflection) ?? this.#activePlan.reflection,
          currentStepIndex: nextIdx,
          steps: updatedSteps,
          status: done ? "completed" : "active",
          updatedAt: Date.now(),
        }
        const currentStep = updatedSteps[nextIdx]
        if (currentStep) {
          this.#showHud(`Plan ${nextIdx + 1}/${updatedSteps.length}: ${currentStep.intent}`)
        }
        this.#emitActivity({
          type: "plan_updated",
          action: "plan",
          summary: currentStep ? `Step ${nextIdx + 1}/${updatedSteps.length}: ${currentStep.intent}` : `Completed: ${this.#activePlan.goal}`,
          ok: true,
        })
        return {
          ok: true,
          activePlan: this.#activePlan,
          nextStep: currentStep ?? null,
          remainingCount: Math.max(0, updatedSteps.length - nextIdx),
        }
      }

      // set / replan
      const goal = asString(payload.goal)?.trim() || this.#activePlan?.goal || "Multi-step desktop workflow"
      const rawSteps = arrayOfRecords(payload.steps)
      if (rawSteps.length === 0) {
        throw new Error("Provide 2-12 forward-thinking steps in `steps` when setting or replanning computer_plan.")
      }
      const mappedSteps: ComputerPlanStep[] = rawSteps.slice(0, 12).map((item, idx) => {
        const riskRaw = asString(item.risk)
        const risk: "low" | "medium" | "high" =
          riskRaw === "high" || riskRaw === "medium" ? riskRaw : "low"
        return {
          step: idx + 1,
          intent: asString(item.intent) || `Step ${idx + 1}`,
          tool: asString(item.tool),
          target: asString(item.target),
          expectedOutcome: asString(item.expectedOutcome),
          fallback: asString(item.fallback),
          risk,
          status: idx === 0 ? "in_progress" : "pending",
        }
      })
      this.#activePlan = {
        id: `plan_${Date.now().toString(36)}`,
        goal,
        currentState: asString(payload.currentState),
        reflection: asString(payload.reflection),
        currentStepIndex: 0,
        steps: mappedSteps,
        status: "active",
        updatedAt: Date.now(),
      }
      this.#showHud(`Plan 1/${mappedSteps.length}: ${mappedSteps[0]!.intent}`)
      this.#emitActivity({
        type: "plan_updated",
        action: "plan",
        summary: `Plan (${mappedSteps.length} steps): ${goal}`,
        ok: true,
      })
      return {
        ok: true,
        activePlan: this.#activePlan,
        nextStep: mappedSteps[0] ?? null,
        remainingCount: mappedSteps.length,
      }
    }

    // Cross-platform Electron clipboard & named slots vault
    if (action === "clipboard") {
      const op = (asString(payload.action) ?? "read").toLowerCase()
      if (op === "read") {
        const text = clipboard.readText()
        if (text) this.#pushClipboardHistory(text, "clipboard")
        return { ok: true, action: "read", text, formats: clipboard.availableFormats() }
      }
      if (op === "write") {
        const text = asString(payload.text) ?? ""
        assertSafeEntry("clipboard", text)
        clipboard.writeText(text)
        this.#pushClipboardHistory(text, "agent-write")
        return { ok: true, action: "write", length: text.length }
      }
      if (op === "clear") {
        clipboard.clear()
        return { ok: true, action: "clear" }
      }
      throw new Error(`Unsupported clipboard action: ${op}`)
    }

    if (action === "clipboard_slots") {
      const op = (asString(payload.action) ?? "list").toLowerCase()
      const slot = asString(payload.slot)?.trim()
      if (op === "list") {
        const slots = [...this.#clipboardSlots.entries()].map(([name, item]) => ({
          slot: name,
          length: item.text.length,
          preview: item.text.slice(0, 120),
          sourceWindow: item.sourceWindow,
          savedAt: item.savedAt,
        }))
        return { ok: true, count: slots.length, slots }
      }
      if (op === "history") {
        return {
          ok: true,
          count: this.#clipboardHistory.length,
          history: this.#clipboardHistory.map((h, i) => ({
            index: i,
            length: h.text.length,
            preview: h.text.slice(0, 120),
            source: h.source,
            savedAt: h.savedAt,
          })),
        }
      }
      if (op === "save") {
        if (!slot) throw new Error("slot name is required for clipboard_slots save")
        const text = asString(payload.text) ?? clipboard.readText()
        assertSafeEntry(`slot:${slot}`, text)
        this.#clipboardSlots.set(slot, { text, sourceWindow: asString(payload.sourceWindow), savedAt: Date.now() })
        this.#pushClipboardHistory(text, `slot:${slot}`)
        return { ok: true, action: "save", slot, length: text.length, preview: text.slice(0, 120) }
      }
      if (op === "load") {
        if (!slot) throw new Error("slot name is required for clipboard_slots load")
        const item = this.#clipboardSlots.get(slot)
        if (!item) throw new Error(`Clipboard slot '${slot}' not found`)
        clipboard.writeText(item.text)
        return { ok: true, action: "load", slot, length: item.text.length, text: item.text }
      }
      if (op === "read") {
        if (!slot) return { ok: true, action: "read", text: clipboard.readText() }
        const item = this.#clipboardSlots.get(slot)
        if (!item) throw new Error(`Clipboard slot '${slot}' not found`)
        return { ok: true, action: "read", slot, text: item.text, sourceWindow: item.sourceWindow }
      }
      if (op === "clear") {
        if (slot) this.#clipboardSlots.delete(slot)
        else this.#clipboardSlots.clear()
        return { ok: true, action: "clear", slot: slot ?? "all" }
      }
      throw new Error(`Unsupported clipboard_slots action: ${op}`)
    }

    if (process.platform !== "win32") {
      throw new Error(`Native computer-use action '${action}' is currently supported on Windows.`)
    }

    if (action === "screen_info") {
      const res = await this.windows.request("screen_info", {})
      if (!res.ok) throw new Error(res.error ?? "Failed to read screen info")
      return { ok: true, ...(isRecord(res.data) ? res.data : {}) }
    }

    if (action === "screenshot") {
      const res = await this.windows.request("screenshot", {
        window: asString(payload.window),
        screenIndex: asNumber(payload.screenIndex),
        allScreens: Boolean(payload.allScreens),
        x: asNumber(payload.x),
        y: asNumber(payload.y),
        width: asNumber(payload.width),
        height: asNumber(payload.height),
        maxWidth: asNumber(payload.maxWidth) ?? 1440,
        showGrid: payload.showGrid === undefined ? true : Boolean(payload.showGrid),
        showCursor: payload.showCursor === undefined ? true : Boolean(payload.showCursor),
      })
      if (!res.ok) throw new Error(res.error ?? "Desktop screenshot failed")
      const raw = isRecord(res.data) ? res.data : {}
      const hash = asString(raw.hash) ?? ""
      const screenChanged = hash ? hash !== this.#lastScreenHash : undefined
      if (hash) this.#lastScreenHash = hash
      const capX = asNumber(raw.x) ?? 0
      const capY = asNumber(raw.y) ?? 0
      const capW = asNumber(raw.width) ?? 0
      const capH = asNumber(raw.height) ?? 0
      const imgW = asNumber(raw.imageWidth) ?? capW
      const imgH = asNumber(raw.imageHeight) ?? capH
      if (capW > 0 && capH > 0 && imgW > 0 && imgH > 0) {
        this.#lastCaptureFrame = { x: capX, y: capY, width: capW, height: capH, imageWidth: imgW, imageHeight: imgH }
      }
      return {
        ok: true,
        x: capX,
        y: capY,
        width: capW,
        height: capH,
        imageWidth: imgW,
        imageHeight: imgH,
        scaleX: imgW > 0 ? Number((capW / imgW).toFixed(4)) : 1,
        scaleY: imgH > 0 ? Number((capH / imgH).toFixed(4)) : 1,
        cursorX: asNumber(raw.cursorX),
        cursorY: asNumber(raw.cursorY),
        showGrid: raw.showGrid !== false,
        screenChanged,
        mime: asString(raw.mime) ?? "image/png",
        dataUrl: typeof raw.data === "string" && raw.data ? `data:image/png;base64,${raw.data}` : undefined,
      }
    }

    if (action === "windows") {
      const res = await this.windows.request("windows", {})
      if (!res.ok) throw new Error(res.error ?? "Failed to list windows")
      const raw = isRecord(res.data) ? res.data : {}
      const list = Array.isArray(raw.windows) ? raw.windows : []
      const filter = asString(payload.filter)?.trim().toLowerCase()
      const filtered = filter
        ? list.filter((w) => {
            if (!isRecord(w)) return false
            const hay = `${asString(w.title) ?? ""} ${asString(w.processName) ?? ""}`.toLowerCase()
            return hay.includes(filter)
          })
        : list
      return { ok: true, count: filtered.length, windows: filtered }
    }

    if (action === "window_manage") {
      const win = asString(payload.window) ?? "focused-window"
      const op = (asString(payload.action) ?? "focus").toLowerCase()
      const res = await this.windows.request("window_manage", {
        window: win,
        action: op,
        x: asNumber(payload.x),
        y: asNumber(payload.y),
        width: asNumber(payload.width),
        height: asNumber(payload.height),
      })
      if (!res.ok) throw new Error(res.error ?? `window_manage(${op}) failed`)
      const data = isRecord(res.data) ? res.data : {}
      const postState =
        !payload.skipPostObserve && (op === "focus" || op === "restore" || op === "maximize")
          ? await this.#capturePostActionState(asString(data.id) ?? win, 110)
          : undefined
      return { ok: true, ...data, postState }
    }

    if (action === "launch_app") {
      const target = asString(payload.target)?.trim()
      if (!target) throw new Error("target executable, app name, file path, or URI is required")
      this.#showHud(`Launching ${target}`)
      const res = await this.windows.request("launch_app", {
        target,
        args: asString(payload.args),
        workingDir: asString(payload.workingDir),
      })
      if (!res.ok) throw new Error(res.error ?? `Failed to launch ${target}`)
      return { ok: true, ...(isRecord(res.data) ? res.data : {}) }
    }

    if (action === "observe") {
      const winQuery = asString(payload.window) ?? "focused-window"
      const res = await this.windows.request("observe", {
        window: winQuery,
        includeScreenshot: Boolean(payload.includeScreenshot),
        includeOcr: Boolean(payload.includeOcr),
      })
      if (!res.ok) throw new Error(res.error ?? "Desktop UI observation failed")
      const raw = isRecord(res.data) ? res.data : {}
      const parsed = this.#ingestObserveRaw(raw, {
        windowFallback: winQuery,
        maxElements: asNumber(payload.maxElements) ?? 160,
      })
      return {
        ok: true,
        ...parsed,
      }
    }

    if (action === "move") {
      const target = await this.#groundTarget(payload)
      const x = target?.x ?? asNumber(payload.x)
      const y = target?.y ?? asNumber(payload.y)
      if (x === undefined || y === undefined) {
        const hints = this.#visibleTargetHints(8)
        throw new Error(
          `Could not locate move target (${asString(payload.ref) || asString(payload.name) || "no coordinates"}).${hints ? ` Visible controls: ${hints}` : " Run computer_observe first."}`,
        )
      }
      await this.#preparePointer(x, y)
      const res = await this.windows.request("move", { x, y, speed: asString(payload.speed) ?? "human" })
      if (!res.ok) throw new Error(res.error ?? "Mouse move failed")
      return { ok: true, x, y, via: target?.via ?? "coords", target: target?.label ?? asString(payload.ref) }
    }

    if (action === "click") {
      const target = await this.#groundTarget(payload, { preferInput: false })
      const rawX = asNumber(payload.x)
      const rawY = asNumber(payload.y)
      const mapped =
        target === undefined && rawX !== undefined && rawY !== undefined
          ? this.#resolveCoordinate(rawX, rawY, asString(payload.coordSpace))
          : undefined
      const x = target?.x ?? mapped?.x
      const y = target?.y ?? mapped?.y
      const button = asString(payload.button) ?? "left"
      const clickCount = asNumber(payload.clickCount) ?? 1
      const speed = asString(payload.speed) ?? "human"
      const preferUiaInvoke = Boolean(payload.preferUiaInvoke)

      if (x === undefined || y === undefined) {
        if (target?.path?.length) {
          this.#showHud(`Clicking ${target.label || asString(payload.ref) || "control"}`)
          const res = await this.windows.request("click", {
            window: target.windowId ?? asString(payload.window) ?? "focused-window",
            path: target.path,
            button,
            clickCount,
            speed,
            preferUiaInvoke: true,
          })
          if (!res.ok) throw new Error(res.error ?? "Desktop UIA invoke failed")
          const postState = payload.skipPostObserve
            ? undefined
            : await this.#capturePostActionState(target.windowId ?? asString(payload.window), 95)
          return {
            ok: true,
            via: "uia-pattern",
            groundedVia: target.via,
            ref: target.ref,
            target: target.label ?? asString(payload.ref),
            postState,
          }
        }
        const hints = this.#visibleTargetHints(10)
        throw new Error(
          `Could not locate click target (${asString(payload.ref) || asString(payload.name) || "no coordinates"}).${hints ? ` Visible controls: ${hints}` : " Call computer_observe or computer_som_screenshot first."}`,
        )
      }

      await this.#preparePointer(x, y)
      this.#showHud(`Clicking ${target?.label || asString(payload.ref) || `${x},${y}`}`)
      const res = await this.windows.request("click", {
        window: target?.windowId ?? asString(payload.window),
        path: target?.path,
        x,
        y,
        button,
        clickCount,
        speed,
        preferUiaInvoke,
      })
      if (!res.ok) throw new Error(res.error ?? "Desktop click failed")
      const helperData = isRecord(res.data) ? res.data : {}
      const postState = payload.skipPostObserve
        ? undefined
        : await this.#capturePostActionState(target?.windowId ?? asString(payload.window), 95)
      let screenshotDataUrl: string | undefined
      if (payload.includeScreenshot) {
        const snap = await this.windows
          .request("screenshot", { window: target?.windowId ?? asString(payload.window), maxWidth: 1280, showGrid: true, showCursor: true })
          .catch(() => undefined)
        const sRaw = snap?.ok && isRecord(snap.data) ? snap.data : undefined
        if (typeof sRaw?.data === "string" && sRaw.data) {
          screenshotDataUrl = `data:image/png;base64,${sRaw.data}`
        }
      }
      return {
        ok: true,
        x: asNumber(helperData.x) ?? x,
        y: asNumber(helperData.y) ?? y,
        button,
        clickCount,
        via: asString(helperData.via) ?? "sendinput-click",
        groundedVia: target?.via ?? "coords",
        ref: target?.ref,
        target: target?.label ?? asString(payload.ref) ?? asString(payload.name),
        postState,
        ...(screenshotDataUrl ? { screenshotDataUrl } : {}),
      }
    }

    if (action === "drag") {
      const coordSpace = asString(payload.coordSpace)
      let pathPoints = arrayOfRecords(payload.path)
        .map((p) => ({ x: asNumber(p.x), y: asNumber(p.y) }))
        .filter((p): p is { x: number; y: number } => p.x !== undefined && p.y !== undefined)
        .map((p) => this.#resolveCoordinate(p.x, p.y, coordSpace))
      if (pathPoints.length < 2) {
        const fx = asNumber(payload.fromX)
        const fy = asNumber(payload.fromY)
        const tx = asNumber(payload.toX)
        const ty = asNumber(payload.toY)
        if (fx !== undefined && fy !== undefined && tx !== undefined && ty !== undefined) {
          pathPoints = [this.#resolveCoordinate(fx, fy, coordSpace), this.#resolveCoordinate(tx, ty, coordSpace)]
        }
      }
      if (pathPoints.length < 2) throw new Error("Provide fromX, fromY, toX, toY or a path of at least 2 points.")
      await this.#preparePointer(pathPoints[0]!.x, pathPoints[0]!.y)
      await this.#preparePointer(pathPoints[pathPoints.length - 1]!.x, pathPoints[pathPoints.length - 1]!.y)
      const res = await this.windows.request(
        "drag",
        {
          path: pathPoints,
          button: asString(payload.button) ?? "left",
          stepPx: asNumber(payload.stepPx) ?? 4,
          stepDelayMs: asNumber(payload.stepDelayMs) ?? 4,
        },
        30_000,
      )
      if (!res.ok) throw new Error(res.error ?? "Desktop drag failed")
      let screenshotDataUrl: string | undefined
      if (payload.includeScreenshot) {
        const snap = await this.windows
          .request("screenshot", { window: asString(payload.window), maxWidth: 1280, showGrid: true, showCursor: true })
          .catch(() => undefined)
        const sRaw = snap?.ok && isRecord(snap.data) ? snap.data : undefined
        if (typeof sRaw?.data === "string" && sRaw.data) {
          screenshotDataUrl = `data:image/png;base64,${sRaw.data}`
        }
      }
      return { ok: true, points: pathPoints, ...(screenshotDataUrl ? { screenshotDataUrl } : {}) }
    }

    if (action === "draw") {
      const coordSpace = asString(payload.coordSpace)
      const rawStrokes = arrayOfRecords(payload.strokes)
      const rawShapes = arrayOfRecords(payload.shapes)
      const mappedStrokes: Array<{
        points: Array<{ x: number; y: number }>
        button?: string
        stepPx?: number
        stepDelayMs?: number
      }> = []

      for (const st of rawStrokes) {
        const pts = arrayOfRecords(st.points)
          .map((p) => ({ x: asNumber(p.x), y: asNumber(p.y) }))
          .filter((p): p is { x: number; y: number } => p.x !== undefined && p.y !== undefined)
          .map((p) => this.#resolveCoordinate(p.x, p.y, coordSpace))
        if (pts.length >= 2) {
          mappedStrokes.push({
            points: pts,
            button: asString(st.button) ?? "left",
            stepPx: asNumber(st.stepPx) ?? asNumber(payload.stepPx) ?? 4,
            stepDelayMs: asNumber(st.stepDelayMs) ?? asNumber(payload.stepDelayMs) ?? 3,
          })
        }
      }

      if (rawShapes.length > 0) {
        mappedStrokes.push(...this.#tessellateShapesToStrokes(rawShapes, coordSpace))
      }

      if (mappedStrokes.length === 0) {
        throw new Error("computer_draw requires at least one valid stroke or shape (line, rect, circle, ellipse, triangle, star, polygon, polyline, arc, bezier).")
      }

      for (const s of mappedStrokes.slice(0, 6)) {
        await this.#preparePointer(s.points[0]!.x, s.points[0]!.y)
      }
      this.#showHud(`Drawing ${mappedStrokes.length} precision stroke${mappedStrokes.length === 1 ? "" : "s"}`)
      const res = await this.windows.request(
        "draw_strokes",
        {
          window: asString(payload.window),
          strokes: mappedStrokes,
        },
        45_000,
      )
      if (!res.ok) throw new Error(res.error ?? "Desktop drawing failed")

      let screenshotDataUrl: string | undefined
      let capMeta: Record<string, unknown> = {}
      if (payload.includeScreenshot !== false) {
        await new Promise((r) => setTimeout(r, 120))
        const snap = await this.windows
          .request("screenshot", {
            window: asString(payload.window),
            maxWidth: 1280,
            showGrid: true,
            showCursor: true,
          })
          .catch(() => undefined)
        const sRaw = snap?.ok && isRecord(snap.data) ? snap.data : undefined
        if (typeof sRaw?.data === "string" && sRaw.data) {
          screenshotDataUrl = `data:image/png;base64,${sRaw.data}`
          capMeta = {
            width: sRaw.width,
            height: sRaw.height,
            imageWidth: sRaw.imageWidth,
            imageHeight: sRaw.imageHeight,
          }
        }
      }

      return {
        ok: true,
        drawn: true,
        strokeCount: mappedStrokes.length,
        totalPoints: mappedStrokes.reduce((acc, s) => acc + s.points.length, 0),
        ...capMeta,
        ...(screenshotDataUrl ? { screenshotDataUrl } : {}),
      }
    }

    if (action === "type") {
      const text = asString(payload.text) ?? ""
      const hasLocator = Boolean(
        asString(payload.ref) ||
          asString(payload.name) ||
          (asNumber(payload.x) !== undefined && asNumber(payload.y) !== undefined),
      )
      const target = hasLocator ? await this.#groundTarget(payload, { preferInput: true }) : undefined
      if (hasLocator && !target && asNumber(payload.x) === undefined) {
        const hints = this.#visibleTargetHints(10)
        throw new Error(
          `Could not locate input field (${asString(payload.ref) || asString(payload.name)}).${hints ? ` Visible controls: ${hints}` : " Call computer_observe first."}`,
        )
      }
      assertSafeEntry(target?.label ?? asString(payload.name) ?? "desktop input", text)
      const x = target?.x ?? asNumber(payload.x)
      const y = target?.y ?? asNumber(payload.y)
      await this.#preparePointer(x, y)
      this.#showHud(`Typing "${text.slice(0, 26)}${text.length > 26 ? "…" : ""}"`)
      const res = await this.windows.request("type", {
        window: target?.windowId ?? asString(payload.window),
        path: target?.path,
        x,
        y,
        text,
        clear: Boolean(payload.clear),
        submit: Boolean(payload.submit),
        speed: asString(payload.speed) ?? "human",
      })
      if (!res.ok) throw new Error(res.error ?? "Desktop typing failed")
      const helperData = isRecord(res.data) ? res.data : {}
      const postState = payload.skipPostObserve
        ? undefined
        : await this.#capturePostActionState(target?.windowId ?? asString(payload.window), payload.submit ? 140 : 80)
      return {
        ok: true,
        x,
        y,
        groundedVia: target?.via ?? (hasLocator ? "coords" : "focused"),
        ref: target?.ref,
        typedLength: text.length,
        verifiedValue: asString(helperData.verifiedValue) || undefined,
        submitted: Boolean(payload.submit),
        target: target?.label ?? asString(payload.ref) ?? asString(payload.name),
        postState,
      }
    }

    if (action === "press_key") {
      const key = asString(payload.key)?.trim()
      if (!key) throw new Error("key is required (e.g. 'Enter', 'Ctrl+S', 'Alt+Tab', 'Win+R', 'F5')")
      const modifiers = arrayOfStrings(payload.modifiers)
      this.#showHud(`Pressing ${[...modifiers, key].join("+")}`)
      const res = await this.windows.request("key", { key, modifiers })
      if (!res.ok) throw new Error(res.error ?? `Key press '${key}' failed`)
      const postState = payload.skipPostObserve ? undefined : await this.#capturePostActionState(undefined, 95)
      return { ok: true, key, modifiers, postState }
    }

    if (action === "scroll") {
      const direction = (asString(payload.direction) ?? "down").toLowerCase()
      const amount = Math.max(120, Math.min(2400, asNumber(payload.amount) ?? 480))
      const deltaY = direction === "up" ? amount : direction === "down" ? -amount : 0
      const deltaX = direction === "right" ? amount : direction === "left" ? -amount : 0
      const target =
        asString(payload.ref) || asString(payload.name) ? await this.#groundTarget(payload) : undefined
      const sx = target?.x ?? asNumber(payload.x)
      const sy = target?.y ?? asNumber(payload.y)
      await this.#preparePointer(sx, sy)
      const res = await this.windows.request("scroll", {
        x: sx,
        y: sy,
        deltaX,
        deltaY,
      })
      if (!res.ok) throw new Error(res.error ?? "Desktop scroll failed")
      const postState = payload.skipPostObserve ? undefined : await this.#capturePostActionState(undefined, 95)
      return { ok: true, direction, amount, deltaX, deltaY, postState }
    }

    // Atomic Forward-Thinking Smart Action: Pre-Focus + Self-Healing Grounding + UIA/SendInput Act + Adaptive Settle + Delta Observation
    if (action === "smart_action") {
      const op = (asString(payload.action) ?? "click").toLowerCase()
      const intent = asString(payload.intent)?.trim() || op
      const speed = asString(payload.speed) ?? "human"
      const targetWindow = asString(payload.window)?.trim()

      if (targetWindow) {
        await this.windows.request("focus", { window: targetWindow }).catch(() => undefined)
        await new Promise((r) => setTimeout(r, 65))
      }

      const needsTarget =
        ["click", "double_click", "right_click", "click_and_type"].includes(op) ||
        (op === "type" && Boolean(asString(payload.ref) || asString(payload.name)))

      const grounded = needsTarget
        ? await this.#groundTarget(payload, { preferInput: op === "type" || op === "click_and_type" })
        : undefined

      const resolvedX = grounded?.x ?? asNumber(payload.x)
      const resolvedY = grounded?.y ?? asNumber(payload.y)
      const healedVia = grounded?.via ?? (resolvedX !== undefined && resolvedY !== undefined ? "coords" : "keyboard")
      const resolvedLabel = grounded?.label ?? asString(payload.name) ?? asString(payload.ref)

      this.#showHud(`${intent}${resolvedLabel ? ` · ${resolvedLabel.slice(0, 28)}` : ""}`)

      if (op === "focus") {
        if (!targetWindow) throw new Error("window is required when smart_action action='focus'")
        const res = await this.windows.request("focus", { window: targetWindow })
        if (!res.ok) throw new Error(res.error ?? `Failed to focus '${targetWindow}'`)
      } else if (op === "click" || op === "double_click" || op === "right_click") {
        if (resolvedX === undefined || resolvedY === undefined) {
          if (grounded?.path?.length) {
            const res = await this.windows.request("click", {
              window: grounded.windowId ?? targetWindow ?? "focused-window",
              path: grounded.path,
              preferUiaInvoke: true,
            })
            if (!res.ok) throw new Error(res.error ?? "Smart UIA invoke failed")
          } else {
            const hints = this.#visibleTargetHints(10)
            throw new Error(
              `Could not locate target (${asString(payload.ref) || asString(payload.name) || "no coordinates"}).${hints ? ` Visible controls: ${hints}` : " Call computer_observe or computer_som_screenshot first."}`,
            )
          }
        } else {
          await this.#preparePointer(resolvedX, resolvedY)
          const button = op === "right_click" ? "right" : (asString(payload.button) ?? "left")
          const clickCount = op === "double_click" ? 2 : (asNumber(payload.clickCount) ?? 1)
          const res = await this.windows.request("click", {
            window: grounded?.windowId ?? targetWindow,
            path: grounded?.path,
            x: resolvedX,
            y: resolvedY,
            button,
            clickCount,
            speed,
            preferUiaInvoke: Boolean(payload.preferUiaInvoke),
          })
          if (!res.ok) throw new Error(res.error ?? "Smart click failed")
        }
        if (typeof payload.text === "string" && payload.text.length > 0) {
          assertSafeEntry(resolvedLabel ?? "desktop input", payload.text)
          await new Promise((r) => setTimeout(r, 40))
          const tRes = await this.windows.request("type", {
            text: payload.text,
            clear: Boolean(payload.clear),
            submit: Boolean(payload.submit),
            speed,
          })
          if (!tRes.ok) throw new Error(tRes.error ?? "Smart post-click typing failed")
        }
      } else if (op === "click_and_type" || op === "type") {
        const text = asString(payload.text) ?? ""
        assertSafeEntry(resolvedLabel ?? "desktop input", text)
        await this.#preparePointer(resolvedX, resolvedY)
        const res = await this.windows.request("type", {
          window: grounded?.windowId ?? targetWindow,
          path: grounded?.path,
          x: resolvedX,
          y: resolvedY,
          text,
          clear: Boolean(payload.clear),
          submit: Boolean(payload.submit),
          speed,
        })
        if (!res.ok) throw new Error(res.error ?? "Smart typing failed")
      } else if (op === "press_key") {
        const key = required(payload, "key")
        const modifiers = arrayOfStrings(payload.modifiers)
        const res = await this.windows.request("key", { key, modifiers })
        if (!res.ok) throw new Error(res.error ?? `Smart key '${key}' failed`)
      } else if (op === "scroll") {
        await this.#computerCommandInner("scroll", {
          direction: asString(payload.direction) ?? "down",
          amount: asNumber(payload.amount) ?? 480,
          x: resolvedX,
          y: resolvedY,
          skipPostObserve: true,
        })
      } else {
        throw new Error(`Unsupported smart_action '${op}'`)
      }

      // Adaptive Frame-Settle + Postcondition Verification + Live Delta Observation
      const expectedText = asString(payload.expectedText)?.trim()
      const expectedWindow = asString(payload.expectedWindow)?.trim()
      const settleDeadline = Date.now() + Math.min(2200, Math.max(120, asNumber(payload.settleMs) ?? (expectedText || expectedWindow ? 900 : 140)))
      let postObservation: Record<string, unknown> = {}
      let postconditionPassed = true
      let postconditionDetail = ""

      while (true) {
        await new Promise((r) => setTimeout(r, 70))
        postObservation = await this.#computerCommandInner("observe", {
          window: expectedWindow || targetWindow || "focused-window",
          includeScreenshot: false,
        }).catch(() => ({ ok: false }))

        const winObj = isRecord(postObservation.window) ? postObservation.window : {}
        const winTitle = `${asString(winObj.title) ?? ""} ${asString(winObj.processName) ?? ""}`.toLowerCase()
        const elemList = Array.isArray(postObservation.elements) ? postObservation.elements : []
        const elemDump = elemList
          .map((e) => (isRecord(e) ? `${asString(e.name) ?? ""} ${asString(e.value) ?? ""}` : ""))
          .join(" ")
          .toLowerCase()

        const winOk = !expectedWindow || winTitle.includes(expectedWindow.toLowerCase())
        let textOk = !expectedText || elemDump.includes(expectedText.toLowerCase())
        if (!textOk && expectedText && Date.now() + 90 >= settleDeadline) {
          const ocrCheck = await this.#computerCommandInner("find_text", {
            text: expectedText,
            window: expectedWindow || targetWindow,
            includeOcr: true,
          }).catch(() => ({ found: false }))
          textOk = Boolean(ocrCheck.found)
        }

        postconditionPassed = winOk && textOk
        if (postconditionPassed || Date.now() >= settleDeadline) {
          if (!winOk) postconditionDetail = `Expected window '${expectedWindow}' not focused (current: '${asString(winObj.title) ?? "unknown"}')`
          else if (!textOk) postconditionDetail = `Expected text '${expectedText}' not detected yet`
          break
        }
      }

      // Advance active forward-thinking plan automatically when step succeeded
      let planProgress: Record<string, unknown> | undefined
      if (this.#activePlan && this.#activePlan.status === "active" && payload.advancePlanStep !== false && postconditionPassed) {
        const adv = await this.#computerCommandInner("plan", { action: "advance" }).catch(() => undefined)
        if (adv && isRecord(adv)) {
          planProgress = {
            goal: this.#activePlan?.goal,
            currentStepIndex: this.#activePlan?.currentStepIndex,
            totalSteps: this.#activePlan?.steps.length,
            nextStep: adv.nextStep ?? null,
          }
        }
      } else if (this.#activePlan) {
        const curStep = this.#activePlan.steps[this.#activePlan.currentStepIndex]
        planProgress = {
          goal: this.#activePlan.goal,
          currentStepIndex: this.#activePlan.currentStepIndex,
          totalSteps: this.#activePlan.steps.length,
          currentStep: curStep ?? null,
        }
      }

      const elements = Array.isArray(postObservation.elements) ? postObservation.elements.slice(0, 45) : []
      return {
        ok: true,
        intent,
        executedAction: op,
        healedVia,
        x: resolvedX,
        y: resolvedY,
        target: resolvedLabel,
        postconditionPassed,
        postconditionDetail: postconditionDetail || undefined,
        recoveryAdvice: !postconditionPassed
          ? "Postcondition did not match yet. Inspect the returned elements or run computer_som_screenshot / computer_plan(action='replan') instead of repeating the identical click."
          : undefined,
        window: postObservation.window,
        elementCount: postObservation.elementCount ?? elements.length,
        elements,
        planProgress,
      }
    }

    if (action === "wait") {
      const ms = Math.max(50, Math.min(15_000, asNumber(payload.ms) ?? 600))
      const windowTitle = asString(payload.windowTitle)?.trim().toLowerCase()
      if (!windowTitle) {
        await new Promise((resolve) => setTimeout(resolve, ms))
        return { ok: true, waitedMs: ms }
      }
      const timeoutMs = Math.max(500, Math.min(20_000, asNumber(payload.timeoutMs) ?? 8000))
      const deadline = Date.now() + timeoutMs
      while (Date.now() < deadline) {
        const res = await this.windows.request("windows", {}).catch(() => ({ ok: false, data: undefined }))
        const list = res.ok && isRecord(res.data) && Array.isArray(res.data.windows) ? res.data.windows : []
        const match = list.find((w) => {
          if (!isRecord(w)) return false
          return `${asString(w.title) ?? ""} ${asString(w.processName) ?? ""}`.toLowerCase().includes(windowTitle)
        })
        if (match) return { ok: true, found: true, window: match }
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
      return { ok: false, found: false, error: `Timed out waiting for window matching '${windowTitle}'` }
    }

    if (action === "workspace_arrange") {
      const windowsList = arrayOfStrings(payload.windows)
      if (windowsList.length === 0) throw new Error("windows array (1-4 window titles/process names/IDs) is required")
      const layout = asString(payload.layout) ?? "side_by_side"
      this.#showHud(`Arranging ${windowsList.join(" + ")} (${layout})`)
      const res = await this.windows.request("arrange_windows", {
        windows: windowsList,
        layout,
        screenIndex: asNumber(payload.screenIndex) ?? 0,
      })
      if (!res.ok) throw new Error(res.error ?? "Failed to arrange workspace windows")
      return { ok: true, ...(isRecord(res.data) ? res.data : {}) }
    }

    if (action === "dual_observe") {
      const windowA = asString(payload.windowA)?.trim()
      const windowB = asString(payload.windowB)?.trim()
      if (!windowA || !windowB) throw new Error("windowA and windowB are required for dual_observe")
      this.#showHud(`Observing ${windowA} + ${windowB}`)
      const res = await this.windows.request("dual_observe", {
        windowA,
        windowB,
        arrange: payload.arrange !== false,
        layout: asString(payload.layout) ?? "side_by_side",
        screenIndex: asNumber(payload.screenIndex) ?? 0,
        includeScreenshot: payload.includeScreenshot !== false,
      })
      if (!res.ok) throw new Error(res.error ?? "Dual-window observation failed")
      const raw = isRecord(res.data) ? res.data : {}
      const mapSide = (sideRaw: unknown, prefix: "@a" | "@b") => {
        const side = isRecord(sideRaw) ? sideRaw : {}
        const parsed = this.#ingestObserveRaw(side, {
          windowFallback: "focused-window",
          prefix,
          clearExisting: false,
          maxElements: 75,
        })
        return {
          window: parsed.window,
          focusedControl: parsed.focusedControl,
          elementCount: parsed.elementCount,
          elements: parsed.elements,
        }
      }
      this.#latestComputerRefs.clear()
      const sideA = mapSide(raw.windowA, "@a")
      const sideB = mapSide(raw.windowB, "@b")
      const comp = isRecord(raw.compositeScreenshot) ? raw.compositeScreenshot : undefined
      const compHash = asString(comp?.hash) ?? ""
      const screenChanged = compHash ? compHash !== this.#lastScreenHash : undefined
      if (compHash) this.#lastScreenHash = compHash
      return {
        ok: true,
        windowA: sideA,
        windowB: sideB,
        screenChanged,
        compositeScreenshotDataUrl:
          typeof comp?.data === "string" && comp.data ? `data:image/png;base64,${comp.data}` : undefined,
      }
    }

    if (action === "ocr") {
      this.#showHud(`Running WinRT OCR on ${asString(payload.window) || "screen"}`)
      const res = await this.windows.request("ocr", {
        window: asString(payload.window),
        screenIndex: asNumber(payload.screenIndex),
        allScreens: Boolean(payload.allScreens),
        x: asNumber(payload.x),
        y: asNumber(payload.y),
        width: asNumber(payload.width),
        height: asNumber(payload.height),
      })
      if (!res.ok) throw new Error(res.error ?? "WinRT OCR failed")
      const raw = isRecord(res.data) ? res.data : {}
      const ocrLines = this.#parseOcrLines(raw.lines)
      this.#latestOcrLines = ocrLines
      const mappedLines: Array<Record<string, unknown>> = []
      let idx = 0
      for (const line of ocrLines) {
        const ref = `@o${++idx}`
        this.#latestComputerRefs.set(ref, {
          ref,
          windowId: asString(payload.window) ?? this.#latestWindowId,
          path: [],
          name: line.text,
          role: "OcrText",
          enabled: true,
          bounds: line.bounds,
          clickPoint: { x: Math.round(line.x), y: Math.round(line.y) },
          source: "ocr",
        })
        mappedLines.push({
          ref,
          text: line.text,
          x: Math.round(line.x),
          y: Math.round(line.y),
          bounds: line.bounds,
        })
      }
      return {
        ok: true,
        text: asString(raw.text) ?? "",
        lineCount: mappedLines.length,
        lines: mappedLines.slice(0, 120),
      }
    }

    if (action === "smart_snapshot") {
      const mode = (asString(payload.mode) ?? "som").toLowerCase()
      const targetWindow = asString(payload.window)?.trim() || undefined
      const screenIndex = asNumber(payload.screenIndex)
      const allScreens = Boolean(payload.allScreens)
      const rx = asNumber(payload.x)
      const ry = asNumber(payload.y)
      const rw = asNumber(payload.width)
      const rh = asNumber(payload.height)
      const maxWidth = asNumber(payload.maxWidth) ?? 1440

      this.#showHud(`Smart Snapshot (${targetWindow || mode})`)

      // Fetch live cursor position, displays, and foreground window in parallel with visual capture.
      const infoPromise = this.windows.request("screen_info", {}, 4_000).catch(() => ({ ok: false, data: {} }))

      if (mode === "som" || mode === "auto") {
        const somRes = await this.windows
          .request("som_capture", {
            window: targetWindow,
            screenIndex,
            allScreens,
            x: rx,
            y: ry,
            width: rw,
            height: rh,
            includeOcr: payload.includeOcr !== false,
            maxWidth,
          })
          .catch(() => ({ ok: false, data: {}, error: "som_capture_failed" }))

        const infoRes = await infoPromise
        const info = isRecord(infoRes.data) ? infoRes.data : {}
        const cursor = isRecord(info.cursor) ? info.cursor : {}
        const activeWindow = isRecord(info.activeWindow) ? info.activeWindow : undefined

        if (somRes.ok && isRecord(somRes.data) && typeof somRes.data.data === "string" && somRes.data.data) {
          const raw = somRes.data
          const marks = Array.isArray(raw.marks) ? raw.marks : []
          const compactMarks: Array<Record<string, unknown>> = []
          for (const m of marks) {
            if (!isRecord(m)) continue
            const ref = asString(m.ref)
            if (!ref) continue
            const bounds = rect(m.bounds)
            const pathArr = Array.isArray(m.path) ? m.path.filter((v): v is number => typeof v === "number") : []
            const mx = asNumber(m.x)
            const my = asNumber(m.y)
            this.#latestComputerRefs.set(ref, {
              ref,
              windowId: targetWindow ?? this.#latestWindowId,
              path: pathArr,
              name: asString(m.text),
              role: asString(m.role),
              enabled: true,
              bounds,
              clickPoint: mx !== undefined && my !== undefined ? { x: Math.round(mx), y: Math.round(my) } : undefined,
              source: "som",
            })
            compactMarks.push({
              ref,
              source: asString(m.source),
              role: asString(m.role),
              text: asString(m.text)?.slice(0, 80),
              x: mx,
              y: my,
            })
          }
          const capW = asNumber(raw.width) ?? 0
          const capH = asNumber(raw.height) ?? 0
          const imgW = asNumber(raw.imageWidth) ?? capW
          const imgH = asNumber(raw.imageHeight) ?? capH
          if (capW > 0 && capH > 0) {
            this.#lastCaptureFrame = {
              x: asNumber(raw.x) ?? rx ?? 0,
              y: asNumber(raw.y) ?? ry ?? 0,
              width: capW,
              height: capH,
              imageWidth: imgW,
              imageHeight: imgH,
            }
          }
          const hash = asString(raw.hash) ?? ""
          const screenChanged = hash ? hash !== this.#lastScreenHash : undefined
          if (hash) this.#lastScreenHash = hash
          return {
            ok: true,
            mode: "som",
            x: asNumber(raw.x) ?? rx ?? 0,
            y: asNumber(raw.y) ?? ry ?? 0,
            width: capW,
            height: capH,
            imageWidth: imgW,
            imageHeight: imgH,
            cursorX: asNumber(cursor.x),
            cursorY: asNumber(cursor.y),
            activeWindow,
            markCount: compactMarks.length,
            screenChanged,
            marks: compactMarks,
            dataUrl: `data:image/png;base64,${raw.data}`,
          }
        }
      }

      // Grid / Clean / Fallback high-res ruler screenshot with live red cursor crosshair
      const shotRes = await this.windows.request("screenshot", {
        window: targetWindow,
        screenIndex,
        allScreens,
        x: rx,
        y: ry,
        width: rw,
        height: rh,
        maxWidth,
        showGrid: mode !== "clean",
        showCursor: true,
      })
      if (!shotRes.ok) throw new Error(shotRes.error ?? "Smart snapshot failed")
      const infoRes = await infoPromise
      const info = isRecord(infoRes.data) ? infoRes.data : {}
      const cursor = isRecord(info.cursor) ? info.cursor : {}
      const activeWindow = isRecord(info.activeWindow) ? info.activeWindow : undefined
      const raw = isRecord(shotRes.data) ? shotRes.data : {}
      const capW = asNumber(raw.width) ?? 0
      const capH = asNumber(raw.height) ?? 0
      const imgW = asNumber(raw.imageWidth) ?? capW
      const imgH = asNumber(raw.imageHeight) ?? capH
      if (capW > 0 && capH > 0) {
        this.#lastCaptureFrame = {
          x: asNumber(raw.x) ?? rx ?? 0,
          y: asNumber(raw.y) ?? ry ?? 0,
          width: capW,
          height: capH,
          imageWidth: imgW,
          imageHeight: imgH,
        }
      }
      const hash = asString(raw.hash) ?? ""
      const screenChanged = hash ? hash !== this.#lastScreenHash : undefined
      if (hash) this.#lastScreenHash = hash
      return {
        ok: true,
        mode: mode === "clean" ? "clean" : "grid",
        x: asNumber(raw.x) ?? rx ?? 0,
        y: asNumber(raw.y) ?? ry ?? 0,
        width: capW,
        height: capH,
        imageWidth: imgW,
        imageHeight: imgH,
        cursorX: asNumber(raw.cursorX) ?? asNumber(cursor.x),
        cursorY: asNumber(raw.cursorY) ?? asNumber(cursor.y),
        activeWindow,
        showGrid: mode !== "clean",
        markCount: 0,
        screenChanged,
        marks: [],
        dataUrl: typeof raw.data === "string" && raw.data ? `data:image/png;base64,${raw.data}` : undefined,
      }
    }

    if (action === "som_screenshot") {
      this.#showHud(`Capturing Set-of-Mark view (${asString(payload.window) || "screen"})`)
      const res = await this.windows.request("som_capture", {
        window: asString(payload.window),
        screenIndex: asNumber(payload.screenIndex),
        allScreens: Boolean(payload.allScreens),
        x: asNumber(payload.x),
        y: asNumber(payload.y),
        width: asNumber(payload.width),
        height: asNumber(payload.height),
        includeOcr: payload.includeOcr !== false,
        maxWidth: asNumber(payload.maxWidth) ?? 1440,
      })
      if (!res.ok) throw new Error(res.error ?? "Set-of-Mark screenshot failed")
      const raw = isRecord(res.data) ? res.data : {}
      const marks = Array.isArray(raw.marks) ? raw.marks : []
      const compactMarks: Array<Record<string, unknown>> = []
      for (const m of marks) {
        if (!isRecord(m)) continue
        const ref = asString(m.ref)
        if (!ref) continue
        const bounds = rect(m.bounds)
        const pathArr = Array.isArray(m.path) ? m.path.filter((v): v is number => typeof v === "number") : []
        const mx = asNumber(m.x)
        const my = asNumber(m.y)
        this.#latestComputerRefs.set(ref, {
          ref,
          windowId: asString(payload.window) ?? this.#latestWindowId,
          path: pathArr,
          name: asString(m.text),
          role: asString(m.role),
          enabled: true,
          bounds,
          clickPoint: mx !== undefined && my !== undefined ? { x: Math.round(mx), y: Math.round(my) } : undefined,
          source: "som",
        })
        compactMarks.push({
          ref,
          source: asString(m.source),
          role: asString(m.role),
          text: asString(m.text)?.slice(0, 80),
          x: asNumber(m.x),
          y: asNumber(m.y),
        })
      }
      const hash = asString(raw.hash) ?? ""
      const screenChanged = hash ? hash !== this.#lastScreenHash : undefined
      if (hash) this.#lastScreenHash = hash
      return {
        ok: true,
        width: raw.width,
        height: raw.height,
        markCount: compactMarks.length,
        screenChanged,
        marks: compactMarks,
        dataUrl: typeof raw.data === "string" && raw.data ? `data:image/png;base64,${raw.data}` : undefined,
      }
    }

    if (action === "find_text") {
      const needle = asString(payload.text)?.trim()
      if (!needle) throw new Error("text is required for find_text")
      const winTarget = asString(payload.window) ?? "focused-window"
      const roleHint = asString(payload.role)?.trim()
      const rankedMatches: GroundedMatch[] = []

      // 1. Live UIA observation + scored semantic ranking
      try {
        const obs = await this.windows.request("observe", {
          window: winTarget,
          includeScreenshot: false,
          includeOcr: false,
        })
        if (obs.ok && isRecord(obs.data)) {
          this.#ingestObserveRaw(obs.data, { windowFallback: winTarget })
          rankedMatches.push(
            ...rankDesktopControls(this.#latestComputerRefs.values(), needle, {
              roleHint,
              minScore: 42,
              limit: 12,
            }),
          )
        }
      } catch {}

      // 2. Phrase-level WinRT OCR fallback / augmentation (finds exact word-span centers)
      if (rankedMatches.length === 0 || payload.includeOcr === true) {
        try {
          let lines = this.#latestOcrLines
          if (lines.length === 0 || payload.includeOcr === true) {
            const ocrRes = await this.windows.request("ocr", {
              window: asString(payload.window),
              screenIndex: asNumber(payload.screenIndex),
            })
            if (ocrRes.ok && isRecord(ocrRes.data)) {
              lines = this.#parseOcrLines(ocrRes.data.lines)
              this.#latestOcrLines = lines
            }
          }
          if (lines.length > 0) {
            const phraseHits = findPhraseMatchesInOcr(lines, needle, 12)
            let fIdx = 0
            for (const hit of phraseHits) {
              const ref = `@o_find_${++fIdx}`
              this.#latestComputerRefs.set(ref, {
                ref,
                windowId: winTarget,
                path: [],
                name: hit.label,
                role: "OcrText",
                enabled: true,
                bounds: hit.bounds,
                clickPoint: { x: hit.x, y: hit.y },
                source: "ocr",
              })
              rankedMatches.push({ ...hit, ref })
            }
          }
        } catch {}
      }

      rankedMatches.sort((a, b) => b.score - a.score)
      const matches = rankedMatches.slice(0, 15).map((m) => ({
        ref: m.ref,
        source: m.source,
        score: m.score,
        text: m.label.slice(0, 120),
        role: m.role,
        x: m.x,
        y: m.y,
        bounds: m.bounds,
      }))

      return { ok: true, query: needle, found: matches.length > 0, count: matches.length, matches }
    }

    if (action === "transfer") {
      const sourceWindow = asString(payload.sourceWindow)?.trim()
      const targetWindow = asString(payload.targetWindow)?.trim()
      if (!sourceWindow || !targetWindow) throw new Error("sourceWindow and targetWindow are required for transfer")
      const mode = (asString(payload.mode) ?? "selection").toLowerCase()
      const pasteMode = (asString(payload.pasteMode) ?? "paste").toLowerCase()
      const preserveClipboard = payload.preserveClipboard !== false
      const slot = asString(payload.slot)?.trim()
      const previousClipboard = preserveClipboard ? clipboard.readText() : ""

      this.#showHud(`Transferring ${sourceWindow} -> ${targetWindow}`)

      let extracted = ""
      if (mode === "element") {
        const refEntry = await this.#groundTarget(
          { ref: payload.sourceRef, name: payload.sourceName, window: sourceWindow },
          { allowLiveRefresh: true },
        )
        const res = await this.windows.request("extract_text", {
          window: refEntry?.windowId ?? sourceWindow,
          path: refEntry?.path?.length ? refEntry.path : undefined,
        })
        if (!res.ok) throw new Error(res.error ?? "Failed to extract text from source window")
        extracted = isRecord(res.data) ? (asString(res.data.text) ?? "") : ""
      } else if (mode === "ocr") {
        const ocrRes = await this.windows.request("ocr", { window: sourceWindow })
        if (!ocrRes.ok) throw new Error(ocrRes.error ?? "OCR extraction from source window failed")
        extracted = isRecord(ocrRes.data) ? (asString(ocrRes.data.text) ?? "") : ""
      } else {
        // Focus source window and copy via Ctrl+C (or Ctrl+A then Ctrl+C for mode="all")
        await this.windows.request("focus", { window: sourceWindow })
        await new Promise((r) => setTimeout(r, 120))
        if (asString(payload.sourceRef) || asString(payload.sourceName) || (asNumber(payload.sourceX) !== undefined && asNumber(payload.sourceY) !== undefined)) {
          await this.#computerCommandInner("click", {
            ref: payload.sourceRef,
            name: payload.sourceName,
            x: payload.sourceX,
            y: payload.sourceY,
            window: sourceWindow,
            skipPostObserve: true,
          })
          await new Promise((r) => setTimeout(r, 80))
        }
        if (mode === "all") {
          await this.windows.request("key", { key: "Ctrl+A", modifiers: [] })
          await new Promise((r) => setTimeout(r, 90))
        }
        clipboard.clear()
        await this.windows.request("key", { key: "Ctrl+C", modifiers: [] })
        await new Promise((r) => setTimeout(r, 160))
        extracted = clipboard.readText()
        // Fallback to direct UIA TextPattern/ValuePattern if Ctrl+C yielded nothing
        if (!extracted) {
          const fallback = await this.windows.request("extract_text", { window: sourceWindow }).catch(() => ({ ok: false, data: undefined }))
          if (fallback.ok && isRecord(fallback.data)) {
            extracted = asString(fallback.data.text) ?? ""
          }
        }
      }

      if (!extracted) {
        if (preserveClipboard && previousClipboard) clipboard.writeText(previousClipboard)
        throw new Error(`No text could be captured from '${sourceWindow}' using mode='${mode}'.`)
      }

      assertSafeEntry(`transfer:${sourceWindow}->${targetWindow}`, extracted)
      this.#pushClipboardHistory(extracted, `transfer:${sourceWindow}`)
      if (slot) {
        this.#clipboardSlots.set(slot, { text: extracted, sourceWindow, savedAt: Date.now() })
      }

      // Focus target window and optionally click target element/coordinates
      await this.windows.request("focus", { window: targetWindow })
      await new Promise((r) => setTimeout(r, 140))
      if (asString(payload.targetRef) || asString(payload.targetName) || (asNumber(payload.targetX) !== undefined && asNumber(payload.targetY) !== undefined)) {
        await this.#computerCommandInner("click", {
          ref: payload.targetRef,
          name: payload.targetName,
          x: payload.targetX,
          y: payload.targetY,
          window: targetWindow,
          skipPostObserve: true,
        })
        await new Promise((r) => setTimeout(r, 90))
      }
      if (Boolean(payload.clearTarget)) {
        await this.windows.request("key", { key: "Ctrl+A", modifiers: [] })
        await new Promise((r) => setTimeout(r, 60))
        await this.windows.request("key", { key: "Backspace", modifiers: [] })
        await new Promise((r) => setTimeout(r, 60))
      }

      if (pasteMode === "type") {
        await this.windows.request("type", { text: extracted, submit: Boolean(payload.submit) })
      } else {
        clipboard.writeText(extracted)
        await new Promise((r) => setTimeout(r, 50))
        await this.windows.request("key", { key: "Ctrl+V", modifiers: [] })
        await new Promise((r) => setTimeout(r, 140))
        if (Boolean(payload.submit)) {
          await this.windows.request("key", { key: "Enter", modifiers: [] })
        }
      }

      if (preserveClipboard && previousClipboard && previousClipboard !== extracted) {
        await new Promise((r) => setTimeout(r, 80))
        clipboard.writeText(previousClipboard)
      }

      return {
        ok: true,
        sourceWindow,
        targetWindow,
        mode,
        pasteMode,
        slot: slot ?? undefined,
        transferredLength: extracted.length,
        preview: extracted.slice(0, 240),
      }
    }

    if (action === "batch") {
      const steps = arrayOfRecords(payload.steps).slice(0, 15)
      if (steps.length === 0) throw new Error("steps array (1-15 steps) is required for batch")
      const batchSpeed = asString(payload.speed) ?? "fast"
      this.#showHud(`Running ${steps.length}-step lookahead macro`)
      const results: Array<Record<string, unknown>> = []
      for (let i = 0; i < steps.length; i++) {
        if (this.#paused) {
          return { ok: false, paused: true, completedSteps: i, results, error: `Aborted at step ${i + 1}: ${this.#pauseReason}` }
        }
        const step = steps[i]!
        const stepAction = asString(step.action)?.trim()
        if (!stepAction || stepAction === "batch") {
          throw new Error(`Invalid batch step #${i + 1}: action is required and cannot nest batch`)
        }
        const rawParams = isRecord(step.params) ? step.params : step
        const stepParams: Record<string, unknown> = { speed: batchSpeed, skipPostObserve: true, ...rawParams }
        const res = await this.#computerCommandInner(stepAction, stepParams)
        results.push({ step: i + 1, action: stepAction, ok: res.ok !== false, summary: res })

        const pauseMs = asNumber(step.delayAfterMs) ?? 55
        if (pauseMs > 0 && i < steps.length - 1) {
          await new Promise((r) => setTimeout(r, Math.min(2000, pauseMs)))
        }

        // Optional per-step forward-thinking guardrails (expectWindow / expectText / abortIfText)
        const expectWindow = asString(step.expectWindow)?.trim()
        const expectText = asString(step.expectText)?.trim()
        const abortIfText = asString(step.abortIfText)?.trim()
        if (expectWindow || expectText || abortIfText) {
          const obs: Record<string, unknown> = await this.#computerCommandInner("observe", {
            window: expectWindow || "focused-window",
            includeScreenshot: false,
          }).catch((): Record<string, unknown> => ({}))
          const winObj = isRecord(obs.window) ? obs.window : {}
          const winTitle = `${asString(winObj.title) ?? ""} ${asString(winObj.processName) ?? ""}`.toLowerCase()
          const elemDump = (Array.isArray(obs.elements) ? (obs.elements as unknown[]) : [])
            .map((e: unknown) => (isRecord(e) ? `${asString(e.name) ?? ""} ${asString(e.value) ?? ""}` : ""))
            .join(" ")
            .toLowerCase()
          if (abortIfText && elemDump.includes(abortIfText.toLowerCase())) {
            return {
              ok: false,
              guardTriggered: `abortIfText('${abortIfText}') matched at step ${i + 1}`,
              completedSteps: i + 1,
              results,
              postBatchObservation: { window: obs.window, elements: Array.isArray(obs.elements) ? obs.elements.slice(0, 35) : [] },
            }
          }
          if ((expectWindow && !winTitle.includes(expectWindow.toLowerCase())) || (expectText && !elemDump.includes(expectText.toLowerCase()))) {
            return {
              ok: false,
              guardTriggered: `Postcondition failed after step ${i + 1} (expectWindow=${expectWindow ?? "-"}, expectText=${expectText ?? "-"})`,
              completedSteps: i + 1,
              results,
              postBatchObservation: { window: obs.window, elements: Array.isArray(obs.elements) ? obs.elements.slice(0, 35) : [] },
            }
          }
        }
      }
      const finalObs = await this.#computerCommandInner("observe", { window: "focused-window", includeScreenshot: false }).catch(() => undefined)
      return {
        ok: true,
        completedSteps: results.length,
        results,
        postBatchWindow: finalObs && isRecord(finalObs) ? finalObs.window : undefined,
        postBatchElements: finalObs && isRecord(finalObs) && Array.isArray(finalObs.elements) ? finalObs.elements.slice(0, 35) : undefined,
      }
    }

    if (action === "verify") {
      const checks: Array<{ check: string; passed: boolean; detail?: string }> = []
      const windowTarget = asString(payload.window)
      if (asString(payload.windowExists)) {
        const needle = asString(payload.windowExists)!.toLowerCase()
        const wRes = await this.windows.request("windows", {})
        const list = wRes.ok && isRecord(wRes.data) && Array.isArray(wRes.data.windows) ? wRes.data.windows : []
        const hit = list.some((w) => isRecord(w) && `${asString(w.title) ?? ""} ${asString(w.processName) ?? ""}`.toLowerCase().includes(needle))
        checks.push({ check: `windowExists(${payload.windowExists})`, passed: hit })
      }
      if (asString(payload.windowFocused)) {
        const needle = asString(payload.windowFocused)!.toLowerCase()
        const info = await this.windows.request("screen_info", {})
        const fg = info.ok && isRecord(info.data) && isRecord(info.data.foregroundWindow) ? info.data.foregroundWindow : {}
        const hay = `${asString(fg.title) ?? ""} ${asString(fg.processName) ?? ""}`.toLowerCase()
        checks.push({ check: `windowFocused(${payload.windowFocused})`, passed: hay.includes(needle), detail: asString(fg.title) })
      }
      if (asString(payload.clipboardContains)) {
        const needle = asString(payload.clipboardContains)!.toLowerCase()
        const current = clipboard.readText()
        checks.push({ check: `clipboardContains(${payload.clipboardContains})`, passed: current.toLowerCase().includes(needle) })
      }
      if (asString(payload.textPresent)) {
        const found = await this.#computerCommandInner("find_text", { text: payload.textPresent, window: windowTarget, includeOcr: true })
        checks.push({ check: `textPresent(${payload.textPresent})`, passed: Boolean(found.found), detail: `matches=${found.count ?? 0}` })
      }
      if (Boolean(payload.screenChanged)) {
        const shot = await this.windows.request("screenshot", { window: windowTarget, maxWidth: 960 })
        const hash = shot.ok && isRecord(shot.data) ? (asString(shot.data.hash) ?? "") : ""
        const changed = Boolean(hash && hash !== this.#lastScreenHash)
        if (hash) this.#lastScreenHash = hash
        checks.push({ check: "screenChanged", passed: changed })
      }
      if (checks.length === 0) throw new Error("Provide at least one check: textPresent, windowExists, windowFocused, clipboardContains, or screenChanged.")
      return { ok: true, passed: checks.every((c) => c.passed), checks }
    }

    throw new Error(`Unsupported computer-use action: ${action}`)
  }

  #parseOcrLines(rawLines: unknown): OcrLineBox[] {
    if (!Array.isArray(rawLines)) return []
    const parsed: OcrLineBox[] = []
    for (const line of rawLines) {
      if (!isRecord(line)) continue
      const text = asString(line.text)?.trim() ?? ""
      if (!text) continue
      const bounds = rect(line.bounds)
      const x = asNumber(line.x) ?? (bounds ? Math.round(bounds.x + bounds.width / 2) : 0)
      const y = asNumber(line.y) ?? (bounds ? Math.round(bounds.y + bounds.height / 2) : 0)
      const words: OcrWordBox[] = []
      if (Array.isArray(line.words)) {
        for (const w of line.words) {
          if (!isRecord(w)) continue
          const wt = asString(w.text)?.trim() ?? ""
          if (!wt) continue
          const wb = rect(w.bounds)
          words.push({
            text: wt,
            x: asNumber(w.x) ?? (wb ? Math.round(wb.x + wb.width / 2) : x),
            y: asNumber(w.y) ?? (wb ? Math.round(wb.y + wb.height / 2) : y),
            bounds: wb,
          })
        }
      }
      parsed.push({ text, x, y, bounds, words })
    }
    return parsed
  }

  #ingestObserveRaw(
    raw: Record<string, unknown>,
    options: { windowFallback?: string; prefix?: "@u" | "@a" | "@b"; clearExisting?: boolean; maxElements?: number } = {},
  ) {
    const win = isRecord(raw.window) ? raw.window : {}
    const windowId = asString(win.id) ?? options.windowFallback ?? "focused-window"
    const winBounds = rect(win.bounds)
    const prefix = options.prefix ?? "@u"
    const nodes = Array.isArray(raw.nodes) ? raw.nodes : []
    const clearExisting = options.clearExisting !== false

    if (clearExisting) {
      this.#latestComputerRefs.clear()
      this.#latestOcrLines = []
    }
    this.#latestWindowId = windowId
    if (winBounds) this.#latestWindowBounds = winBounds

    const elements: Array<Record<string, unknown>> = []
    let idx = 0
    for (const node of nodes) {
      if (!isRecord(node) || !Array.isArray(node.path)) continue
      const ref = `${prefix}${++idx}`
      const bounds = rect(node.bounds)
      const rawCp = isRecord(node.clickPoint) ? node.clickPoint : undefined
      const cpX = rawCp ? asNumber(rawCp.x) : undefined
      const cpY = rawCp ? asNumber(rawCp.y) : undefined
      const clickPoint =
        cpX !== undefined && cpY !== undefined && (cpX !== 0 || cpY !== 0)
          ? { x: Math.round(cpX), y: Math.round(cpY) }
          : bounds && bounds.width > 0 && bounds.height > 0
            ? { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height / 2) }
            : undefined

      const control: GroundableControl = {
        ref,
        windowId,
        path: node.path.filter((v): v is number => typeof v === "number"),
        name: asString(node.name),
        role: asString(node.role),
        value: asString(node.value),
        automationId: asString(node.automationId),
        helpText: asString(node.helpText),
        acceleratorKey: asString(node.acceleratorKey),
        enabled: node.enabled !== false,
        offscreen: node.offscreen === true,
        hasFocus: node.hasFocus === true,
        toggleState: asString(node.toggleState) || undefined,
        selected: node.selected === true,
        bounds,
        clickPoint,
        actions: arrayOfStrings(node.actions),
        source: "uia",
      }
      this.#latestComputerRefs.set(ref, control)
      elements.push({
        ref,
        role: control.role,
        name: control.name,
        value: control.value,
        automationId: control.automationId,
        helpText: control.helpText,
        acceleratorKey: control.acceleratorKey,
        enabled: control.enabled,
        hasFocus: control.hasFocus || undefined,
        toggleState: control.toggleState,
        selected: control.selected || undefined,
        zone: classifySpatialZone(bounds, winBounds),
        x: clickPoint?.x,
        y: clickPoint?.y,
        bounds,
        actions: control.actions,
      })
    }

    const ocrElements: Array<Record<string, unknown>> = []
    let ocrText = ""
    if (isRecord(raw.ocr)) {
      ocrText = asString(raw.ocr.text) ?? ""
      const ocrLines = this.#parseOcrLines(raw.ocr.lines)
      if (ocrLines.length > 0) {
        this.#latestOcrLines = ocrLines
        let oIdx = 0
        for (const line of ocrLines) {
          const ref = `@o${++oIdx}`
          const control: GroundableControl = {
            ref,
            windowId,
            path: [],
            name: line.text,
            role: "OcrText",
            enabled: true,
            bounds: line.bounds,
            clickPoint: { x: Math.round(line.x), y: Math.round(line.y) },
            source: "ocr",
          }
          this.#latestComputerRefs.set(ref, control)
          ocrElements.push({
            ref,
            role: "OcrText",
            name: line.text,
            zone: classifySpatialZone(line.bounds, winBounds),
            x: Math.round(line.x),
            y: Math.round(line.y),
            bounds: line.bounds,
          })
        }
      }
    }

    const focusedControl = isRecord(raw.focusedControl) ? raw.focusedControl : undefined
    const maxElements = options.maxElements ?? 160
    return {
      window: win,
      focusedControl,
      elementCount: elements.length,
      ocrLineCount: ocrElements.length,
      elements: elements.slice(0, maxElements),
      ocrElements: ocrElements.slice(0, 80),
      ocrText: ocrText || undefined,
      screenshotDataUrl:
        isRecord(raw.screenshot) && typeof raw.screenshot.data === "string"
          ? `data:image/png;base64,${raw.screenshot.data}`
          : undefined,
    }
  }

  async #capturePostActionState(windowHint?: string, settleMs = 95): Promise<Record<string, unknown> | undefined> {
    if (process.platform !== "win32") return undefined
    if (settleMs > 0) await new Promise((r) => setTimeout(r, settleMs))
    try {
      const res = await this.windows.request("observe", {
        window: windowHint || "focused-window",
        includeScreenshot: false,
        includeOcr: false,
      })
      if (!res.ok || !isRecord(res.data)) return undefined
      const parsed = this.#ingestObserveRaw(res.data, {
        windowFallback: windowHint || "focused-window",
        maxElements: 40,
      })
      return {
        window: parsed.window,
        focusedControl: parsed.focusedControl,
        elementCount: parsed.elementCount,
        elements: parsed.elements,
        ocrElements: parsed.ocrElements.length > 0 ? parsed.ocrElements.slice(0, 20) : undefined,
      }
    } catch {
      return undefined
    }
  }

  #visibleTargetHints(limit = 10): string {
    const hints: string[] = []
    for (const c of this.#latestComputerRefs.values()) {
      const label = (c.name || c.automationId || c.value || "").trim()
      if (!label) continue
      const role = (c.role ?? "").replace(/^ControlType\./i, "")
      hints.push(`${c.ref}[${role || "Ctrl"}:"${label.slice(0, 32)}"]`)
      if (hints.length >= limit) break
    }
    return hints.join(", ")
  }

  async #groundTarget(
    payload: Record<string, unknown>,
    options: { preferInput?: boolean; allowLiveRefresh?: boolean } = {},
  ): Promise<{
    control?: GroundableControl
    windowId?: string
    path?: number[]
    x?: number
    y?: number
    label?: string
    role?: string
    ref?: string
    via: "coords" | "ref" | "uia-cached" | "uia-live" | "ocr-cached" | "ocr-live"
    score?: number
  } | undefined> {
    const explicitX = asNumber(payload.x)
    const explicitY = asNumber(payload.y)
    const refRaw = asString(payload.ref)?.trim()
    const nameRaw = asString(payload.name)?.trim()
    const roleHint = asString(payload.role)?.trim()
    const targetWindow = asString(payload.window)?.trim()
    const matchIndexRaw = asNumber(payload.index)
    const matchIndex = matchIndexRaw !== undefined && matchIndexRaw >= 1 ? Math.floor(matchIndexRaw) - 1 : 0

    // 1. Exact ref lookup (@uN / @oN / @mN / @aN / @bN)
    if (refRaw) {
      const key = refRaw.startsWith("@") ? refRaw : `@${refRaw}`
      const exact = this.#latestComputerRefs.get(key)
      if (exact) {
        const pt = controlClickPoint(exact)
        return {
          control: exact,
          windowId: exact.windowId || targetWindow || this.#latestWindowId,
          path: exact.path.length > 0 ? exact.path : undefined,
          x: explicitX ?? pt?.x,
          y: explicitY ?? pt?.y,
          label: exact.name || exact.automationId || exact.value || key,
          role: exact.role,
          ref: exact.ref,
          via: "ref",
          score: 150,
        }
      }
    }

    // 2. Explicit coordinates without ref/name
    if (explicitX !== undefined && explicitY !== undefined && !nameRaw) {
      return {
        windowId: targetWindow,
        x: Math.round(explicitX),
        y: Math.round(explicitY),
        via: "coords",
      }
    }

    if (!nameRaw) return undefined

    const pickMatch = (matches: GroundedMatch[]) => {
      if (matches.length === 0) return undefined
      return matches[Math.min(matchIndex, matches.length - 1)]
    }

    // 3. Semantic ranked match over cached UIA/OCR controls (fast path when targetWindow wasn't changed)
    if (!targetWindow && this.#latestComputerRefs.size > 0) {
      const cachedRanked = rankDesktopControls(this.#latestComputerRefs.values(), nameRaw, {
        roleHint,
        preferInput: options.preferInput,
        minScore: 55,
      })
      const hit = pickMatch(cachedRanked)
      if (hit) {
        return {
          control: hit.control,
          windowId: hit.control?.windowId || this.#latestWindowId,
          path: hit.control?.path.length ? hit.control.path : undefined,
          x: explicitX ?? hit.x,
          y: explicitY ?? hit.y,
          label: hit.label,
          role: hit.role,
          ref: hit.ref,
          via: hit.control?.source === "ocr" ? "ocr-cached" : "uia-cached",
          score: hit.score,
        }
      }
    }

    if (options.allowLiveRefresh === false) return undefined

    // 4. Live UIA refresh on target/foreground window + semantic ranking
    try {
      const liveObs = await this.windows.request("observe", {
        window: targetWindow || "focused-window",
        includeScreenshot: false,
        includeOcr: false,
      })
      if (liveObs.ok && isRecord(liveObs.data)) {
        this.#ingestObserveRaw(liveObs.data, { windowFallback: targetWindow || "focused-window" })
        const liveRanked = rankDesktopControls(this.#latestComputerRefs.values(), nameRaw, {
          roleHint,
          preferInput: options.preferInput,
          minScore: 45,
        })
        const hit = pickMatch(liveRanked)
        if (hit) {
          return {
            control: hit.control,
            windowId: hit.control?.windowId || targetWindow || this.#latestWindowId,
            path: hit.control?.path.length ? hit.control.path : undefined,
            x: explicitX ?? hit.x,
            y: explicitY ?? hit.y,
            label: hit.label,
            role: hit.role,
            ref: hit.ref,
            via: hit.control?.source === "ocr" ? "ocr-live" : "uia-live",
            score: hit.score,
          }
        }
      }
    } catch {}

    // 5. Phrase-level WinRT OCR fallback (exact word-span center even in canvas/custom/GPU apps)
    try {
      let lines = this.#latestOcrLines
      if (lines.length === 0) {
        const ocrRes = await this.windows.request("ocr", {
          window: targetWindow || "focused-window",
        })
        if (ocrRes.ok && isRecord(ocrRes.data)) {
          lines = this.#parseOcrLines(ocrRes.data.lines)
          this.#latestOcrLines = lines
        }
      }
      if (lines.length > 0) {
        const phraseMatches = findPhraseMatchesInOcr(lines, nameRaw, 8)
        const hit = pickMatch(phraseMatches)
        if (hit) {
          return {
            windowId: targetWindow || this.#latestWindowId,
            x: explicitX ?? hit.x,
            y: explicitY ?? hit.y,
            label: hit.label,
            role: "OcrText",
            via: "ocr-live",
            score: hit.score,
          }
        }
      }
    } catch {}

    return undefined
  }

  #send(response: ServerResponse, status: number, body: ComputerResponse) {
    response.statusCode = status
    response.end(JSON.stringify(body))
  }
}

function required(payload: Record<string, unknown>, key: string) {
  const value = asString(payload[key])
  if (!value) throw new Error(`Missing required field: ${key}`)
  return value
}

function arrayOfStrings(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []
}

function arrayOfRecords(value: unknown) {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

function pointInRect(x: number, y: number, bounds: ComputerRect) {
  return x >= bounds.x && y >= bounds.y && x <= bounds.x + bounds.width && y <= bounds.y + bounds.height
}

function assertSafeEntry(target: string, value: string) {
  const suspiciousTarget =
    /password|passcode|secret|token|api[-_ ]?key|otp|one[-_ ]?time|verification code|credit card|cvv/i.test(target)
  const suspiciousValue =
    /(?:Bearer\s+[A-Za-z0-9._~+\/-]+=*|sk-[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9_]{16,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/.test(
      value,
    )
  if (suspiciousTarget || suspiciousValue)
    throw new Error("Sensitive entry is disabled. Use the handoff tool so the user can enter it directly.")
}

function rect(value: unknown): ComputerRect | undefined {
  if (!isRecord(value)) return undefined
  const x = asNumber(value.x)
  const y = asNumber(value.y)
  const width = asNumber(value.width)
  const height = asNumber(value.height)
  if ([x, y, width, height].some((item) => item === undefined)) return undefined
  return { x: x as number, y: y as number, width: width as number, height: height as number }
}

function desktopObservation(sessionID: string, raw: Record<string, unknown>): ComputerObservation {
  const window = isRecord(raw.window) ? raw.window : {}
  return {
    observationId: observationId(),
    surface: "desktop",
    sessionID,
    title: asString(window.title),
    text: "",
    state: { windowId: asString(window.id), focused: window.focused === true },
    windows: [
      {
        id: asString(window.id) ?? "focused-window",
        title: asString(window.title) ?? "",
        className: asString(window.className),
        processId: asNumber(window.processId),
        bounds: rect(window.bounds),
        focused: window.focused === true,
      },
    ],
    screenshot:
      isRecord(raw.screenshot) && typeof raw.screenshot.data === "string"
        ? {
            data: raw.screenshot.data,
            mime: asString(raw.screenshot.mime) ?? "image/png",
            filename: asString(raw.screenshot.filename) ?? "desktop.png",
          }
        : undefined,
  }
}

function desktopText(controls: ComputerControl[]) {
  return controls
    .flatMap((control) => [control.role, control.name, control.value, control.description])
    .filter((value): value is string => Boolean(value))
    .join("\n")
}

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_REQUEST_BYTES) throw new Error("Computer-use request exceeded the size limit")
    chunks.push(buffer)
  }
  return Buffer.concat(chunks).toString("utf8")
}
