import { Effect, Schema } from "effect"
import {
  callInbuiltBrowserBridge,
  formatBrowserActionResult,
  formatBrowserScreenshotResult,
  formatBrowserSnapshot,
} from "@sutradhar/core/tool/browser"
import * as Tool from "./tool"

function extractBrowserAttachments(data: Record<string, unknown>) {
  const url = typeof data.dataUrl === "string" ? data.dataUrl : undefined
  if (!url || !url.startsWith("data:image/")) return undefined
  const mimeMatch = url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/)
  return [{ type: "file" as const, mime: mimeMatch?.[1] || "image/png", url }]
}

function invoke(action: string, payload: Record<string, unknown>, title: string, format?: (data: Record<string, unknown>) => string) {
  return Effect.tryPromise({
    try: () => callInbuiltBrowserBridge(action, payload),
    catch: (error) => new Error(error instanceof Error ? error.message : String(error)),
  }).pipe(
    Effect.map((data) => {
      const attachments = extractBrowserAttachments(data)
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

export const BrowserOpenTool = Tool.define(
  "browser_open",
  Effect.succeed({
    description:
      "Open a URL (localhost dev server or web page) in Sutradhar's right-pane persistent inbuilt browser with synced cookies/accounts, and return an interactive @eN snapshot.",
    parameters: Schema.Struct({
      url: Schema.String,
      newTab: Schema.optional(Schema.Boolean),
    }),
    execute: (args) =>
      invoke("open", { url: args.url, newTab: args.newTab }, `Open ${args.url}`, (data) =>
        formatBrowserSnapshot(data.snapshot as any),
      ),
  }),
)

export const BrowserSnapshotTool = Tool.define(
  "browser_snapshot",
  Effect.succeed({
    description:
      "Inspect the active right-pane inbuilt browser tab, returning URL, title, viewport state, interactive @eN element refs, and visible page text.",
    parameters: Schema.Struct({}),
    execute: () =>
      invoke("snapshot", {}, "Browser snapshot", (data) => formatBrowserSnapshot(data.snapshot as any)),
  }),
)

export const BrowserScreenshotTool = Tool.define(
  "browser_screenshot",
  Effect.succeed({
    description:
      "Capture and attach a 1:1 CSS-viewport PNG screenshot of the active right-pane inbuilt browser tab (optional annotate=true overlays crisp @eN numbered bounding boxes on all visible interactive controls).",
    parameters: Schema.Struct({
      annotate: Schema.optional(Schema.Boolean),
    }),
    execute: (args) => invoke("screenshot", { annotate: args.annotate }, "Browser screenshot", formatBrowserScreenshotResult),
  }),
)

export const BrowserSomScreenshotTool = Tool.define(
  "browser_som_screenshot",
  Effect.succeed({
    description:
      "Capture and attach a visually annotated Set-of-Mark PNG screenshot of the active browser page with numbered @eN boxes overlaid on every clickable control, plus the matching interactive @eN element table.",
    parameters: Schema.Struct({}),
    execute: () => invoke("som_screenshot", {}, "Browser Set-of-Mark screenshot", formatBrowserScreenshotResult),
  }),
)

export const BrowserDragTool = Tool.define(
  "browser_drag",
  Effect.succeed({
    description:
      "Perform a smooth mouse drag in the active right-pane browser tab (for sliders, drag-and-drop lists, or HTML5 canvas drawing) using 1:1 CSS viewport coordinates.",
    parameters: Schema.Struct({
      fromX: Schema.optional(Schema.Number),
      fromY: Schema.optional(Schema.Number),
      toX: Schema.optional(Schema.Number),
      toY: Schema.optional(Schema.Number),
      path: Schema.optional(Schema.Array(Schema.Struct({ x: Schema.Number, y: Schema.Number }))),
      button: Schema.optional(Schema.Literals(["left", "right", "middle"])),
    }),
    execute: (args) =>
      invoke("drag", { ...args }, "Browser drag", (data) => formatBrowserActionResult("Dragged in browser", data)),
  }),
)

export const BrowserClickTool = Tool.define(
  "browser_click",
  Effect.succeed({
    description:
      "Click an element in the right-pane browser (supports Shadow DOM, same-origin iframes, hit-test verification, synthetic DOM fallback, and returns a fresh @eN snapshot). Target by @eN ref, visible text (+ optional role/index), CSS selector, or coordinates.",
    parameters: Schema.Struct({
      ref: Schema.optional(Schema.String),
      selector: Schema.optional(Schema.String),
      text: Schema.optional(Schema.String),
      role: Schema.optional(Schema.String),
      index: Schema.optional(Schema.Number),
      x: Schema.optional(Schema.Number),
      y: Schema.optional(Schema.Number),
      coordSpace: Schema.optional(Schema.Literals(["viewport", "normalized_1000"])),
      button: Schema.optional(Schema.Literals(["left", "right", "middle"])),
      clickCount: Schema.optional(Schema.Number),
    }),
    execute: (args) =>
      invoke("click", { ...args }, `Click ${args.ref || args.text || args.selector || "target"}`, (data) =>
        formatBrowserActionResult(`Clicked ${args.ref || args.text || args.selector || `${args.x},${args.y}`}`, data),
      ),
  }),
)

export const BrowserTypeTool = Tool.define(
  "browser_type",
  Effect.succeed({
    description:
      "Focus, safely clear, and type/fill text into an input/textarea/contenteditable field in the right-pane browser (with React value verification fallback and fresh post-action @eN snapshot).",
    parameters: Schema.Struct({
      text: Schema.String,
      ref: Schema.optional(Schema.String),
      selector: Schema.optional(Schema.String),
      targetText: Schema.optional(Schema.String),
      role: Schema.optional(Schema.String),
      index: Schema.optional(Schema.Number),
      clear: Schema.optional(Schema.Boolean),
      submit: Schema.optional(Schema.Boolean),
    }),
    execute: (args) =>
      invoke("type", { ...args }, `Type into ${args.ref || args.targetText || args.selector || "focused field"}`, (data) =>
        formatBrowserActionResult(
          `Typed ${args.text.length} chars into ${args.ref || args.targetText || args.selector || "focused field"}`,
          data,
        ),
      ),
  }),
)

export const BrowserPressKeyTool = Tool.define(
  "browser_press_key",
  Effect.succeed({
    description: "Send a keyboard key or shortcut (e.g. Enter, Escape, Tab, Ctrl+A) to the active right-pane browser tab and return a fresh @eN snapshot.",
    parameters: Schema.Struct({
      key: Schema.String,
      modifiers: Schema.optional(Schema.Array(Schema.Literals(["control", "shift", "alt", "meta"]))),
    }),
    execute: (args) =>
      invoke("press_key", { ...args }, `Press ${args.key}`, (data) =>
        formatBrowserActionResult(`Pressed ${args.key}`, data),
      ),
  }),
)

export const BrowserSelectTool = Tool.define(
  "browser_select",
  Effect.succeed({
    description:
      "Select an option in a native <select> OR custom ARIA combobox/listbox dropdown in the right-pane browser, returning a fresh @eN snapshot.",
    parameters: Schema.Struct({
      option: Schema.String,
      ref: Schema.optional(Schema.String),
      selector: Schema.optional(Schema.String),
      targetText: Schema.optional(Schema.String),
    }),
    execute: (args) =>
      invoke("select", { ...args }, `Select ${args.option}`, (data) =>
        formatBrowserActionResult(`Selected "${args.option}"`, data),
      ),
  }),
)

export const BrowserHoverTool = Tool.define(
  "browser_hover",
  Effect.succeed({
    description: "Hover over an element in the right-pane browser and return a fresh @eN snapshot.",
    parameters: Schema.Struct({
      ref: Schema.optional(Schema.String),
      selector: Schema.optional(Schema.String),
      text: Schema.optional(Schema.String),
      role: Schema.optional(Schema.String),
      index: Schema.optional(Schema.Number),
    }),
    execute: (args) =>
      invoke("hover", { ...args }, `Hover ${args.ref || args.text || args.selector || "target"}`, (data) =>
        formatBrowserActionResult(`Hovered ${args.ref || args.text || args.selector || "target"}`, data),
      ),
  }),
)

export const BrowserScrollTool = Tool.define(
  "browser_scroll",
  Effect.succeed({
    description:
      "Scroll the active right-pane browser page or inner scrollable container (auto-detected if window doesn't scroll) and return a fresh @eN snapshot.",
    parameters: Schema.Struct({
      direction: Schema.Literals(["up", "down", "left", "right", "top", "bottom"]),
      amount: Schema.optional(Schema.Number),
      ref: Schema.optional(Schema.String),
      selector: Schema.optional(Schema.String),
    }),
    execute: (args) =>
      invoke("scroll", { ...args }, `Scroll ${args.direction}`, (data) =>
        formatBrowserActionResult(`Scrolled ${args.direction}`, data),
      ),
  }),
)

export const BrowserBatchTool = Tool.define(
  "browser_batch",
  Effect.succeed({
    description:
      "Execute 1–12 browser steps (click, type, press_key, select, scroll, hover, wait) smoothly in a single turn and return one fresh post-batch @eN snapshot.",
    parameters: Schema.Struct({
      steps: Schema.Array(
        Schema.Struct({
          action: Schema.Literals(["click", "type", "press_key", "select", "scroll", "hover", "wait"]),
          params: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
          delayAfterMs: Schema.optional(Schema.Number),
        }),
      ),
    }),
    execute: (args) =>
      invoke("batch", { ...args }, `Run ${args.steps.length}-step browser batch`, (data) =>
        formatBrowserActionResult(`Executed ${args.steps.length}-step browser batch`, data),
      ),
  }),
)

export const BrowserWaitTool = Tool.define(
  "browser_wait",
  Effect.succeed({
    description: "Wait for a selector, visible text, or duration in the active right-pane browser tab.",
    parameters: Schema.Struct({
      selector: Schema.optional(Schema.String),
      text: Schema.optional(Schema.String),
      ms: Schema.optional(Schema.Number),
      timeoutMs: Schema.optional(Schema.Number),
    }),
    execute: (args) => invoke("wait", { ...args }, `Wait ${args.selector || args.text || `${args.ms ?? 800}ms`}`),
  }),
)

export const BrowserTabsTool = Tool.define(
  "browser_tabs",
  Effect.succeed({
    description: "Manage right-pane browser tabs (list/new/switch/close) or navigate history (back/forward/reload/hard_reload).",
    parameters: Schema.Struct({
      action: Schema.Literals(["list", "new", "switch", "close", "back", "forward", "reload", "hard_reload"]),
      tabId: Schema.optional(Schema.String),
      url: Schema.optional(Schema.String),
    }),
    execute: (args) => {
      if (["back", "forward", "reload", "hard_reload"].includes(args.action)) {
        return invoke("history_nav", { action: args.action }, `Browser ${args.action}`, (data) =>
          formatBrowserActionResult(`Browser ${args.action}`, data),
        )
      }
      return invoke("tabs", { ...args }, `Browser tabs: ${args.action}`)
    },
  }),
)

export const BrowserInspectTool = Tool.define(
  "browser_inspect",
  Effect.succeed({
    description:
      "Inspect a website thoroughly: 'audit' (full automated QA check of console errors, failed HTTP requests, broken images, overflow, unlabeled buttons, headings), 'network' (4xx/5xx & failed requests), 'console' (live console logs), 'eval' (run JS), 'cookies', or 'devtools'.",
    parameters: Schema.Struct({
      mode: Schema.Literals(["audit", "network", "console", "eval", "cookies", "devtools"]),
      expression: Schema.optional(Schema.String),
      level: Schema.optional(Schema.Literals(["log", "info", "warn", "error"])),
      limit: Schema.optional(Schema.Number),
      clear: Schema.optional(Schema.Boolean),
      cookieAction: Schema.optional(Schema.Literals(["list", "set", "delete"])),
      url: Schema.optional(Schema.String),
      domain: Schema.optional(Schema.String),
      name: Schema.optional(Schema.String),
      value: Schema.optional(Schema.String),
    }),
    execute: (args) => {
      if (args.mode === "audit") return invoke("audit", {}, "Browser website QA audit")
      if (args.mode === "network") return invoke("network", { limit: args.limit, clear: args.clear }, "Browser network errors")
      if (args.mode === "eval") return invoke("eval", { expression: args.expression }, "Browser eval")
      if (args.mode === "console") {
        return invoke("console", { level: args.level, limit: args.limit, clear: args.clear }, "Browser console")
      }
      if (args.mode === "cookies") {
        return invoke(
          "cookies",
          { action: args.cookieAction ?? "list", url: args.url, domain: args.domain, name: args.name, value: args.value },
          "Browser cookies",
        )
      }
      return invoke("devtools", {}, "Toggle browser DevTools")
    },
  }),
)

export const BROWSER_TOOLS = [
  BrowserOpenTool,
  BrowserSnapshotTool,
  BrowserScreenshotTool,
  BrowserSomScreenshotTool,
  BrowserDragTool,
  BrowserClickTool,
  BrowserTypeTool,
  BrowserPressKeyTool,
  BrowserSelectTool,
  BrowserHoverTool,
  BrowserScrollTool,
  BrowserBatchTool,
  BrowserWaitTool,
  BrowserTabsTool,
  BrowserInspectTool,
] as const
