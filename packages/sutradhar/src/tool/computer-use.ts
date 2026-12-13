import { Effect, Schema } from "effect"
import {
  callComputerUseBridge,
  formatComputerActionResult,
  formatComputerFindTextResult,
  formatComputerObservation,
  formatComputerOcrResult,
  formatComputerScreenshotResult,
  formatComputerSmartSnapshotResult,
  formatComputerSomResult,
  formatDualObservation,
  formatSmartActionResult,
} from "@sutradhar/core/tool/computer-use"
import * as Tool from "./tool"

function extractImageAttachments(data: Record<string, unknown>) {
  const candidates = [
    typeof data.dataUrl === "string" ? data.dataUrl : undefined,
    typeof data.screenshotDataUrl === "string" ? data.screenshotDataUrl : undefined,
    typeof data.compositeScreenshotDataUrl === "string" ? data.compositeScreenshotDataUrl : undefined,
  ]
  if (data.postState && typeof data.postState === "object") {
    const ps = data.postState as Record<string, unknown>
    if (typeof ps.screenshotDataUrl === "string") candidates.push(ps.screenshotDataUrl)
  }
  const seen = new Set<string>()
  const attachments: Array<{ type: "file"; mime: string; url: string }> = []
  for (const url of candidates) {
    if (!url || !url.startsWith("data:image/") || seen.has(url)) continue
    seen.add(url)
    const mimeMatch = url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/)
    attachments.push({
      type: "file",
      mime: mimeMatch?.[1] || "image/png",
      url,
    })
  }
  return attachments.length > 0 ? attachments : undefined
}

function invoke(
  action: string,
  payload: Record<string, unknown>,
  title: string,
  format?: (data: Record<string, unknown>) => string,
) {
  return Effect.tryPromise({
    try: () => callComputerUseBridge(action, payload),
    catch: (error) => new Error(error instanceof Error ? error.message : String(error)),
  }).pipe(
    Effect.map((data) => {
      const attachments = extractImageAttachments(data)
      return {
        title,
        output: format ? format(data) : JSON.stringify(data, null, 2),
        metadata: {},
        ...(attachments ? { attachments } : {}),
      }
    }),
    Effect.orDie,
  )
}

export const ComputerSmartSnapshotTool = Tool.define(
  "computer_smart_snapshot",
  Effect.succeed({
    description:
      "Primary human-eye Smart Snapshot: captures a sharp annotated PNG of the desktop, active window, or zoomed region PLUS live mouse pointer (x, y), active window info, and numbered clickable @mN targets (fusing Windows UIA + WinRT OCR, with automatic 100px ruler-grid + live crosshair fallback). Always call this to see the screen before moving your mouse or typing.",
    parameters: Schema.Struct({
      mode: Schema.optional(Schema.Literals(["som", "grid", "clean"])),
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
    execute: (args) =>
      invoke(
        "smart_snapshot",
        args,
        `Smart snapshot ${args.window || (args.mode ? `[${args.mode}]` : "desktop")}`,
        formatComputerSmartSnapshotResult,
      ),
  }),
)

export const ComputerScreenInfoTool = Tool.define(
  "computer_screen_info",
  Effect.succeed({
    description:
      "Inspect all connected displays (resolution, bounds, working areas), current mouse cursor position, and the active foreground OS window.",
    parameters: Schema.Struct({}),
    execute: () => invoke("screen_info", {}, "Screen info"),
  }),
)

export const ComputerScreenshotTool = Tool.define(
  "computer_screenshot",
  Effect.succeed({
    description:
      "Capture and attach a high-resolution PNG screenshot (with 100px physical screen coordinate ruler grid and live red cursor crosshair by default) of the full desktop, a specific monitor, a named window, or a custom region so you can visually inspect and target exact coordinates.",
    parameters: Schema.Struct({
      window: Schema.optional(Schema.String),
      screenIndex: Schema.optional(Schema.Number),
      allScreens: Schema.optional(Schema.Boolean),
      x: Schema.optional(Schema.Number),
      y: Schema.optional(Schema.Number),
      width: Schema.optional(Schema.Number),
      height: Schema.optional(Schema.Number),
      maxWidth: Schema.optional(Schema.Number),
      showGrid: Schema.optional(Schema.Boolean),
      showCursor: Schema.optional(Schema.Boolean),
    }),
    execute: (args) => invoke("screenshot", args, `Screenshot ${args.window || "desktop"}`, formatComputerScreenshotResult),
  }),
)

export const ComputerWindowsTool = Tool.define(
  "computer_windows",
  Effect.succeed({
    description:
      "List all visible OS desktop windows with their window IDs, titles, process names, PIDs, screen bounds, and focused/minimized/maximized states.",
    parameters: Schema.Struct({
      filter: Schema.optional(Schema.String),
    }),
    execute: (args) => invoke("windows", args, "List desktop windows"),
  }),
)

export const ComputerWindowManageTool = Tool.define(
  "computer_window_manage",
  Effect.succeed({
    description:
      "Focus, minimize, maximize, restore, close, or move/resize any desktop window by window ID, title substring, or process name.",
    parameters: Schema.Struct({
      window: Schema.String,
      action: Schema.Literals(["focus", "minimize", "maximize", "restore", "close", "move_resize"]),
      x: Schema.optional(Schema.Number),
      y: Schema.optional(Schema.Number),
      width: Schema.optional(Schema.Number),
      height: Schema.optional(Schema.Number),
    }),
    execute: (args) =>
      invoke("window_manage", args, `Window ${args.action}: ${args.window}`, (d) =>
        formatComputerActionResult(`Window ${args.action}: ${args.window}`, d),
      ),
  }),
)

export const ComputerLaunchAppTool = Tool.define(
  "computer_launch_app",
  Effect.succeed({
    description:
      "Launch any native desktop application, Windows utility, file, folder, or URI (e.g. 'notepad', 'calc', 'explorer', 'code', 'ms-settings:', or a file path).",
    parameters: Schema.Struct({
      target: Schema.String,
      args: Schema.optional(Schema.String),
      workingDir: Schema.optional(Schema.String),
    }),
    execute: (args) => invoke("launch_app", args, `Launch ${args.target}`),
  }),
)

export const ComputerObserveTool = Tool.define(
  "computer_observe",
  Effect.succeed({
    description:
      "Deep-inspect the foreground or named OS window via DPI-aware Windows UIA (depth 18) + optional/auto WinRT OCR fusion, returning focused control, spatial zones, and clickable @uN/@oN refs.",
    parameters: Schema.Struct({
      window: Schema.optional(Schema.String),
      includeScreenshot: Schema.optional(Schema.Boolean),
      includeOcr: Schema.optional(Schema.Boolean),
      maxElements: Schema.optional(Schema.Number),
    }),
    execute: (args) =>
      invoke("observe", args, `Observe ${args.window || "foreground window"}`, (d) => formatComputerObservation(d)),
  }),
)

export const ComputerClickTool = Tool.define(
  "computer_click",
  Effect.succeed({
    description:
      "Self-healing desktop click: resolves @uN/@oN/@mN refs OR ranks live UIA + WinRT OCR phrases by name & optional role/index, forces target window to foreground, scrolls into view, clicks via SendInput/UIA pattern, and returns refreshed post-action controls.",
    parameters: Schema.Struct({
      ref: Schema.optional(Schema.String),
      name: Schema.optional(Schema.String),
      role: Schema.optional(Schema.String),
      window: Schema.optional(Schema.String),
      index: Schema.optional(Schema.Number),
      x: Schema.optional(Schema.Number),
      y: Schema.optional(Schema.Number),
      coordSpace: Schema.optional(Schema.Literals(["screen", "image", "normalized_1000"])),
      button: Schema.optional(Schema.Literals(["left", "right", "middle"])),
      clickCount: Schema.optional(Schema.Number),
      preferUiaInvoke: Schema.optional(Schema.Boolean),
      includeScreenshot: Schema.optional(Schema.Boolean),
    }),
    execute: (args) =>
      invoke("click", args, `Click ${args.ref || args.name || `${args.x},${args.y}`}`, (d) =>
        formatComputerActionResult(`Clicked ${args.ref || args.name || `${args.x},${args.y}`}`, d),
      ),
  }),
)

export const ComputerMoveTool = Tool.define(
  "computer_move",
  Effect.succeed({
    description:
      "Smoothly glide the native OS mouse cursor to a semantic @uN/@oN/@mN ref, UI element name, or absolute screen (x, y) coordinates.",
    parameters: Schema.Struct({
      ref: Schema.optional(Schema.String),
      name: Schema.optional(Schema.String),
      role: Schema.optional(Schema.String),
      window: Schema.optional(Schema.String),
      x: Schema.optional(Schema.Number),
      y: Schema.optional(Schema.Number),
    }),
    execute: (args) => invoke("move", args, `Move cursor`),
  }),
)

export const ComputerDragTool = Tool.define(
  "computer_drag",
  Effect.succeed({
    description:
      "Perform a straight, precision linear mouse drag (SendInput, zero wobble) from (fromX, fromY) to (toX, toY) or along a custom waypoint path. Supports screen, image, or normalized_1000 coordinate spaces.",
    parameters: Schema.Struct({
      fromX: Schema.optional(Schema.Number),
      fromY: Schema.optional(Schema.Number),
      toX: Schema.optional(Schema.Number),
      toY: Schema.optional(Schema.Number),
      path: Schema.optional(Schema.Array(Schema.Struct({ x: Schema.Number, y: Schema.Number }))),
      coordSpace: Schema.optional(Schema.Literals(["screen", "image", "normalized_1000"])),
      button: Schema.optional(Schema.Literals(["left", "right", "middle"])),
      stepPx: Schema.optional(Schema.Number),
      stepDelayMs: Schema.optional(Schema.Number),
      window: Schema.optional(Schema.String),
      includeScreenshot: Schema.optional(Schema.Boolean),
    }),
    execute: (args) => invoke("drag", args, "Drag on desktop"),
  }),
)

export const ComputerDrawTool = Tool.define(
  "computer_draw",
  Effect.succeed({
    description:
      "Precision multi-stroke & geometric vector drawing engine for MS Paint, canvas, Figma, Excalidraw, and drawing apps. Draws crisp continuous lines, rectangles, circles, ellipses, triangles, stars, arcs, bezier curves, polygons, or freehand stroke paths in a single atomic call via Win32 SendInput, then automatically attaches a verification screenshot with ruler grid.",
    parameters: Schema.Struct({
      window: Schema.optional(Schema.String),
      coordSpace: Schema.optional(Schema.Literals(["screen", "image", "normalized_1000"])),
      stepPx: Schema.optional(Schema.Number),
      stepDelayMs: Schema.optional(Schema.Number),
      includeScreenshot: Schema.optional(Schema.Boolean),
      shapes: Schema.optional(
        Schema.Array(
          Schema.Struct({
            type: Schema.Literals([
              "line",
              "rect",
              "rectangle",
              "square",
              "circle",
              "ellipse",
              "arc",
              "triangle",
              "star",
              "bezier",
              "polygon",
              "polyline",
              "path",
            ]),
            x: Schema.optional(Schema.Number),
            y: Schema.optional(Schema.Number),
            width: Schema.optional(Schema.Number),
            height: Schema.optional(Schema.Number),
            x1: Schema.optional(Schema.Number),
            y1: Schema.optional(Schema.Number),
            x2: Schema.optional(Schema.Number),
            y2: Schema.optional(Schema.Number),
            x3: Schema.optional(Schema.Number),
            y3: Schema.optional(Schema.Number),
            cx: Schema.optional(Schema.Number),
            cy: Schema.optional(Schema.Number),
            radius: Schema.optional(Schema.Number),
            r: Schema.optional(Schema.Number),
            rx: Schema.optional(Schema.Number),
            ry: Schema.optional(Schema.Number),
            outerRadius: Schema.optional(Schema.Number),
            innerRadius: Schema.optional(Schema.Number),
            spikes: Schema.optional(Schema.Number),
            startAngleDeg: Schema.optional(Schema.Number),
            endAngleDeg: Schema.optional(Schema.Number),
            segments: Schema.optional(Schema.Number),
            points: Schema.optional(Schema.Array(Schema.Struct({ x: Schema.Number, y: Schema.Number }))),
          }),
        ),
      ),
      strokes: Schema.optional(
        Schema.Array(
          Schema.Struct({
            points: Schema.Array(Schema.Struct({ x: Schema.Number, y: Schema.Number })),
            button: Schema.optional(Schema.Literals(["left", "right", "middle"])),
          }),
        ),
      ),
    }),
    execute: (args) =>
      invoke("draw", args, `Draw ${(args.shapes?.length ?? 0) + (args.strokes?.length ?? 0)} strokes`, (d) =>
        [
          `Precision Drawing Completed: ${d.strokeCount ?? 0} strokes (${d.totalPoints ?? 0} points).`,
          d.screenshotDataUrl
            ? `Verification PNG attached (${d.width ?? "?"}x${d.height ?? "?"} screen, ${d.imageWidth ?? "?"}x${d.imageHeight ?? "?"} image with 100px ruler grid).`
            : "Drawing finished.",
        ].join("\n"),
      ),
  }),
)

export const ComputerTypeTool = Tool.define(
  "computer_type",
  Effect.succeed({
    description:
      "Type Unicode text into the focused OS control or into a target @uN/@oN/@mN ref / input name / (x, y) point (auto-preferring Edit/ComboBox controls, verifying typed value via ValuePattern, and returning refreshed post-action controls). Blocks passwords/tokens.",
    parameters: Schema.Struct({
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
    execute: (args) =>
      invoke("type", args, `Type into ${args.ref || args.name || "desktop"}`, (d) =>
        formatComputerActionResult(`Typed ${args.text.length} chars into ${args.ref || args.name || "focused control"}`, d),
      ),
  }),
)

export const ComputerPressKeyTool = Tool.define(
  "computer_press_key",
  Effect.succeed({
    description:
      "Press any keyboard key or global OS shortcut combo (e.g. 'Enter', 'Tab', 'Escape', 'Ctrl+C', 'Ctrl+V', 'Ctrl+S', 'Alt+Tab', 'Win+R', 'F5', 'PrintScreen') and return refreshed post-action controls.",
    parameters: Schema.Struct({
      key: Schema.String,
      modifiers: Schema.optional(Schema.Array(Schema.String)),
    }),
    execute: (args) =>
      invoke("press_key", args, `Press ${args.key}`, (d) => formatComputerActionResult(`Pressed ${args.key}`, d)),
  }),
)

export const ComputerScrollTool = Tool.define(
  "computer_scroll",
  Effect.succeed({
    description:
      "Scroll up, down, left, or right using native OS mouse wheel events at the current cursor position, a target @uN ref/name, or (x, y) coordinates, returning refreshed post-action controls.",
    parameters: Schema.Struct({
      direction: Schema.Literals(["up", "down", "left", "right"]),
      amount: Schema.optional(Schema.Number),
      ref: Schema.optional(Schema.String),
      name: Schema.optional(Schema.String),
      x: Schema.optional(Schema.Number),
      y: Schema.optional(Schema.Number),
    }),
    execute: (args) =>
      invoke("scroll", args, `Scroll ${args.direction}`, (d) => formatComputerActionResult(`Scrolled ${args.direction}`, d)),
  }),
)

export const ComputerClipboardTool = Tool.define(
  "computer_clipboard",
  Effect.succeed({
    description: "Read, write, or clear the system OS clipboard text cleanly.",
    parameters: Schema.Struct({
      action: Schema.Literals(["read", "write", "clear"]),
      text: Schema.optional(Schema.String),
    }),
    execute: (args) => invoke("clipboard", args, `Clipboard ${args.action}`),
  }),
)

export const ComputerWaitTool = Tool.define(
  "computer_wait",
  Effect.succeed({
    description:
      "Wait for a duration in milliseconds OR poll until an OS window matching windowTitle/process name appears.",
    parameters: Schema.Struct({
      ms: Schema.optional(Schema.Number),
      windowTitle: Schema.optional(Schema.String),
      timeoutMs: Schema.optional(Schema.Number),
    }),
    execute: (args) => invoke("wait", args, args.windowTitle ? `Wait for ${args.windowTitle}` : "Wait"),
  }),
)

export const ComputerWorkspaceArrangeTool = Tool.define(
  "computer_workspace_arrange",
  Effect.succeed({
    description:
      "Snap and arrange 2 to 4 OS windows simultaneously with DWM border accuracy (side_by_side, left_right_60_40, left_right_40_60, top_bottom, triple_columns, quad_grid) so multiple apps run visibly together.",
    parameters: Schema.Struct({
      windows: Schema.Array(Schema.String),
      layout: Schema.optional(
        Schema.Literals(["side_by_side", "left_right_60_40", "left_right_40_60", "top_bottom", "triple_columns", "quad_grid"]),
      ),
      screenIndex: Schema.optional(Schema.Number),
    }),
    execute: (args) => invoke("workspace_arrange", args, `Arrange ${args.windows.join(" + ")}`),
  }),
)

export const ComputerDualObserveTool = Tool.define(
  "computer_dual_observe",
  Effect.succeed({
    description:
      "Observe TWO OS windows simultaneously in one atomic call (auto-snapping side-by-side when arrange=true), returning @aN controls for Window A, @bN controls for Window B, and an optional stitched side-by-side composite screenshot.",
    parameters: Schema.Struct({
      windowA: Schema.String,
      windowB: Schema.String,
      arrange: Schema.optional(Schema.Boolean),
      layout: Schema.optional(Schema.Literals(["side_by_side", "left_right_60_40", "left_right_40_60", "top_bottom"])),
      screenIndex: Schema.optional(Schema.Number),
      includeScreenshot: Schema.optional(Schema.Boolean),
    }),
    execute: (args) => invoke("dual_observe", args, `Dual observe ${args.windowA} + ${args.windowB}`, formatDualObservation),
  }),
)

export const ComputerTransferTool = Tool.define(
  "computer_transfer",
  Effect.succeed({
    description:
      "Atomic cross-window copy & paste: capture content from sourceWindow (via selection Ctrl+C, all Ctrl+A+C, direct UIA element extraction, or WinRT OCR), optionally save into a named clipboard slot, focus targetWindow, and paste cleanly while preserving the user's original clipboard.",
    parameters: Schema.Struct({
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
    execute: (args) => invoke("transfer", args, `Transfer ${args.sourceWindow} -> ${args.targetWindow}`),
  }),
)

export const ComputerClipboardSlotsTool = Tool.define(
  "computer_clipboard_slots",
  Effect.succeed({
    description:
      "Multi-slot named clipboard vault & history ring (save, load, read, list, history, clear). Store multiple extracted values under named slots for multi-field cross-window transfers.",
    parameters: Schema.Struct({
      action: Schema.Literals(["save", "load", "read", "list", "history", "clear"]),
      slot: Schema.optional(Schema.String),
      text: Schema.optional(Schema.String),
      sourceWindow: Schema.optional(Schema.String),
    }),
    execute: (args) => invoke("clipboard_slots", args, `Clipboard slot ${args.action}${args.slot ? `:${args.slot}` : ""}`),
  }),
)

export const ComputerOcrTool = Tool.define(
  "computer_ocr",
  Effect.succeed({
    description:
      "Run fast offline native Windows WinRT OCR on any window, monitor, or custom screen region, returning extracted text lines and clickable @oN coordinates.",
    parameters: Schema.Struct({
      window: Schema.optional(Schema.String),
      screenIndex: Schema.optional(Schema.Number),
      allScreens: Schema.optional(Schema.Boolean),
      x: Schema.optional(Schema.Number),
      y: Schema.optional(Schema.Number),
      width: Schema.optional(Schema.Number),
      height: Schema.optional(Schema.Number),
    }),
    execute: (args) => invoke("ocr", args, `OCR ${args.window || "screen"}`, formatComputerOcrResult),
  }),
)

export const ComputerSomScreenshotTool = Tool.define(
  "computer_som_screenshot",
  Effect.succeed({
    description:
      "Capture a Set-of-Mark (SoM) visually annotated PNG fusing Windows UIA interactive controls + WinRT OCR text anchors, returning a clean compact table of clickable @mN refs.",
    parameters: Schema.Struct({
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
    execute: (args) => invoke("som_screenshot", args, `Set-of-Mark ${args.window || "screen"}`, formatComputerSomResult),
  }),
)

export const ComputerFindTextTool = Tool.define(
  "computer_find_text",
  Effect.succeed({
    description:
      "Locate any visible text or button on screen or inside a named window using scored Windows UIA + phrase-level WinRT OCR search, returning ranked clickable @uN/@oN refs and exact (x, y) coordinates.",
    parameters: Schema.Struct({
      text: Schema.String,
      role: Schema.optional(Schema.String),
      window: Schema.optional(Schema.String),
      screenIndex: Schema.optional(Schema.Number),
      includeOcr: Schema.optional(Schema.Boolean),
    }),
    execute: (args) => invoke("find_text", args, `Find text "${args.text}"`, formatComputerFindTextResult),
  }),
)

export const ComputerPlanTool = Tool.define(
  "computer_plan",
  Effect.succeed({
    description:
      "Multi-step forward-thinking cognitive planner for flawless human-like Computer Use. Declare a 2–12 step lookahead horizon BEFORE acting (with intent, expectedOutcome, fallback, and risk per step), advance steps, replan dynamically on unexpected dialogs/states, or mark complete.",
    parameters: Schema.Struct({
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
    execute: (args) => invoke("plan", args, `Plan: ${args.goal || args.action || "horizon"}`),
  }),
)

export const ComputerSmartActionTool = Tool.define(
  "computer_smart_action",
  Effect.succeed({
    description:
      "Fast single-round-trip human Computer Use action: optional window pre-focus + self-healing target grounding (@ref -> live Windows UIA name -> WinRT OCR fallback) + Fitts's-law minimum-jerk Bezier cursor motion + action (click, double_click, right_click, click_and_type, type, press_key, scroll, focus) + adaptive UI frame-settle + postcondition check + live @uN delta observation + automatic forward-plan advancement.",
    parameters: Schema.Struct({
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
    execute: (args) =>
      invoke(
        "smart_action",
        args,
        args.intent || `Smart ${args.action}: ${args.name || args.ref || args.window || "desktop"}`,
        formatSmartActionResult,
      ),
  }),
)

export const ComputerBatchTool = Tool.define(
  "computer_batch",
  Effect.succeed({
    description:
      "Speculatively execute a guarded forward-thinking chain of 1-15 desktop actions in a single low-latency round-trip with per-step postcondition guards (expectWindow, expectText, abortIfText), kill-switch checks, and live post-batch UIA observation.",
    parameters: Schema.Struct({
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
    execute: (args) => invoke("batch", args, `Run ${args.steps.length}-step lookahead macro`),
  }),
)

export const ComputerVerifyTool = Tool.define(
  "computer_verify",
  Effect.succeed({
    description:
      "Verify post-action desktop conditions (textPresent via UIA+OCR, windowExists, windowFocused, clipboardContains, or screenChanged pixel hash diff).",
    parameters: Schema.Struct({
      window: Schema.optional(Schema.String),
      textPresent: Schema.optional(Schema.String),
      windowExists: Schema.optional(Schema.String),
      windowFocused: Schema.optional(Schema.String),
      clipboardContains: Schema.optional(Schema.String),
      screenChanged: Schema.optional(Schema.Boolean),
    }),
    execute: (args) => invoke("verify", args, "Verify desktop state"),
  }),
)

export const ComputerHandoffTool = Tool.define(
  "computer_handoff",
  Effect.succeed({
    description:
      "Pause Computer Use for safe human takeover (logins, 2FA/OTP, payments, CAPTCHAs, destructive actions) or resume after the user finishes.",
    parameters: Schema.Struct({
      action: Schema.optional(Schema.Literals(["pause", "resume"])),
      reason: Schema.optional(Schema.String),
    }),
    execute: (args) => invoke("handoff", args, `Handoff: ${args.action || "pause"}`),
  }),
)

export const COMPUTER_USE_TOOLS = [
  ComputerSmartSnapshotTool,
  ComputerPlanTool,
  ComputerSmartActionTool,
  ComputerScreenInfoTool,
  ComputerScreenshotTool,
  ComputerWindowsTool,
  ComputerWindowManageTool,
  ComputerLaunchAppTool,
  ComputerObserveTool,
  ComputerClickTool,
  ComputerMoveTool,
  ComputerDragTool,
  ComputerDrawTool,
  ComputerTypeTool,
  ComputerPressKeyTool,
  ComputerScrollTool,
  ComputerClipboardTool,
  ComputerWaitTool,
  ComputerWorkspaceArrangeTool,
  ComputerDualObserveTool,
  ComputerTransferTool,
  ComputerClipboardSlotsTool,
  ComputerOcrTool,
  ComputerSomScreenshotTool,
  ComputerFindTextTool,
  ComputerBatchTool,
  ComputerVerifyTool,
  ComputerHandoffTool,
] as const
