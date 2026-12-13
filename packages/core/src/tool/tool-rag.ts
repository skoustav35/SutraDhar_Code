export * as ToolRagTool from "./tool-rag"

import { Effect, Layer, Schema } from "effect"
import { makeLocationNode } from "../effect/app-node"
import { ToolRegistry } from "./registry"
import { Tool } from "./tool"
import { Tools } from "./tools"

export interface ToolRagEntry {
  readonly name: string
  readonly plugin: string
  readonly category: "browser" | "computer" | "memory" | "plugin" | "coding" | "web" | "workflow"
  readonly summary: string
  readonly params: string
  readonly tags: readonly string[]
}

export const TOOL_RAG_CATALOG: readonly ToolRagEntry[] = [
  // Sutradhar Integrated Right-Pane Inbuilt Browser (DEFAULT for all web, localhost & browser-use tasks)
  {
    name: "browser_open",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Open a URL in Sutradhar's integrated right-pane inbuilt browser (preferred default over external Chrome/browser-use MCP) and return interactive @eN refs.",
    params: "{ url: string, newTab?: boolean }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "browser-use", "open", "navigate", "url", "localhost", "web"],
  },
  {
    name: "browser_snapshot",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Capture a fresh semantic @eN DOM snapshot, visible text, URL, and focused state from Sutradhar's integrated right-pane browser.",
    params: "{ compact?: boolean }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "browser-use", "snapshot", "dom", "refs", "inspect"],
  },
  {
    name: "browser_screenshot",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Capture a live PNG screenshot of Sutradhar's integrated right-pane inbuilt browser for visual inspection.",
    params: "{ fullPage?: boolean }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "browser-use", "screenshot", "visual", "image", "png", "verify"],
  },
  {
    name: "browser_click",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Click an interactive element by @eN ref, visible text, selector, or (x, y) in Sutradhar's integrated right-pane browser.",
    params: "{ ref?: string, text?: string, selector?: string, x?: number, y?: number }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "browser-use", "click", "button", "link"],
  },
  {
    name: "browser_type",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Focus and type text into an input or textarea in Sutradhar's integrated right-pane browser.",
    params: "{ text: string, ref?: string, selector?: string, targetText?: string, clear?: boolean, submit?: boolean }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "browser-use", "type", "fill", "input", "form"],
  },
  {
    name: "browser_press_key",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Press a keyboard key or shortcut in Sutradhar's integrated right-pane browser.",
    params: "{ key: string, modifiers?: string[] }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "key", "shortcut", "enter"],
  },
  {
    name: "browser_select",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Select an option in a native select or ARIA dropdown inside Sutradhar's integrated right-pane browser.",
    params: "{ option: string, ref?: string, selector?: string, targetText?: string }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "select", "dropdown", "combobox"],
  },
  {
    name: "browser_hover",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Hover over an element in Sutradhar's integrated right-pane browser to reveal menus or tooltips.",
    params: "{ ref?: string, selector?: string, text?: string }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "hover", "tooltip", "menu"],
  },
  {
    name: "browser_scroll",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Scroll the active page or an inner container inside Sutradhar's integrated right-pane browser.",
    params: "{ direction: 'up'|'down'|'left'|'right'|'top'|'bottom', amount?: number, ref?: string }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "scroll"],
  },
  {
    name: "browser_batch",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Run multi-step click/type/select/scroll actions cleanly in one call inside Sutradhar's integrated right-pane browser.",
    params: "{ steps: Array<{ action: string, params?: object }> }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "browser-use", "batch", "workflow", "form"],
  },
  {
    name: "browser_wait",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Wait for a selector, visible text, or duration inside Sutradhar's integrated right-pane browser.",
    params: "{ selector?: string, text?: string, ms?: number, timeoutMs?: number }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "wait"],
  },
  {
    name: "browser_tabs",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Manage tabs and history navigation (list, new, switch, close, back, forward, reload) in Sutradhar's integrated right-pane browser.",
    params: "{ action: 'list'|'new'|'switch'|'close'|'back'|'forward'|'reload'|'hard_reload', tabId?: string, url?: string }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "tabs", "reload", "back"],
  },
  {
    name: "browser_inspect",
    plugin: "sutradhar-browser",
    category: "browser",
    summary: "Inspect console logs/errors, evaluate JS, inspect cookies, or toggle DevTools in Sutradhar's integrated right-pane browser.",
    params: "{ mode: 'console'|'eval'|'cookies'|'devtools', expression?: string, level?: string }",
    tags: ["browser", "inbuilt", "sutradhar-browser", "browser-use", "inspect", "console", "eval", "devtools", "cookies"],
  },
  // External Chrome / Browser Use Cloud Fallback (use sutradhar-browser browser_* tools above first)
  {
    name: "browser-use_browser_exec",
    plugin: "browser-use",
    category: "browser",
    summary: "External Chrome/Chromium MCP fallback (prefer Sutradhar integrated browser_open/browser_snapshot/browser_click first unless external browser is explicitly requested).",
    params: "{ code: string }",
    tags: ["browser-use-mcp", "external-chrome", "cloud", "fallback"],
  },
  {
    name: "browser-use_browser_screenshot",
    plugin: "browser-use",
    category: "browser",
    summary: "Capture screenshot from external Chrome browser-use MCP session (prefer browser_screenshot for Sutradhar's integrated browser).",
    params: "{}",
    tags: ["browser-use-mcp", "external-chrome", "cloud", "screenshot", "fallback"],
  },
  {
    name: "browser-use_browser_login",
    plugin: "browser-use",
    category: "browser",
    summary: "Sign in to Browser Use Cloud for remote cloud browsers.",
    params: "{}",
    tags: ["browser-use-mcp", "login", "cloud", "auth"],
  },
  {
    name: "browser-use_browser_feedback",
    plugin: "browser-use",
    category: "browser",
    summary: "Submit integration feedback or status logs for Browser Use MCP.",
    params: "{ message: string }",
    tags: ["browser-use-mcp", "feedback"],
  },
  // Preinstalled Plugins & Skills Tools
  {
    name: "rae_inspect",
    plugin: "rae",
    category: "plugin",
    summary: "RAE (Reverse Engineer Anything) plugin tool. Inspect binaries (ELF/PE/Mach-O), APKs, Electron ASARs, JS bundles, or directories for magic bytes, SHA-256, embedded URLs, API routes, and printable strings.",
    params: "{ path: string, extractStrings?: boolean, maxStrings?: number }",
    tags: ["rae", "rea", "reverse", "engineer", "binary", "apk", "asar", "electron", "decompile", "strings", "endpoints"],
  },
  {
    name: "graphify_map",
    plugin: "graphify",
    category: "plugin",
    summary: "Graphify plugin tool. Build a compressed AST/import codebase knowledge graph, surface top fan-in hubs & coupled modules, and write graphify-out/graph.json + GRAPH_REPORT.md.",
    params: "{ directory?: string, writeOutput?: boolean, maxFiles?: number }",
    tags: ["graphify", "graph", "architecture", "dependencies", "imports", "map", "codebase", "blast-radius"],
  },
  {
    name: "ponytail_audit",
    plugin: "ponytail",
    category: "plugin",
    summary: "Ponytail plugin tool. Run a ruthless YAGNI & anti-bloat audit on git diff or directory: detects tiny single-use wrappers, oversized files (>=450 LOC), and TODO/FIXME debt hotspots.",
    params: "{ path?: string }",
    tags: ["ponytail", "yagni", "audit", "bloat", "refactor", "minimal", "review", "cleanup", "dead-code"],
  },
  {
    name: "vercel_deploy_check",
    plugin: "deploy-to-vercel",
    category: "plugin",
    summary: "Deploy-to-Vercel skill tool. Preflight check on package.json scripts, framework, .vercel/project.json linkage, vercel.json, and Vercel CLI availability before deploying.",
    params: "{ directory?: string }",
    tags: ["vercel", "deploy", "deploy-to-vercel", "preview", "production", "hosting", "preflight"],
  },
  // Native Human-Pointer, Keyboard & Smart Snapshot Computer Use Tools (paired with open-computer-use MCP)
  {
    name: "computer_smart_snapshot",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Primary Smart Snapshot: captures a sharp Set-of-Mark (@mN) annotated PNG (or 100px ruler-grid + live red cursor crosshair), live mouse pointer (x, y), active window info, and grounded clickable targets in one call.",
    params: "{ mode?: 'som'|'grid'|'clean', window?: string, x?: number, y?: number, width?: number, height?: number, includeOcr?: boolean }",
    tags: ["computer", "open-computer-use", "snapshot", "smart", "screenshot", "som", "vision", "see", "screen", "cursor", "computer-use"],
  },
  {
    name: "computer_screenshot",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Capture a raw or grid-overlay full-desktop or window PNG screenshot with live mouse pointer crosshair for visual observation.",
    params: "{ window?: string, x?: number, y?: number, width?: number, height?: number }",
    tags: ["computer", "open-computer-use", "sutradhar-computer-use", "screenshot", "desktop", "screen", "window", "app", "computer-use"],
  },
  {
    name: "computer_plan",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Multi-step forward-thinking lookahead cognitive planner for flawless human-like Computer Use (declare 2-12 steps with intent, expectedOutcome, fallback, and risk).",
    params: "{ action?: 'set'|'advance'|'replan'|'complete'|'clear'|'get', goal?: string, steps?: Array<object> }",
    tags: ["computer", "open-computer-use", "sutradhar-computer-use", "plan", "lookahead", "forward-thinking", "multi-step", "computer-use"],
  },
  {
    name: "computer_smart_action",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Single-round-trip self-healing human-like live pointer & keyboard action: glides the real OS mouse cursor smoothly via Bezier motion to @mN/@uN/@oN/name/(x,y) and performs click, double_click, right_click, click_and_type, type, press_key, scroll, or focus with visual verification.",
    params: "{ action: 'click'|'double_click'|'right_click'|'click_and_type'|'type'|'press_key'|'scroll'|'focus', ref?: string, name?: string, x?: number, y?: number, text?: string, key?: string, window?: string, speed?: 'fast'|'human'|'precise' }",
    tags: ["computer", "open-computer-use", "sutradhar-computer-use", "mouse", "pointer", "cursor", "click", "type", "keyboard", "human", "smart", "self-healing", "single-round-trip", "computer-use"],
  },
  {
    name: "computer_move",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Smoothly glide the real OS mouse pointer directly to a @mN/@uN/@oN target, control name, or physical screen (x, y) coordinate like a human.",
    params: "{ ref?: string, name?: string, x?: number, y?: number, window?: string }",
    tags: ["computer", "open-computer-use", "move", "hover", "mouse", "pointer", "cursor", "computer-use"],
  },
  {
    name: "computer_click",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Move the real OS mouse pointer to a @mN/@uN/@oN target, name, or (x, y) coordinate and perform a live Win32 SendInput mouse click.",
    params: "{ ref?: string, name?: string, x?: number, y?: number, button?: 'left'|'right'|'middle', clickCount?: number, window?: string }",
    tags: ["computer", "open-computer-use", "click", "mouse", "pointer", "cursor", "computer-use"],
  },
  {
    name: "computer_type",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Click/focus a target input and type Unicode text directly through live OS keyboard input just like a human.",
    params: "{ text: string, ref?: string, name?: string, x?: number, y?: number, clear?: boolean, submit?: boolean }",
    tags: ["computer", "open-computer-use", "type", "keyboard", "input", "text", "computer-use"],
  },
  {
    name: "computer_press_key",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Press any real OS keyboard key or shortcut combo (Enter, Tab, Escape, Ctrl+C, Ctrl+V, Ctrl+S, Alt+Tab, Win+R).",
    params: "{ key: string, modifiers?: string[] }",
    tags: ["computer", "open-computer-use", "key", "keyboard", "shortcut", "hotkey", "computer-use"],
  },
  {
    name: "computer_drag",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Drag directly with the real OS mouse pointer from (fromX, fromY) to (toX, toY) or along waypoints.",
    params: "{ fromX?: number, fromY?: number, toX?: number, toY?: number, path?: Array<{x:number,y:number}> }",
    tags: ["computer", "open-computer-use", "drag", "mouse", "pointer", "computer-use"],
  },
  {
    name: "computer_draw",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Draw crisp multi-stroke lines, shapes, and freehand paths directly with the real mouse pointer in Paint, Figma, or canvas apps.",
    params: "{ shapes?: Array<object>, strokes?: Array<object>, window?: string }",
    tags: ["computer", "open-computer-use", "draw", "paint", "canvas", "mouse", "pointer", "computer-use"],
  },
  {
    name: "computer_scroll",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Scroll up, down, left, or right using native OS mouse wheel events at the pointer or target.",
    params: "{ direction: 'up'|'down'|'left'|'right', amount?: number, ref?: string, x?: number, y?: number }",
    tags: ["computer", "open-computer-use", "scroll", "wheel", "mouse", "computer-use"],
  },
  {
    name: "computer_som_screenshot",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Capture a Set-of-Mark (@mN) annotated screenshot with bounding boxes for visual grounding.",
    params: "{ window?: string }",
    tags: ["computer", "open-computer-use", "sutradhar-computer-use", "som", "set-of-mark", "screenshot", "computer-use"],
  },
  {
    name: "computer_ocr",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Extract visible on-screen text and bounding boxes using native Windows OCR.",
    params: "{ window?: string, query?: string }",
    tags: ["computer", "open-computer-use", "sutradhar-computer-use", "ocr", "find", "text", "screen", "computer-use"],
  },
  {
    name: "computer_dual_observe",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Observe two windows simultaneously for cross-window transfer and comparison workflows.",
    params: "{ sourceWindow: string, targetWindow: string }",
    tags: ["computer", "open-computer-use", "sutradhar-computer-use", "dual", "observe", "two", "windows", "transfer", "computer-use"],
  },
  {
    name: "computer_transfer",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Copy and transfer structured content cleanly between two desktop windows or apps.",
    params: "{ sourceWindow: string, targetWindow: string, text?: string }",
    tags: ["computer", "open-computer-use", "sutradhar-computer-use", "transfer", "copy", "paste", "two", "windows", "computer-use"],
  },
  // Preconfigured Open Computer Use MCP Plugin (https://github.com/iFurySt/open-computer-use.git)
  {
    name: "open-computer-use_list_apps",
    plugin: "open-computer-use",
    category: "computer",
    summary: "List running and installed desktop applications on this computer via open-computer-use MCP.",
    params: "{}",
    tags: ["computer", "open-computer-use", "mcp", "apps", "list", "desktop", "computer-use"],
  },
  {
    name: "open-computer-use_list_windows",
    plugin: "open-computer-use",
    category: "computer",
    summary: "List an app's visible windows with window_id, kind, title, and bounds.",
    params: "{ app: string }",
    tags: ["computer", "open-computer-use", "mcp", "windows", "list", "bounds", "computer-use"],
  },
  {
    name: "open-computer-use_get_app_state",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Capture the current state of an app's window: returns screenshot plus indexed accessibility tree.",
    params: "{ app: string, window_id?: string }",
    tags: ["computer", "open-computer-use", "mcp", "state", "screenshot", "accessibility", "observe", "computer-use"],
  },
  {
    name: "open-computer-use_click",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Click an accessibility element by index or exact screenshot pixel coordinates.",
    params: "{ element_index?: number, x?: number, y?: number, button?: string, click_count?: number }",
    tags: ["computer", "open-computer-use", "mcp", "click", "mouse", "button", "computer-use"],
  },
  {
    name: "open-computer-use_drag",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Drag from one pixel point to another across a desktop window.",
    params: "{ from_x: number, from_y: number, to_x: number, to_y: number }",
    tags: ["computer", "open-computer-use", "mcp", "drag", "draw", "mouse", "computer-use"],
  },
  {
    name: "open-computer-use_type_text",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Type literal text into the focused desktop control via native keyboard input.",
    params: "{ text: string }",
    tags: ["computer", "open-computer-use", "mcp", "type", "text", "keyboard", "computer-use"],
  },
  {
    name: "open-computer-use_press_key",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Press a keyboard key or modifier shortcut combination (e.g. Enter, Tab, Ctrl+S).",
    params: "{ key: string }",
    tags: ["computer", "open-computer-use", "mcp", "key", "shortcut", "hotkey", "computer-use"],
  },
  {
    name: "open-computer-use_scroll",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Scroll a target accessibility element or view in a direction.",
    params: "{ direction: string, pages?: number }",
    tags: ["computer", "open-computer-use", "mcp", "scroll", "wheel", "computer-use"],
  },
  {
    name: "open-computer-use_set_value",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Directly set and verify the value of a settable accessibility input element.",
    params: "{ element_index: number, value: string }",
    tags: ["computer", "open-computer-use", "mcp", "set", "value", "input", "form", "computer-use"],
  },
  {
    name: "open-computer-use_perform_secondary_action",
    plugin: "open-computer-use",
    category: "computer",
    summary: "Invoke a secondary accessibility action exposed by an OS UI element.",
    params: "{ element_index: number, action: string }",
    tags: ["computer", "open-computer-use", "mcp", "action", "accessibility", "computer-use"],
  },
  // Sutradhar Cross-Chat RAG & Self-Improving Memory Plugin (6 tools)
  {
    name: "chat_rag_search",
    plugin: "sutradhar-memory",
    category: "memory",
    summary: "RAG search across ALL of the user's previous Sutradhar chats (Agent, IDE, and Chat sessions) to recall prior decisions, preferences, project context, or earlier solutions.",
    params: "{ query: string, directory?: string, excludeSessionId?: string, limit?: number }",
    tags: ["rag", "chat", "history", "search", "previous", "past", "recall", "user", "memory", "sutradhar-memory"],
  },
  {
    name: "chat_rag_read",
    plugin: "sutradhar-memory",
    category: "memory",
    summary: "Read the clean chronological transcript of a specific past chat session found via chat_rag_search.",
    params: "{ sessionId: string, maxMessages?: number }",
    tags: ["rag", "chat", "transcript", "read", "session", "history", "memory", "sutradhar-memory"],
  },
  {
    name: "memory_observe_user",
    plugin: "sutradhar-memory",
    category: "memory",
    summary: "Record or update a durable local observation about the user (preferences, tech stack, design taste, workflow, recurring projects) for long-term personalization.",
    params: "{ fact: string, category?: 'preference'|'workflow'|'tech_stack'|'design_taste'|'project'|'communication'|'general', confidence?: 'low'|'medium'|'high', tags?: string[] }",
    tags: ["memory", "observe", "user", "profile", "preference", "learn", "local", "sutradhar-memory"],
  },
  {
    name: "memory_record_mistake",
    plugin: "sutradhar-memory",
    category: "memory",
    summary: "Log an agent mistake with root cause, correction, and a permanent rule to follow so the agent never repeats it and continuously improves itself.",
    params: "{ mistake: string, rootCause: string, correction: string, ruleToFollow: string, severity?: 'low'|'medium'|'high'|'critical', tags?: string[] }",
    tags: ["memory", "mistake", "error", "correction", "rule", "self-improve", "lesson", "sutradhar-memory"],
  },
  {
    name: "memory_record_upgrade",
    plugin: "sutradhar-memory",
    category: "memory",
    summary: "Log a self-upgrade, refined workflow, or newly discovered optimization so the agent applies it automatically in future chats.",
    params: "{ title: string, lesson: string, whenToApply: string, tags?: string[] }",
    tags: ["memory", "upgrade", "self-improve", "playbook", "workflow", "lesson", "sutradhar-memory"],
  },
  {
    name: "memory_recall",
    plugin: "sutradhar-memory",
    category: "memory",
    summary: "Search, list, summarize, or delete entries in local agent memory (user observations, mistake-prevention rules, and self-upgrades).",
    params: "{ action?: 'search'|'list'|'delete'|'summary', query?: string, kind?: 'all'|'observation'|'mistake'|'upgrade', id?: string, limit?: number }",
    tags: ["memory", "recall", "search", "observations", "mistakes", "upgrades", "sutradhar-memory"],
  },
  // Core Coding & Workflow Tools
  {
    name: "read",
    plugin: "core",
    category: "coding",
    summary: "Read any file or directory (accepts absolute or workspace-relative filePath). Supports offset + limit, inclusive endLine windows, tail (last N lines), directories, images, and PDFs.",
    params: "{ filePath: string, offset?: number, limit?: number, endLine?: number, tail?: number }",
    tags: ["read", "file", "view", "inspect", "tail", "range", "directory", "image", "pdf", "code"],
  },
  {
    name: "write",
    plugin: "core",
    category: "coding",
    summary: "Create a new file (auto-creating parent directories) or intentionally replace an existing file with unified diff telemetry, BOM preservation, and LSP diagnostics.",
    params: "{ filePath: string, content: string }",
    tags: ["write", "create", "file", "overwrite", "save", "code"],
  },
  {
    name: "edit",
    plugin: "core",
    category: "coding",
    summary: "Apply exact single replacements (oldString/newString, optional replaceAll), atomic multi-hunk batch edits (edits array), or create new files (oldString: ''), preserving line endings/BOM and returning LSP diagnostics + failure hints.",
    params: "{ filePath: string, oldString?: string, newString?: string, replaceAll?: boolean, edits?: Array<{ oldString, newString, replaceAll? }> }",
    tags: ["edit", "modify", "patch", "replace", "multi-edit", "refactor", "file", "code"],
  },
  {
    name: "todowrite",
    plugin: "core",
    category: "workflow",
    summary: "Create and maintain the structured task todo list strictly throughout execution.",
    params: "{ todos: Array<{ id, content, status, priority }> }",
    tags: ["todo", "checklist", "plan", "progress", "workflow"],
  },
  {
    name: "skill",
    plugin: "core",
    category: "workflow",
    summary: "Load an embedded or workspace SKILL.md workflow by name (e.g. sutradhar-browser, rae, graphify, ponytail, deploy-to-vercel).",
    params: "{ name: string }",
    tags: ["skill", "plugin", "workflow", "instructions"],
  },
  {
    name: "webfetch",
    plugin: "core",
    category: "web",
    summary: "Fetch static HTTP/HTTPS page text/markdown without opening the visual browser.",
    params: "{ url: string, format?: 'markdown'|'text'|'html' }",
    tags: ["web", "fetch", "http", "markdown", "static"],
  },
  {
    name: "websearch",
    plugin: "core",
    category: "web",
    summary: "Search the web for documentation, references, and up-to-date answers.",
    params: "{ query: string }",
    tags: ["search", "web", "google", "docs"],
  },
]

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 2)
}

export function searchToolRag(query: string, plugin?: string, topK = 8): ToolRagEntry[] {
  const tokens = tokenize(query)
  const pluginFilter = plugin?.trim().toLowerCase()

  const scored = TOOL_RAG_CATALOG.filter((entry) => {
    if (!pluginFilter) return true
    const normalizedFilter =
      pluginFilter === "sutradhar-computer-use" ? "open-computer-use" : pluginFilter
    return (
      entry.plugin.toLowerCase().includes(normalizedFilter) ||
      entry.category.toLowerCase().includes(normalizedFilter) ||
      entry.tags.some((t) => t.toLowerCase() === pluginFilter)
    )
  }).map((entry) => {
    if (tokens.length === 0) return { entry, score: 1 }
    const nameLower = entry.name.toLowerCase()
    const pluginLower = entry.plugin.toLowerCase()
    const summaryLower = entry.summary.toLowerCase()
    let score = 0
    for (const token of tokens) {
      if (nameLower === token || pluginLower === token) score += 10
      else if (nameLower.includes(token) || pluginLower.includes(token)) score += 6
      if (entry.tags.some((tag) => tag === token)) score += 5
      else if (entry.tags.some((tag) => tag.includes(token))) score += 3
      if (summaryLower.includes(token)) score += 2
    }
    return { entry, score }
  })

  const matched = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score)
  const limit = Math.max(1, Math.min(20, topK))
  return (matched.length > 0 ? matched : scored).slice(0, limit).map((s) => s.entry)
}

export function formatToolRagResults(query: string, results: readonly ToolRagEntry[]): string {
  if (results.length === 0) return `No matching tools found for "${query}".`
  return [
    `Tool RAG Results for "${query}" (${results.length} active tools — all enabled by default):`,
    "",
    ...results.map(
      (item) => `- **${item.name}** [plugin: \`${item.plugin}\`] — ${item.summary}\n  Args: \`${item.params}\``,
    ),
  ].join("\n")
}

export function formatToolRagIndex(): string {
  return [
    "<available_plugin_tools_rag>",
    "ALL built-in and preinstalled plugin tools below are ENABLED BY DEFAULT in this session. Never claim file, browser, or plugin tools are disabled or unavailable.",
    "When a user message mentions a plugin or capability (even casually in plain chat, e.g. 'use the inbuilt browser', 'run graphify', 'audit with ponytail', 'reverse engineer with rae', 'deploy to vercel'), immediately call the matching tool(s) directly or call `tool_search` to retrieve exact schemas:",
    "- Core Filesystem Tools (`core`): `read` ({ `filePath`, optional `offset`/`limit`/`endLine`/`tail`, directory/image/PDF support), `write` ({ `filePath`, `content` } — creates parent dirs or replaces full file), `edit` ({ `filePath`, `oldString`/`newString`/`replaceAll` } OR atomic multi-hunk `edits` array, plus `oldString: ''` new-file creation). Always prefer these tools directly with absolute or workspace-relative paths over shell file commands.",
    "- Plugin `sutradhar-browser` (Integrated Right-Pane Inbuilt Browser w/ synced cookies & Google accounts — ALWAYS DEFAULT for web, localhost & `browser-use` tasks): `browser_open`, `browser_snapshot`, `browser_screenshot`, `browser_click`, `browser_type`, `browser_press_key`, `browser_select`, `browser_hover`, `browser_scroll`, `browser_batch`, `browser_wait`, `browser_tabs`, `browser_inspect`.",
    "- Plugin `open-computer-use` (Full Human-Like Desktop Computer Use — Smart Visual Snapshots + Live OS Mouse Pointer & Keyboard + Set-of-Mark + WinRT OCR + Forward-Thinking Planner + open-computer-use MCP): `computer_smart_snapshot`, `computer_smart_action`, `computer_move`, `computer_click`, `computer_drag`, `computer_draw`, `computer_type`, `computer_press_key`, `computer_scroll`, `computer_screenshot`, `computer_som_screenshot`, `computer_observe`, `computer_ocr`, `computer_find_text`, `computer_screen_info`, `computer_windows`, `computer_window_manage`, `computer_workspace_arrange`, `computer_dual_observe`, `computer_transfer`, `computer_clipboard`, `computer_clipboard_slots`, `computer_launch_app`, `computer_plan`, `computer_batch`, `computer_verify`, `computer_wait`, `computer_handoff`.",
    "  * HUMAN-LIKE COMPUTER USE RULE: When asked to operate apps or use the computer, ALWAYS see the screen via `computer_smart_snapshot` (Set-of-Mark `@mN` targets + live cursor X/Y + PNG) and drive apps directly with the visible mouse pointer & keyboard (`computer_smart_action`, `computer_move`, `computer_click`, `computer_type`, `computer_press_key`, `computer_drag`, `computer_scroll`) just like a human — instead of trying to bypass GUI actions with background scripts. Call `computer_handoff(action='pause')` before passwords, 2FA, or payments.",
    "- Plugin `sutradhar-memory` (Cross-Chat User Data RAG + Local Self-Improving Agent Memory, User Observations, Mistake Rules & Upgrades): `chat_rag_search`, `chat_rag_read`, `memory_observe_user`, `memory_record_mistake`, `memory_record_upgrade`, `memory_recall`.",
    "- Plugin `rae` (Reverse Engineer Anything): `rae_inspect`.",
    "- Plugin `graphify` (Codebase Knowledge Graph): `graphify_map`.",
    "- Plugin `ponytail` (Ruthless YAGNI & Bloat Audit): `ponytail_audit`.",
    "- Skill `deploy-to-vercel` (Vercel Deployment Preflight): `vercel_deploy_check`.",
    "- RAG Retriever: `tool_search` (search all available tools/plugins by keyword or plugin name to retrieve exact parameter schemas).",
    "</available_plugin_tools_rag>",
  ].join("\n")
}

const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* Tools.Service

    yield* tools
      .register({
        tool_search: Tool.withPermission(
          Tool.make({
            description:
              "RAG tool retriever across all enabled built-in and plugin tools (sutradhar-browser, rae, graphify, ponytail, deploy-to-vercel, core). Use to look up exact tool names, descriptions, and argument schemas by natural-language query or plugin name.",
            input: Schema.Struct({
              query: Schema.String.annotate({ description: "Natural language query or capability keywords (e.g. 'click in inbuilt browser', 'graphify codebase', 'reverse engineer apk')" }),
              plugin: Schema.optional(Schema.String).annotate({ description: "Optional plugin filter (sutradhar-browser, rae, graphify, ponytail, deploy-to-vercel)" }),
              topK: Schema.optional(Schema.Number).annotate({ description: "Max matching tools to return (default 8)" }),
            }),
            output: Schema.String,
            execute: (input) =>
              Effect.sync(() => formatToolRagResults(input.query, searchToolRag(input.query, input.plugin, input.topK ?? 8))),
          }),
          "read",
        ),
      })
      .pipe(Effect.orDie)
  }),
)

export const node = makeLocationNode({
  name: "tool/tool-rag",
  layer,
  deps: [ToolRegistry.node],
})
