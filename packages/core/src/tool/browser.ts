export * as BrowserControlTools from "./browser"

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
    // Fallback to process.env
  }
  const baseUrl = process.env.SUTRADHAR_COMPUTER_USE_URL?.trim()
  const token = process.env.SUTRADHAR_COMPUTER_USE_TOKEN?.trim()
  if (baseUrl && token) return { baseUrl, token }
  return null
}

type SnapshotElement = {
  ref: string
  tag: string
  role: string
  text?: string
  landmark?: string
  inModal?: boolean
  inShadow?: boolean
  inFrame?: boolean
  name?: string
  placeholder?: string
  href?: string
  value?: string
  checked?: boolean
  expanded?: boolean
  selected?: boolean
  focused?: boolean
  disabled?: boolean
  inViewport?: boolean
}

type BrowserSnapshotData = {
  url?: string
  title?: string
  readyState?: string
  hasOpenDialog?: boolean
  activeElement?: { ref?: string; tag?: string; role?: string; text?: string }
  viewport?: { width: number; height: number; scrollX: number; scrollY: number; scrollHeight: number }
  totalInteractive?: number
  elements?: SnapshotElement[]
  text?: string
}

export async function callInbuiltBrowserBridge(
  action: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const cfg = resolveBridgeConfig()
  if (!cfg) {
    throw new Error(
      "Sutradhar Inbuilt Browser runtime is not connected. Start or restart Sutradhar Desktop so the live browser bridge registers its endpoint.",
    )
  }
  const { baseUrl, token } = cfg
  const res = await fetch(`${baseUrl}/v1/inbuilt-browser/${action}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      "x-sutradhar-computer-use-version": "1",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  })
  const parsed = (await res.json().catch(() => ({}))) as {
    ok?: boolean
    error?: string
    data?: Record<string, unknown>
  }
  if (!res.ok || parsed.ok === false) {
    throw new Error(parsed.error || `Inbuilt browser action "${action}" failed with HTTP ${res.status}`)
  }
  return parsed.data ?? {}
}

export function formatBrowserSnapshot(
  snapshot: BrowserSnapshotData | undefined,
  options?: { compact?: boolean },
): string {
  if (!snapshot) return "No snapshot data available."
  const compact = Boolean(options?.compact)
  const lines: string[] = []
  if (snapshot.title || snapshot.url) {
    lines.push(`Page: ${snapshot.title || "(untitled)"} — ${snapshot.url || ""}`)
  }
  if (snapshot.hasOpenDialog) {
    lines.push("Modal/Dialog: OPEN DIALOG ACTIVE (dialog controls are listed first below)")
  }
  if (snapshot.activeElement && (snapshot.activeElement.role || snapshot.activeElement.text)) {
    const ae = snapshot.activeElement
    lines.push(
      `Focused: ${ae.ref ? `${ae.ref} ` : ""}[${ae.role || ae.tag || "el"}]${ae.text ? ` "${ae.text}"` : ""}`,
    )
  }
  if (snapshot.viewport) {
    const vp = snapshot.viewport
    lines.push(`Viewport: ${vp.width}x${vp.height} | Scroll: (${vp.scrollX}, ${vp.scrollY} / ${vp.scrollHeight})`)
  }
  const elements = Array.isArray(snapshot.elements) ? snapshot.elements : []
  const maxElements = compact ? 60 : 160
  if (elements.length > 0) {
    lines.push(
      "",
      `Interactive elements (${Math.min(elements.length, maxElements)} of ${snapshot.totalInteractive ?? elements.length}):`,
    )
    for (const el of elements.slice(0, maxElements)) {
      const parts = [`${el.ref}`, `[${el.role || el.tag}]`]
      if (el.inModal) parts.push("{modal}")
      else if (el.landmark) parts.push(`{${el.landmark}}`)
      if (el.inShadow) parts.push("{shadow}")
      if (el.inFrame) parts.push("{iframe}")
      if (el.text) parts.push(`"${el.text}"`)
      if (el.placeholder && el.placeholder !== el.text) parts.push(`placeholder="${el.placeholder}"`)
      if (el.value) parts.push(`value="${el.value}"`)
      if (el.href) parts.push(`href=${el.href.slice(0, 90)}`)
      if (el.focused) parts.push("(focused)")
      if (el.selected) parts.push("(selected)")
      if (el.expanded !== undefined) parts.push(`(expanded=${el.expanded})`)
      if (el.checked !== undefined) parts.push(`(checked=${el.checked})`)
      if (el.disabled) parts.push("(disabled)")
      if (el.inViewport === false) parts.push("(offscreen)")
      lines.push(`  ${parts.join(" ")}`)
    }
  }
  if (snapshot.text) {
    const textLimit = compact ? 1400 : 5500
    lines.push("", "Visible page text:", snapshot.text.slice(0, textLimit))
  }
  return lines.join("\n")
}

export function formatBrowserActionResult(summary: string, data: Record<string, unknown>): string {
  const lines: string[] = [summary]
  const details: string[] = []
  if (data.clicked && typeof data.clicked === "object") {
    const c = data.clicked as { target?: string; via?: string; groundedVia?: string; role?: string; x?: number; y?: number }
    if (c.target) details.push(`target="${String(c.target).slice(0, 60)}"`)
    if (c.role) details.push(`role=${c.role}`)
    if (c.via) details.push(`via=${c.via}`)
    if (c.groundedVia) details.push(`grounded=${c.groundedVia}`)
    if (typeof c.x === "number" && typeof c.y === "number") details.push(`@(${c.x},${c.y})`)
  }
  if (typeof data.target === "string") details.push(`target="${data.target.slice(0, 60)}"`)
  if (typeof data.groundedVia === "string") details.push(`grounded=${data.groundedVia}`)
  if (typeof data.verifiedValue === "string") details.push(`verifiedValue="${data.verifiedValue.slice(0, 60)}"`)
  if (typeof data.selected === "string") details.push(`selected="${data.selected}"`)
  if (typeof data.via === "string") details.push(`via=${data.via}`)
  if (typeof data.scrolledContainer === "string") {
    details.push(`container=${data.scrolledContainer} scroll=(${data.scrollX ?? 0},${data.scrollY ?? 0}/${data.scrollHeight ?? "?"})`)
  }
  if (data.submitted === true) details.push("submitted=true")
  if (typeof data.completedSteps === "number") details.push(`completedSteps=${data.completedSteps}`)
  if (details.length > 0) lines.push(`Details: ${details.join(" | ")}`)

  if (data.snapshot && typeof data.snapshot === "object") {
    lines.push("", "Updated Page Snapshot:", formatBrowserSnapshot(data.snapshot as BrowserSnapshotData, { compact: true }))
  } else if (typeof data.url === "string") {
    lines.push(`Page: ${String(data.title ?? "")} — ${data.url}`)
  }
  return lines.join("\n")
}

export function formatBrowserScreenshotResult(data: Record<string, unknown>): string {
  const dataUrl = typeof data.dataUrl === "string" ? data.dataUrl : ""
  const lines = [
    `Browser Screenshot Captured (PNG attached directly for vision inspection): ${data.title || "(untitled)"} — ${data.url || ""}`,
    `1:1 CSS Viewport: ${data.width ?? "?"}x${data.height ?? "?"} (DPR ${data.devicePixelRatio ?? 1}) | PNG: ${dataUrl ? `${Math.round(dataUrl.length / 1024)}KB` : "none"}`,
    `Note: Screenshot pixels map 1:1 to browser_click(x, y) and browser_drag coordinates. Prefer @eN refs when visible.`,
  ]
  if (data.snapshot && typeof data.snapshot === "object") {
    lines.push("", "Annotated @eN Element Index:", formatBrowserSnapshot(data.snapshot as BrowserSnapshotData, { compact: true }))
  }
  return lines.join("\n")
}

function runBridge(action: string, payload: Record<string, unknown>) {
  return Effect.tryPromise({
    try: () => callInbuiltBrowserBridge(action, payload),
    catch: (error) => new ToolFailure({ message: error instanceof Error ? error.message : String(error) }),
  })
}

const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* Tools.Service

    yield* tools
      .register({
        browser_open: Tool.withPermission(
          Tool.make({
            description:
              "Open any URL (localhost dev server or live web page) inside Sutradhar's right-pane persistent inbuilt browser, using synced cookies & Google accounts. Returns an interactive @eN snapshot ready for browser_click/browser_type.",
            input: Schema.Struct({
              url: Schema.String.annotate({ description: "URL to open (e.g. http://localhost:3000 or https://example.com)" }),
              newTab: Schema.optional(Schema.Boolean).annotate({ description: "Open in a new tab instead of reusing active tab" }),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("open", { url: input.url, newTab: input.newTab }).pipe(
                Effect.map((data) => formatBrowserSnapshot(data.snapshot as BrowserSnapshotData | undefined)),
              ),
          }),
          "browser",
        ),

        browser_snapshot: Tool.withPermission(
          Tool.make({
            description:
              "Inspect the currently active right-pane inbuilt browser tab. Returns URL, title, viewport scroll state, readable text, and interactive DOM elements tagged with @e1, @e2, ... refs for precise human-like interaction.",
            input: Schema.Struct({}),
            output: Schema.String,
            execute: () =>
              runBridge("snapshot", {}).pipe(
                Effect.map((data) => formatBrowserSnapshot(data.snapshot as BrowserSnapshotData | undefined)),
              ),
          }),
          "browser",
        ),

        browser_screenshot: Tool.withPermission(
          Tool.make({
            description:
              "Capture a live visual PNG screenshot of the currently active right-pane inbuilt browser tab so you can visually verify layout, styles, rendering, or errors.",
            input: Schema.Struct({}),
            output: Schema.String,
            execute: () => runBridge("screenshot", {}).pipe(Effect.map(formatBrowserScreenshotResult)),
          }),
          "browser",
        ),

        browser_click: Tool.withPermission(
          Tool.make({
            description:
              "Click an element in the right-pane inbuilt browser (supports Shadow DOM, same-origin iframes, instant scroll, hit-test verification, synthetic DOM fallback, and returns a fresh @eN snapshot). Target by @eN ref, visible text (+ optional role/index), CSS selector, or x/y coordinates.",
            input: Schema.Struct({
              ref: Schema.optional(Schema.String).annotate({ description: "Element ref from browser_snapshot, e.g. '@e4'" }),
              selector: Schema.optional(Schema.String).annotate({ description: "CSS selector if ref is not provided" }),
              text: Schema.optional(Schema.String).annotate({ description: "Visible button/link text or aria-label to match" }),
              role: Schema.optional(Schema.String).annotate({ description: "Optional ARIA role hint (button, link, tab, menuitem, checkbox)" }),
              index: Schema.optional(Schema.Number).annotate({ description: "1-based index when multiple elements share the same text" }),
              x: Schema.optional(Schema.Number).annotate({ description: "Viewport X coordinate" }),
              y: Schema.optional(Schema.Number).annotate({ description: "Viewport Y coordinate" }),
              button: Schema.optional(Schema.Literals(["left", "right", "middle"])),
              clickCount: Schema.optional(Schema.Number).annotate({ description: "1 for single click, 2 for double click" }),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("click", { ...input }).pipe(
                Effect.map((data) =>
                  formatBrowserActionResult(`Clicked ${input.ref || input.text || input.selector || `${input.x},${input.y}`}`, data),
                ),
              ),
          }),
          "browser",
        ),

        browser_type: Tool.withPermission(
          Tool.make({
            description:
              "Focus, safely clear, and type/fill text into an input, textarea, search box, or contenteditable editor (with React/controlled-input verification fallback and fresh post-action @eN snapshot). Optionally press Enter to submit.",
            input: Schema.Struct({
              text: Schema.String.annotate({ description: "Text to type into the field" }),
              ref: Schema.optional(Schema.String).annotate({ description: "Element ref from browser_snapshot, e.g. '@e2'" }),
              selector: Schema.optional(Schema.String).annotate({ description: "CSS selector of the input" }),
              targetText: Schema.optional(Schema.String).annotate({ description: "Placeholder, label, aria-label, or name text to locate input" }),
              role: Schema.optional(Schema.String).annotate({ description: "Optional ARIA role hint (textbox, searchbox, combobox)" }),
              index: Schema.optional(Schema.Number).annotate({ description: "1-based index when multiple inputs share the same label" }),
              clear: Schema.optional(Schema.Boolean).annotate({ description: "Clear existing field value first (default true)" }),
              submit: Schema.optional(Schema.Boolean).annotate({ description: "Press Enter after typing (default false)" }),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("type", { ...input }).pipe(
                Effect.map((data) =>
                  formatBrowserActionResult(
                    `Typed ${input.text.length} chars into ${input.ref || input.targetText || input.selector || "focused field"}`,
                    data,
                  ),
                ),
              ),
          }),
          "browser",
        ),

        browser_press_key: Tool.withPermission(
          Tool.make({
            description:
              "Send a keyboard key or shortcut (e.g. Enter, Escape, Tab, ArrowDown, Backspace, 'Ctrl+A', or 'a' with modifiers: ['control']) to the active right-pane browser tab and return a fresh @eN snapshot.",
            input: Schema.Struct({
              key: Schema.String.annotate({ description: "Key name or shortcut (Enter, Escape, Tab, ArrowDown, Ctrl+A, etc.)" }),
              modifiers: Schema.optional(Schema.Array(Schema.Literals(["control", "shift", "alt", "meta"]))),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("press_key", { ...input }).pipe(
                Effect.map((data) => formatBrowserActionResult(`Pressed ${input.key}`, data)),
              ),
          }),
          "browser",
        ),

        browser_select: Tool.withPermission(
          Tool.make({
            description:
              "Select an option inside a native <select> OR modern custom ARIA combobox/listbox dropdown (Radix, Shadcn, MUI, etc.) by value or visible label, returning a fresh @eN snapshot.",
            input: Schema.Struct({
              option: Schema.String.annotate({ description: "Option value or visible label" }),
              ref: Schema.optional(Schema.String).annotate({ description: "Element ref e.g. '@e5'" }),
              selector: Schema.optional(Schema.String).annotate({ description: "CSS selector for the dropdown" }),
              targetText: Schema.optional(Schema.String).annotate({ description: "Visible label of the dropdown" }),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("select", { ...input }).pipe(
                Effect.map((data) => formatBrowserActionResult(`Selected "${input.option}"`, data)),
              ),
          }),
          "browser",
        ),

        browser_hover: Tool.withPermission(
          Tool.make({
            description: "Hover the mouse cursor over an element in the right-pane browser to reveal menus or tooltips, returning a fresh @eN snapshot.",
            input: Schema.Struct({
              ref: Schema.optional(Schema.String),
              selector: Schema.optional(Schema.String),
              text: Schema.optional(Schema.String),
              role: Schema.optional(Schema.String),
              index: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("hover", { ...input }).pipe(
                Effect.map((data) => formatBrowserActionResult(`Hovered ${input.ref || input.text || input.selector || "element"}`, data)),
              ),
          }),
          "browser",
        ),

        browser_scroll: Tool.withPermission(
          Tool.make({
            description:
              "Scroll the active right-pane browser page or inner scrollable container (auto-detected if window doesn't scroll) in any direction and return a fresh @eN snapshot.",
            input: Schema.Struct({
              direction: Schema.Literals(["up", "down", "left", "right", "top", "bottom"]),
              amount: Schema.optional(Schema.Number).annotate({ description: "Scroll distance in pixels (default 560)" }),
              ref: Schema.optional(Schema.String).annotate({ description: "Optional @eN ref of an inner scrollable container" }),
              selector: Schema.optional(Schema.String).annotate({ description: "Optional CSS selector of an inner scrollable container" }),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("scroll", { ...input }).pipe(
                Effect.map((data) => formatBrowserActionResult(`Scrolled ${input.direction}`, data)),
              ),
          }),
          "browser",
        ),

        browser_batch: Tool.withPermission(
          Tool.make({
            description:
              "Execute 1–12 browser steps (click, type, press_key, select, scroll, hover, wait) smoothly in a single turn and return one fresh post-batch @eN snapshot.",
            input: Schema.Struct({
              steps: Schema.Array(
                Schema.Struct({
                  action: Schema.Literals(["click", "type", "press_key", "select", "scroll", "hover", "wait"]),
                  params: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
                  delayAfterMs: Schema.optional(Schema.Number),
                }),
              ),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("batch", { ...input }).pipe(
                Effect.map((data) => formatBrowserActionResult(`Executed ${input.steps.length}-step browser batch`, data)),
              ),
          }),
          "browser",
        ),

        browser_wait: Tool.withPermission(
          Tool.make({
            description: "Wait for a CSS selector, visible text string, or duration in milliseconds in the active browser tab.",
            input: Schema.Struct({
              selector: Schema.optional(Schema.String).annotate({ description: "CSS selector to wait for" }),
              text: Schema.optional(Schema.String).annotate({ description: "Visible text substring to wait for" }),
              ms: Schema.optional(Schema.Number).annotate({ description: "Duration in ms when selector/text not provided" }),
              timeoutMs: Schema.optional(Schema.Number).annotate({ description: "Max wait timeout in ms (default 8000)" }),
            }),
            output: Schema.String,
            execute: (input) =>
              runBridge("wait", { ...input }).pipe(Effect.map((data) => JSON.stringify(data, null, 2))),
          }),
          "browser",
        ),

        browser_tabs: Tool.withPermission(
          Tool.make({
            description:
              "Manage right-pane browser tabs and history navigation: list/new/switch/close tabs, or navigate back/forward/reload/hard_reload.",
            input: Schema.Struct({
              action: Schema.Literals(["list", "new", "switch", "close", "back", "forward", "reload", "hard_reload"]),
              tabId: Schema.optional(Schema.String),
              url: Schema.optional(Schema.String),
            }),
            output: Schema.String,
            execute: (input) => {
              if (["back", "forward", "reload", "hard_reload"].includes(input.action)) {
                return runBridge("history_nav", { action: input.action }).pipe(
                  Effect.map((data) => formatBrowserActionResult(`Browser ${input.action}`, data)),
                )
              }
              return runBridge("tabs", { ...input }).pipe(Effect.map((data) => JSON.stringify(data, null, 2)))
            },
          }),
          "browser",
        ),

        browser_inspect: Tool.withPermission(
          Tool.make({
            description:
              "Developer inspection tools for the right-pane inbuilt browser: read live console logs/errors ('console'), evaluate JS ('eval'), inspect/set/delete cookies ('cookies'), or toggle DevTools ('devtools').",
            input: Schema.Struct({
              mode: Schema.Literals(["console", "eval", "cookies", "devtools"]),
              expression: Schema.optional(Schema.String).annotate({ description: "JS expression for mode='eval'" }),
              level: Schema.optional(Schema.Literals(["log", "info", "warn", "error"])).annotate({
                description: "Filter console entries by level",
              }),
              limit: Schema.optional(Schema.Number),
              clear: Schema.optional(Schema.Boolean),
              cookieAction: Schema.optional(Schema.Literals(["list", "set", "delete"])),
              url: Schema.optional(Schema.String),
              domain: Schema.optional(Schema.String),
              name: Schema.optional(Schema.String),
              value: Schema.optional(Schema.String),
            }),
            output: Schema.String,
            execute: (input) => {
              if (input.mode === "eval") {
                return runBridge("eval", { expression: input.expression }).pipe(
                  Effect.map((data) => JSON.stringify(data, null, 2)),
                )
              }
              if (input.mode === "console") {
                return runBridge("console", {
                  level: input.level,
                  limit: input.limit,
                  clear: input.clear,
                }).pipe(Effect.map((data) => JSON.stringify(data, null, 2)))
              }
              if (input.mode === "cookies") {
                return runBridge("cookies", {
                  action: input.cookieAction ?? "list",
                  url: input.url,
                  domain: input.domain,
                  name: input.name,
                  value: input.value,
                }).pipe(Effect.map((data) => JSON.stringify(data, null, 2)))
              }
              return runBridge("devtools", {}).pipe(Effect.map((data) => JSON.stringify(data, null, 2)))
            },
          }),
          "browser",
        ),
      })
      .pipe(Effect.orDie)
  }),
)

export const node = makeLocationNode({
  name: "tool/browser-control",
  layer,
  deps: [ToolRegistry.node],
})
