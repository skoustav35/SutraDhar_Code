export * as ComputerUseTools from "./computer-use"

import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { ToolFailure } from "@sutradhar/llm"
import { Effect, Layer, Schema } from "effect"
import { makeLocationNode } from "../effect/app-node"
import { ToolRegistry } from "./registry"
import { Tool } from "./tool"
import { Tools } from "./tools"

const RUNTIME_FILE = join(homedir(), ".sutradhar", "state", "computer-use-runtime.json")

function resolveBridgeConfig(): { baseUrl: string; token: string } | null {
  try {
    const raw = readFileSync(RUNTIME_FILE, "utf8")
    const parsed = JSON.parse(raw) as { url?: string; token?: string }
    if (parsed.url && parsed.token) {
      return { baseUrl: parsed.url.trim(), token: parsed.token.trim() }
    }
  } catch {
    // Fallback to env
  }
  const baseUrl = process.env.SUTRADHAR_COMPUTER_USE_URL?.trim()
  const token = process.env.SUTRADHAR_COMPUTER_USE_TOKEN?.trim()
  if (baseUrl && token) return { baseUrl, token }
  return null
}

export async function callComputerUseBridge(
  action: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const cfg = resolveBridgeConfig()
  if (!cfg) {
    throw new Error(
      "Sutradhar Computer Use runtime is not connected. Launch or restart Sutradhar Desktop so the native Windows UIA/OS automation bridge registers its live endpoint.",
    )
  }
  const { baseUrl, token } = cfg
  const res = await fetch(`${baseUrl}/v1/computer/${action}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      "x-sutradhar-computer-use-version": "1",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(35_000),
  })
  const parsed = (await res.json().catch(() => ({}))) as {
    ok?: boolean
    error?: string
    data?: Record<string, unknown>
  }
  if (!res.ok || parsed.ok === false) {
    throw new Error(parsed.error || `Computer-use action "${action}" failed with HTTP ${res.status}`)
  }
  return parsed.data ?? {}
}

type DesktopElement = {
  ref: string
  role?: string
  name?: string
  value?: string
  automationId?: string
  helpText?: string
  acceleratorKey?: string
  enabled?: boolean
  hasFocus?: boolean
  toggleState?: string
  selected?: boolean
  zone?: string
  x?: number
  y?: number
  bounds?: { x: number; y: number; width: number; height: number }
}

function formatElementLine(el: DesktopElement): string {
  const role = el.role ? el.role.replace(/^ControlType\./i, "") : "Node"
  const bits = [el.ref, `[${role}]`]
  if (el.zone) bits.push(`{${el.zone}}`)
  if (el.name) bits.push(`"${el.name.slice(0, 80)}"`)
  if (el.value) bits.push(`value="${el.value.slice(0, 50)}"`)
  if (el.automationId && el.automationId !== el.name) bits.push(`id=${el.automationId.slice(0, 40)}`)
  if (el.helpText && el.helpText !== el.name) bits.push(`hint="${el.helpText.slice(0, 45)}"`)
  if (el.acceleratorKey) bits.push(`key=${el.acceleratorKey}`)
  if (el.hasFocus) bits.push("(focused)")
  if (el.selected) bits.push("(selected)")
  if (el.toggleState && el.toggleState !== "Off") bits.push(`(toggle=${el.toggleState})`)
  if (typeof el.x === "number" && typeof el.y === "number") bits.push(`@(${el.x},${el.y})`)
  else if (el.bounds) bits.push(`@(${Math.round(el.bounds.x + el.bounds.width / 2)},${Math.round(el.bounds.y + el.bounds.height / 2)})`)
  if (el.enabled === false) bits.push("(disabled)")
  return "  " + bits.join(" ")
}

export function formatComputerObservation(data: Record<string, unknown>, maxControls = 120): string {
  const win = (data.window ?? {}) as {
    id?: string
    title?: string
    processName?: string
    bounds?: { x: number; y: number; width: number; height: number }
  }
  const lines: string[] = []
  lines.push(
    `Window: ${win.title || "(untitled)"} [${win.processName || "unknown"}] (id=${win.id || "?"})${
      win.bounds ? ` @ ${win.bounds.x},${win.bounds.y} ${win.bounds.width}x${win.bounds.height}` : ""
    }`,
  )
  const focused = data.focusedControl as
    | { name?: string; role?: string; value?: string; x?: number; y?: number }
    | undefined
  if (focused && (focused.name || focused.role)) {
    lines.push(
      `Focused Control: [${(focused.role ?? "Node").replace(/^ControlType\./i, "")}] "${(focused.name ?? "").slice(0, 70)}"${
        focused.value ? ` value="${focused.value.slice(0, 40)}"` : ""
      }${typeof focused.x === "number" && typeof focused.y === "number" ? ` @(${focused.x},${focused.y})` : ""}`,
    )
  }
  const elements = Array.isArray(data.elements) ? (data.elements as DesktopElement[]) : []
  lines.push(`Interactive UIA Controls (${Math.min(elements.length, maxControls)} of ${data.elementCount ?? elements.length}):`)
  for (const el of elements.slice(0, maxControls)) {
    lines.push(formatElementLine(el))
  }
  const ocrElements = Array.isArray(data.ocrElements) ? (data.ocrElements as DesktopElement[]) : []
  if (ocrElements.length > 0) {
    lines.push("", `Fused WinRT OCR Text Anchors (${ocrElements.length} clickable @oN refs):`)
    for (const o of ocrElements.slice(0, 50)) {
      lines.push(formatElementLine(o))
    }
  }
  if (typeof data.screenshotDataUrl === "string") {
    lines.push("", `Screenshot captured (${Math.round(data.screenshotDataUrl.length / 1024)}KB PNG)`)
  }
  return lines.join("\n")
}

export function formatComputerActionResult(summary: string, data: Record<string, unknown>): string {
  const lines: string[] = [summary]
  const meta: string[] = []
  if (typeof data.ref === "string") meta.push(`ref=${data.ref}`)
  if (typeof data.target === "string") meta.push(`target="${data.target.slice(0, 60)}"`)
  if (typeof data.via === "string") meta.push(`via=${data.via}`)
  if (typeof data.groundedVia === "string") meta.push(`grounded=${data.groundedVia}`)
  if (typeof data.x === "number" && typeof data.y === "number") meta.push(`@(${data.x},${data.y})`)
  if (typeof data.verifiedValue === "string") meta.push(`verifiedValue="${data.verifiedValue.slice(0, 60)}"`)
  if (data.submitted === true) meta.push("submitted=true")
  if (meta.length > 0) lines.push(`Details: ${meta.join(" | ")}`)
  if (data.postState && typeof data.postState === "object") {
    lines.push("", "Post-Action Live State:", formatComputerObservation(data.postState as Record<string, unknown>, 35))
  }
  return lines.join("\n")
}

export function formatComputerScreenshotResult(data: Record<string, unknown>): string {
  const dataUrl = typeof data.dataUrl === "string" ? data.dataUrl : ""
  const imgW = data.imageWidth ?? data.width ?? "?"
  const imgH = data.imageHeight ?? data.height ?? "?"
  const curStr =
    typeof data.cursorX === "number" && typeof data.cursorY === "number"
      ? ` | Cursor Crosshair: (${data.cursorX}, ${data.cursorY})`
      : ""
  return [
    `Desktop Screenshot Captured (PNG attached directly for vision inspection):`,
    `Screen Region: origin=(${data.x ?? 0},${data.y ?? 0}) size=${data.width ?? "?"}x${data.height ?? "?"} | Image=${imgW}x${imgH}${curStr}`,
    `Coordinate Grid: ${data.showGrid === false ? "off" : "ON (100px ruler ticks show exact physical screen X/Y — pass those numbers directly to computer_click/computer_drag/computer_draw with coordSpace='screen', or pass coordSpace='image' / 'normalized_1000')"}`,
    `Screen Changed: ${data.screenChanged === undefined ? "unknown" : String(data.screenChanged)} | PNG: ${dataUrl ? `${Math.round(dataUrl.length / 1024)}KB` : "none"}`,
  ].join("\n")
}

export function formatComputerSmartSnapshotResult(data: Record<string, unknown>): string {
  const mode = typeof data.mode === "string" ? data.mode : "som"
  const activeWin =
    data.activeWindow && typeof data.activeWindow === "object"
      ? (data.activeWindow as { title?: string; processName?: string; bounds?: { x?: number; y?: number; width?: number; height?: number } })
      : undefined
  const curStr =
    typeof data.cursorX === "number" && typeof data.cursorY === "number"
      ? `(${data.cursorX}, ${data.cursorY})`
      : "unknown"
  const marks = Array.isArray(data.marks)
    ? (data.marks as Array<{ ref?: string; source?: string; role?: string; text?: string; x?: number; y?: number }>)
    : []
  const dataUrl = typeof data.dataUrl === "string" ? data.dataUrl : ""
  const lines: string[] = [
    `Smart Snapshot [${mode.toUpperCase()}] (PNG attached for direct visual perception):`,
    `Screen: origin=(${data.x ?? 0},${data.y ?? 0}) size=${data.width ?? "?"}x${data.height ?? "?"} | Live Mouse Pointer: ${curStr} | Changed: ${
      data.screenChanged === undefined ? "unknown" : String(data.screenChanged)
    }${dataUrl ? ` | PNG: ${Math.round(dataUrl.length / 1024)}KB` : ""}`,
  ]
  if (activeWin?.title || activeWin?.processName) {
    lines.push(
      `Active Foreground Window: "${activeWin.title || "(untitled)"}" [${activeWin.processName || "unknown"}]`,
    )
  }
  if (marks.length > 0) {
    lines.push(
      `Grounded Clickable Targets (${marks.length} @mN marks — drive your real mouse pointer & keyboard directly via computer_click / computer_move / computer_type / computer_smart_action):`,
    )
    for (const m of marks.slice(0, 110)) {
      const role = (m.role ?? m.source ?? "Mark").replace(/^ControlType\./i, "")
      lines.push(
        `  ${m.ref ?? "?"} [${role}] "${(m.text ?? "").slice(0, 75)}" @(${m.x ?? "?"},${m.y ?? "?"})${
          m.source ? ` (${m.source})` : ""
        }`,
      )
    }
  } else {
    lines.push(
      `Coordinate Grid: ${data.showGrid === false ? "off" : "ON (100px physical pixel ruler + red cursor crosshair — pass exact X/Y directly to computer_move / computer_click / computer_drag / computer_type)"}`,
    )
  }
  return lines.join("\n")
}

export function formatComputerSomResult(data: Record<string, unknown>): string {
  const marks = Array.isArray(data.marks)
    ? (data.marks as Array<{ ref?: string; source?: string; role?: string; text?: string; x?: number; y?: number }>)
    : []
  const dataUrl = typeof data.dataUrl === "string" ? data.dataUrl : ""
  const lines: string[] = [
    `Set-of-Mark Capture: ${data.width ?? "?"}x${data.height ?? "?"} | Marks: ${marks.length} | Screen Changed: ${
      data.screenChanged === undefined ? "unknown" : String(data.screenChanged)
    }${dataUrl ? ` | Image: ${Math.round(dataUrl.length / 1024)}KB PNG` : ""}`,
    "Clickable @mN Marks (pass ref='@mN' directly to computer_click / computer_type / computer_smart_action):",
  ]
  for (const m of marks.slice(0, 110)) {
    const role = (m.role ?? m.source ?? "Mark").replace(/^ControlType\./i, "")
    lines.push(
      `  ${m.ref ?? "?"} [${role}] "${(m.text ?? "").slice(0, 75)}" @(${m.x ?? "?"},${m.y ?? "?"})${
        m.source ? ` (${m.source})` : ""
      }`,
    )
  }
  return lines.join("\n")
}

export function formatComputerOcrResult(data: Record<string, unknown>): string {
  const rawLines = Array.isArray(data.lines)
    ? (data.lines as Array<{ ref?: string; text?: string; x?: number; y?: number }>)
    : []
  const out: string[] = [`WinRT OCR Lines (${rawLines.length}):`]
  for (const l of rawLines.slice(0, 100)) {
    out.push(`  ${l.ref ?? "@o?"} "${(l.text ?? "").slice(0, 95)}" @(${l.x ?? "?"},${l.y ?? "?"})`)
  }
  return out.join("\n")
}

export function formatComputerFindTextResult(data: Record<string, unknown>): string {
  const matches = Array.isArray(data.matches)
    ? (data.matches as Array<{
        ref?: string
        source?: string
        score?: number
        role?: string
        text?: string
        x?: number
        y?: number
      }>)
    : []
  if (matches.length === 0) {
    return `Find Text "${String(data.query ?? "")}": NO MATCHES FOUND. Try computer_observe(includeOcr=true) or computer_som_screenshot.`
  }
  const out: string[] = [`Find Text "${String(data.query ?? "")}" (${matches.length} ranked matches):`]
  for (const m of matches) {
    const role = (m.role ?? "Text").replace(/^ControlType\./i, "")
    out.push(
      `  ${m.ref ?? ""} [${role}] "${(m.text ?? "").slice(0, 85)}" @(${m.x ?? "?"},${m.y ?? "?"}) [score=${m.score ?? "?"}, src=${m.source ?? "?"}]`,
    )
  }
  return out.join("\n")
}

export function formatDualObservation(data: Record<string, unknown>): string {
  const formatSide = (label: string, side: unknown) => {
    const s = (side ?? {}) as {
      window?: { title?: string; processName?: string; id?: string; bounds?: { x: number; y: number; width: number; height: number } }
      elements?: DesktopElement[]
    }
    const w = s.window ?? {}
    const out: string[] = [
      `=== ${label}: ${w.title || "(untitled)"} [${w.processName || "?"}] (id=${w.id || "?"})${
        w.bounds ? ` @ ${w.bounds.x},${w.bounds.y} ${w.bounds.width}x${w.bounds.height}` : ""
      } ===`,
    ]
    for (const el of (s.elements ?? []).slice(0, 65)) {
      const bits = [el.ref, el.role ? `[${el.role.replace("ControlType.", "")}]` : "[Node]"]
      if (el.name) bits.push(`"${el.name.slice(0, 70)}"`)
      if (el.value) bits.push(`value="${el.value.slice(0, 40)}"`)
      if (el.bounds) bits.push(`(${el.bounds.x},${el.bounds.y} ${el.bounds.width}x${el.bounds.height})`)
      out.push("  " + bits.join(" "))
    }
    return out.join("\n")
  }
  const lines = [formatSide("WINDOW A", data.windowA), "", formatSide("WINDOW B", data.windowB)]
  if (typeof data.compositeScreenshotDataUrl === "string") {
    lines.push("", `Composite side-by-side screenshot captured (base64 PNG length: ${data.compositeScreenshotDataUrl.length} chars)`)
  }
  return lines.join("\n")
}

export function formatSmartActionResult(data: Record<string, unknown>): string {
  const lines: string[] = []
  const ok = data.ok !== false
  const passed = data.postconditionPassed !== false
  lines.push(
    `Smart Action: ${data.executedAction ?? "click"} (${data.intent ?? "step"}) -> ${ok ? "EXECUTED" : "FAILED"} [grounding=${data.healedVia ?? "direct"}${
      typeof data.x === "number" && typeof data.y === "number" ? ` @ ${data.x},${data.y}` : ""
    }]`,
  )
  lines.push(
    `Postcondition: ${passed ? "PASSED" : `ATTENTION (${String(data.postconditionDetail ?? "unverified")})`}`,
  )
  if (typeof data.recoveryAdvice === "string") {
    lines.push(`Recovery Advice: ${data.recoveryAdvice}`)
  }
  if (data.planProgress && typeof data.planProgress === "object") {
    const prog = data.planProgress as {
      goal?: string
      currentStepIndex?: number
      totalSteps?: number
      nextStep?: { step?: number; intent?: string; expectedOutcome?: string } | null
    }
    lines.push(
      `Forward Plan [${(prog.currentStepIndex ?? 0)}/${prog.totalSteps ?? "?"} completed]: ${prog.goal ?? ""}${
        prog.nextStep?.intent
          ? ` | NEXT -> Step ${prog.nextStep.step ?? ""}: ${prog.nextStep.intent}${
              prog.nextStep.expectedOutcome ? ` (expect: ${prog.nextStep.expectedOutcome})` : ""
            }`
          : " | ALL PLANNED STEPS COMPLETED"
      }`,
    )
  }
  const win = (data.window ?? {}) as {
    id?: string
    title?: string
    processName?: string
    bounds?: { x: number; y: number; width: number; height: number }
  }
  if (win.title || win.processName) {
    lines.push(
      `Active Window: ${win.title || "(untitled)"} [${win.processName || "?"}] (id=${win.id || "?"})${
        win.bounds ? ` @ ${win.bounds.x},${win.bounds.y} ${win.bounds.width}x${win.bounds.height}` : ""
      }`,
    )
  }
  const elements = Array.isArray(data.elements) ? (data.elements as DesktopElement[]) : []
  if (elements.length > 0) {
    lines.push(`Updated Interactive Controls (${elements.length} shown):`)
    for (const el of elements.slice(0, 45)) {
      const bits = [el.ref, el.role ? `[${el.role.replace("ControlType.", "")}]` : "[Node]"]
      if (el.name) bits.push(`"${el.name.slice(0, 72)}"`)
      if (el.value) bits.push(`value="${el.value.slice(0, 44)}"`)
      if (el.bounds) bits.push(`(${el.bounds.x},${el.bounds.y} ${el.bounds.width}x${el.bounds.height})`)
      lines.push("  " + bits.join(" "))
    }
  }
  return lines.join("\n")
}

function runBridge(action: string, payload: Record<string, unknown>) {
  return Effect.tryPromise({
    try: () => callComputerUseBridge(action, payload),
    catch: (error) => ToolFailure.make({ message: error instanceof Error ? error.message : String(error) }),
  })
}

const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* Tools.Service

    yield* tools
      .register({
        computer_screen_info: Tool.withPermission(
          Tool.make({
            description:
              "Inspect all connected displays (resolution, bounds, working areas), current mouse cursor position, and the active foreground OS window.",
            input: Schema.Struct({}),
            output: Schema.String,
            execute: () => runBridge("screen_info", {}).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_screen_info",
        ),

        computer_screenshot: Tool.withPermission(
          Tool.make({
            description:
              "Capture a high-resolution PNG screenshot of the full desktop, all monitors, a specific monitor, a specific window by title/process/id, or a custom (x, y, width, height) screen region.",
            input: Schema.Struct({
              window: Schema.optional(Schema.String),
              screenIndex: Schema.optional(Schema.Number),
              allScreens: Schema.optional(Schema.Boolean),
              x: Schema.optional(Schema.Number),
              y: Schema.optional(Schema.Number),
              width: Schema.optional(Schema.Number),
              height: Schema.optional(Schema.Number),
              maxWidth: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) => runBridge("screenshot", input).pipe(Effect.map(formatComputerScreenshotResult)),
          }),
          "computer_screenshot",
        ),

        computer_windows: Tool.withPermission(
          Tool.make({
            description:
              "List all visible OS desktop windows with their window IDs, titles, process names, PIDs, screen bounds, and focused/minimized/maximized states.",
            input: Schema.Struct({
              filter: Schema.optional(Schema.String),
            }),
            output: Schema.String,
            execute: (input) => runBridge("windows", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_windows",
        ),

        computer_window_manage: Tool.withPermission(
          Tool.make({
            description:
              "Focus, minimize, maximize, restore, close, or move/resize any desktop window by window ID, title substring, or process name. Focus/restore/maximize returns live post-action controls.",
            input: Schema.Struct({
              window: Schema.String,
              action: Schema.Literals(["focus", "minimize", "maximize", "restore", "close", "move_resize"]),
              x: Schema.optional(Schema.Number),
              y: Schema.optional(Schema.Number),
              width: Schema.optional(Schema.Number),
              height: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("window_manage", input).pipe(
                Effect.map((d) => formatComputerActionResult(`Window ${input.action}: ${input.window}`, d)),
              ),
          }),
          "computer_window_manage",
        ),

        computer_launch_app: Tool.withPermission(
          Tool.make({
            description:
              "Launch any native desktop application, Windows utility, file, folder, or URI (e.g. 'notepad', 'calc', 'explorer', 'code', 'ms-settings:', or a file path).",
            input: Schema.Struct({
              target: Schema.String,
              args: Schema.optional(Schema.String),
              workingDir: Schema.optional(Schema.String),
            }),
            output: Schema.String,
            execute: (input) => runBridge("launch_app", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_launch_app",
        ),

        computer_observe: Tool.withPermission(
          Tool.make({
            description:
              "Deep-inspect the foreground or named OS window via DPI-aware Windows UIA (depth 18) + optional/auto WinRT OCR fusion, returning focused control, spatial zones, and clickable @uN/@oN refs.",
            input: Schema.Struct({
              window: Schema.optional(Schema.String),
              includeScreenshot: Schema.optional(Schema.Boolean),
              includeOcr: Schema.optional(Schema.Boolean),
              maxElements: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) => runBridge("observe", input).pipe(Effect.map((d) => formatComputerObservation(d))),
          }),
          "computer_observe",
        ),

        computer_click: Tool.withPermission(
          Tool.make({
            description:
              "Self-healing desktop click: resolves @uN/@oN/@mN refs OR ranks live UIA + WinRT OCR phrases by name & optional role/index, forces target window to foreground, scrolls into view, clicks via SendInput/UIA pattern, and returns refreshed post-action controls.",
            input: Schema.Struct({
              ref: Schema.optional(Schema.String),
              name: Schema.optional(Schema.String),
              role: Schema.optional(Schema.String),
              window: Schema.optional(Schema.String),
              index: Schema.optional(Schema.Number),
              x: Schema.optional(Schema.Number),
              y: Schema.optional(Schema.Number),
              button: Schema.optional(Schema.Literals(["left", "right", "middle"])),
              clickCount: Schema.optional(Schema.Number),
              preferUiaInvoke: Schema.optional(Schema.Boolean),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("click", input).pipe(
                Effect.map((d) =>
                  formatComputerActionResult(
                    `Clicked ${input.ref || input.name || `${input.x},${input.y}`}`,
                    d,
                  ),
                ),
              ),
          }),
          "computer_click",
        ),

        computer_move: Tool.withPermission(
          Tool.make({
            description:
              "Smoothly glide the native OS mouse cursor to a semantic @uN/@oN/@mN ref, UI element name, or absolute screen (x, y) coordinates.",
            input: Schema.Struct({
              ref: Schema.optional(Schema.String),
              name: Schema.optional(Schema.String),
              role: Schema.optional(Schema.String),
              window: Schema.optional(Schema.String),
              x: Schema.optional(Schema.Number),
              y: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) => runBridge("move", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_move",
        ),

        computer_drag: Tool.withPermission(
          Tool.make({
            description:
              "Perform a smooth mouse drag-and-drop across the desktop from (fromX, fromY) to (toX, toY) or along a custom waypoint path.",
            input: Schema.Struct({
              fromX: Schema.optional(Schema.Number),
              fromY: Schema.optional(Schema.Number),
              toX: Schema.optional(Schema.Number),
              toY: Schema.optional(Schema.Number),
              path: Schema.optional(Schema.Array(Schema.Struct({ x: Schema.Number, y: Schema.Number }))),
            }),
            output: Schema.String,
            execute: (input) => runBridge("drag", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_drag",
        ),

        computer_type: Tool.withPermission(
          Tool.make({
            description:
              "Type Unicode text into the focused OS control or into a target @uN/@oN/@mN ref / input name / (x, y) point (auto-preferring Edit/ComboBox controls, verifying typed value via ValuePattern, and returning refreshed post-action controls). Blocks passwords/tokens.",
            input: Schema.Struct({
              text: Schema.String,
              ref: Schema.optional(Schema.String),
              name: Schema.optional(Schema.String),
              role: Schema.optional(Schema.String),
              window: Schema.optional(Schema.String),
              index: Schema.optional(Schema.Number),
              x: Schema.optional(Schema.Number),
              y: Schema.optional(Schema.Number),
              clear: Schema.optional(Schema.Boolean),
              submit: Schema.optional(Schema.Boolean),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("type", input).pipe(
                Effect.map((d) =>
                  formatComputerActionResult(
                    `Typed ${input.text.length} chars into ${input.ref || input.name || "focused control"}`,
                    d,
                  ),
                ),
              ),
          }),
          "computer_type",
        ),

        computer_press_key: Tool.withPermission(
          Tool.make({
            description:
              "Press any keyboard key or global OS shortcut combo (e.g. 'Enter', 'Tab', 'Escape', 'Ctrl+C', 'Ctrl+V', 'Ctrl+S', 'Alt+Tab', 'Win+R', 'F5', 'PrintScreen') and return refreshed post-action controls.",
            input: Schema.Struct({
              key: Schema.String,
              modifiers: Schema.optional(Schema.Array(Schema.String)),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("press_key", input).pipe(
                Effect.map((d) => formatComputerActionResult(`Pressed ${input.key}`, d)),
              ),
          }),
          "computer_press_key",
        ),

        computer_scroll: Tool.withPermission(
          Tool.make({
            description:
              "Scroll up, down, left, or right using native OS mouse wheel events at the current cursor position, a target @uN ref/name, or (x, y) coordinates, returning refreshed post-action controls.",
            input: Schema.Struct({
              direction: Schema.Literals(["up", "down", "left", "right"]),
              amount: Schema.optional(Schema.Number),
              ref: Schema.optional(Schema.String),
              name: Schema.optional(Schema.String),
              x: Schema.optional(Schema.Number),
              y: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("scroll", input).pipe(
                Effect.map((d) => formatComputerActionResult(`Scrolled ${input.direction}`, d)),
              ),
          }),
          "computer_scroll",
        ),

        computer_clipboard: Tool.withPermission(
          Tool.make({
            description: "Read, write, or clear the system OS clipboard text cleanly.",
            input: Schema.Struct({
              action: Schema.Literals(["read", "write", "clear"]),
              text: Schema.optional(Schema.String),
            }),
            output: Schema.String,
            execute: (input) => runBridge("clipboard", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_clipboard",
        ),

        computer_wait: Tool.withPermission(
          Tool.make({
            description:
              "Wait for a duration in milliseconds OR poll until an OS window matching windowTitle/process name appears.",
            input: Schema.Struct({
              ms: Schema.optional(Schema.Number),
              windowTitle: Schema.optional(Schema.String),
              timeoutMs: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) => runBridge("wait", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_wait",
        ),

        computer_workspace_arrange: Tool.withPermission(
          Tool.make({
            description:
              "Snap and arrange 2 to 4 OS windows simultaneously with DWM border accuracy (side_by_side, left_right_60_40, left_right_40_60, top_bottom, triple_columns, quad_grid) so multiple apps run visibly together.",
            input: Schema.Struct({
              windows: Schema.Array(Schema.String),
              layout: Schema.optional(
                Schema.Literals(["side_by_side", "left_right_60_40", "left_right_40_60", "top_bottom", "triple_columns", "quad_grid"]),
              ),
              screenIndex: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) => runBridge("workspace_arrange", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_workspace_arrange",
        ),

        computer_dual_observe: Tool.withPermission(
          Tool.make({
            description:
              "Observe TWO OS windows simultaneously in one atomic call (auto-snapping side-by-side when arrange=true), returning @aN controls for Window A, @bN controls for Window B, and an optional stitched side-by-side composite screenshot.",
            input: Schema.Struct({
              windowA: Schema.String,
              windowB: Schema.String,
              arrange: Schema.optional(Schema.Boolean),
              layout: Schema.optional(
                Schema.Literals(["side_by_side", "left_right_60_40", "left_right_40_60", "top_bottom"]),
              ),
              screenIndex: Schema.optional(Schema.Number),
              includeScreenshot: Schema.optional(Schema.Boolean),
            }),
            output: Schema.String,
            execute: (input) => runBridge("dual_observe", input).pipe(Effect.map(formatDualObservation)),
          }),
          "computer_dual_observe",
        ),

        computer_transfer: Tool.withPermission(
          Tool.make({
            description:
              "Atomic cross-window copy & paste: capture content from sourceWindow (via selection Ctrl+C, all Ctrl+A+C, direct UIA element extraction, or WinRT OCR), optionally save into a named clipboard slot, focus targetWindow, and paste cleanly while preserving the user's original clipboard.",
            input: Schema.Struct({
              sourceWindow: Schema.String,
              targetWindow: Schema.String,
              mode: Schema.optional(Schema.Literals(["selection", "all", "element", "ocr"])),
              sourceRef: Schema.optional(Schema.String),
              sourceName: Schema.optional(Schema.String),
              sourceX: Schema.optional(Schema.Number),
              sourceY: Schema.optional(Schema.Number),
              targetRef: Schema.optional(Schema.String),
              targetName: Schema.optional(Schema.String),
              targetX: Schema.optional(Schema.Number),
              targetY: Schema.optional(Schema.Number),
              pasteMode: Schema.optional(Schema.Literals(["paste", "type"])),
              clearTarget: Schema.optional(Schema.Boolean),
              submit: Schema.optional(Schema.Boolean),
              slot: Schema.optional(Schema.String),
              preserveClipboard: Schema.optional(Schema.Boolean),
            }),
            output: Schema.String,
            execute: (input) => runBridge("transfer", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_transfer",
        ),

        computer_clipboard_slots: Tool.withPermission(
          Tool.make({
            description:
              "Multi-slot named clipboard vault & history ring (save, load, read, list, history, clear). Store multiple extracted values under named slots (e.g. 'invoice_id', 'total') for multi-field cross-window transfers.",
            input: Schema.Struct({
              action: Schema.Literals(["save", "load", "read", "list", "history", "clear"]),
              slot: Schema.optional(Schema.String),
              text: Schema.optional(Schema.String),
              sourceWindow: Schema.optional(Schema.String),
            }),
            output: Schema.String,
            execute: (input) => runBridge("clipboard_slots", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_clipboard_slots",
        ),

        computer_ocr: Tool.withPermission(
          Tool.make({
            description:
              "Run fast offline native Windows WinRT OCR on any window, monitor, or custom screen region, returning extracted text lines and clickable @oN coordinates even for canvas, PDF, Electron, or legacy apps.",
            input: Schema.Struct({
              window: Schema.optional(Schema.String),
              screenIndex: Schema.optional(Schema.Number),
              allScreens: Schema.optional(Schema.Boolean),
              x: Schema.optional(Schema.Number),
              y: Schema.optional(Schema.Number),
              width: Schema.optional(Schema.Number),
              height: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) => runBridge("ocr", input).pipe(Effect.map(formatComputerOcrResult)),
          }),
          "computer_ocr",
        ),

        computer_som_screenshot: Tool.withPermission(
          Tool.make({
            description:
              "Capture a Set-of-Mark (SoM) visually annotated PNG fusing Windows UIA interactive controls + WinRT OCR text anchors, returning a clean compact table of clickable @mN refs.",
            input: Schema.Struct({
              window: Schema.optional(Schema.String),
              screenIndex: Schema.optional(Schema.Number),
              allScreens: Schema.optional(Schema.Boolean),
              x: Schema.optional(Schema.Number),
              y: Schema.optional(Schema.Number),
              width: Schema.optional(Schema.Number),
              height: Schema.optional(Schema.Number),
              includeOcr: Schema.optional(Schema.Boolean),
              maxWidth: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) => runBridge("som_screenshot", input).pipe(Effect.map(formatComputerSomResult)),
          }),
          "computer_som_screenshot",
        ),

        computer_find_text: Tool.withPermission(
          Tool.make({
            description:
              "Locate any visible text or button on screen or inside a named window using scored Windows UIA + phrase-level WinRT OCR search, returning ranked clickable @uN/@oN refs and exact (x, y) coordinates.",
            input: Schema.Struct({
              text: Schema.String,
              role: Schema.optional(Schema.String),
              window: Schema.optional(Schema.String),
              screenIndex: Schema.optional(Schema.Number),
              includeOcr: Schema.optional(Schema.Boolean),
            }),
            output: Schema.String,
            execute: (input) => runBridge("find_text", input).pipe(Effect.map(formatComputerFindTextResult)),
          }),
          "computer_find_text",
        ),

        computer_plan: Tool.withPermission(
          Tool.make({
            description:
              "Multi-step forward-thinking cognitive planner for flawless human-like Computer Use. Declare a 2–12 step lookahead horizon BEFORE acting (with intent, expectedOutcome, fallback, and risk per step), advance steps, replan dynamically on unexpected dialogs/states, or mark complete.",
            input: Schema.Struct({
              action: Schema.optional(Schema.Literals(["set", "advance", "replan", "complete", "clear", "get"])),
              goal: Schema.optional(Schema.String),
              currentState: Schema.optional(Schema.String),
              reflection: Schema.optional(Schema.String),
              steps: Schema.optional(
                Schema.Array(
                  Schema.Struct({
                    intent: Schema.String,
                    tool: Schema.optional(Schema.String),
                    target: Schema.optional(Schema.String),
                    expectedOutcome: Schema.optional(Schema.String),
                    fallback: Schema.optional(Schema.String),
                    risk: Schema.optional(Schema.Literals(["low", "medium", "high"])),
                  }),
                ),
              ),
            }),
            output: Schema.String,
            execute: (input) => runBridge("plan", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_plan",
        ),

        computer_smart_action: Tool.withPermission(
          Tool.make({
            description:
              "Fast single-round-trip human Computer Use action: optional window pre-focus + self-healing target grounding (@ref -> live Windows UIA name -> WinRT OCR fallback) + Fitts's-law minimum-jerk Bezier cursor motion + action (click, double_click, right_click, click_and_type, type, press_key, scroll, focus) + adaptive UI frame-settle + postcondition check + live @uN delta observation + automatic forward-plan advancement.",
            input: Schema.Struct({
              intent: Schema.optional(Schema.String),
              action: Schema.Literals([
                "click",
                "double_click",
                "right_click",
                "click_and_type",
                "type",
                "press_key",
                "scroll",
                "focus",
              ]),
              window: Schema.optional(Schema.String),
              ref: Schema.optional(Schema.String),
              name: Schema.optional(Schema.String),
              role: Schema.optional(Schema.String),
              index: Schema.optional(Schema.Number),
              preferUiaInvoke: Schema.optional(Schema.Boolean),
              x: Schema.optional(Schema.Number),
              y: Schema.optional(Schema.Number),
              button: Schema.optional(Schema.Literals(["left", "right", "middle"])),
              clickCount: Schema.optional(Schema.Number),
              text: Schema.optional(Schema.String),
              clear: Schema.optional(Schema.Boolean),
              submit: Schema.optional(Schema.Boolean),
              key: Schema.optional(Schema.String),
              modifiers: Schema.optional(Schema.Array(Schema.String)),
              direction: Schema.optional(Schema.Literals(["up", "down", "left", "right"])),
              amount: Schema.optional(Schema.Number),
              speed: Schema.optional(Schema.Literals(["fast", "human", "precise"])),
              expectedText: Schema.optional(Schema.String),
              expectedWindow: Schema.optional(Schema.String),
              settleMs: Schema.optional(Schema.Number),
              advancePlanStep: Schema.optional(Schema.Boolean),
            }),
            output: Schema.String,
            execute: (input) => runBridge("smart_action", input).pipe(Effect.map(formatSmartActionResult)),
          }),
          "computer_smart_action",
        ),

        computer_batch: Tool.withPermission(
          Tool.make({
            description:
              "Speculatively execute a guarded forward-thinking chain of 1-15 desktop actions in a single low-latency round-trip with per-step postcondition guards (expectWindow, expectText, abortIfText), kill-switch checks, and live post-batch UIA observation.",
            input: Schema.Struct({
              speed: Schema.optional(Schema.Literals(["fast", "human", "precise"])),
              steps: Schema.Array(
                Schema.Struct({
                  action: Schema.String,
                  params: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
                  delayAfterMs: Schema.optional(Schema.Number),
                  expectWindow: Schema.optional(Schema.String),
                  expectText: Schema.optional(Schema.String),
                  abortIfText: Schema.optional(Schema.String),
                }),
              ),
            }),
            output: Schema.String,
            execute: (input) => runBridge("batch", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_batch",
        ),

        computer_verify: Tool.withPermission(
          Tool.make({
            description:
              "Verify post-action desktop conditions (textPresent via UIA+OCR, windowExists, windowFocused, clipboardContains, or screenChanged pixel hash diff) to prove outcomes and break no-op click loops.",
            input: Schema.Struct({
              window: Schema.optional(Schema.String),
              textPresent: Schema.optional(Schema.String),
              windowExists: Schema.optional(Schema.String),
              windowFocused: Schema.optional(Schema.String),
              clipboardContains: Schema.optional(Schema.String),
              screenChanged: Schema.optional(Schema.Boolean),
            }),
            output: Schema.String,
            execute: (input) => runBridge("verify", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_verify",
        ),

        computer_handoff: Tool.withPermission(
          Tool.make({
            description:
              "Pause Computer Use for safe human takeover (logins, 2FA/OTP, payments, CAPTCHAs, destructive actions) or resume after the user finishes.",
            input: Schema.Struct({
              action: Schema.optional(Schema.Literals(["pause", "resume"])),
              reason: Schema.optional(Schema.String),
            }),
            output: Schema.String,
            execute: (input) => runBridge("handoff", input).pipe(Effect.map((d) => JSON.stringify(d, null, 2))),
          }),
          "computer_handoff",
        ),
      })
      .pipe(Effect.orDie)
  }),
)

export const node = makeLocationNode({
  name: "tool/computer-use",
  layer,
  deps: [ToolRegistry.node],
})
