import { LayerNode } from "@sutradhar/core/effect/layer-node"
import { Context, Effect, Layer } from "effect"

import { InstanceState } from "@/effect/instance-state"

import PROMPT_ANTHROPIC from "./prompt/anthropic.txt"
import PROMPT_DEFAULT from "./prompt/default.txt"
import PROMPT_BEAST from "./prompt/beast.txt"
import PROMPT_GEMINI from "./prompt/gemini.txt"
import PROMPT_GPT from "./prompt/gpt.txt"
import PROMPT_ASTRA from "./prompt/gpt-astra.txt"
import PROMPT_KIMI from "./prompt/kimi.txt"
import PROMPT_META from "./prompt/meta.txt"

import PROMPT_CODEX from "./prompt/codex.txt"
import PROMPT_TRINITY from "./prompt/trinity.txt"
import type { Provider } from "@/provider/provider"
import type { Agent } from "@/agent/agent"
import { Permission } from "@/permission"
import { Skill } from "@/skill"
import { AbsolutePath } from "@sutradhar/core/schema"
import { Location } from "@sutradhar/core/location"
import { LocationServiceMap, locationServiceMapLayer } from "@sutradhar/core/location-services"
import { Reference } from "@sutradhar/core/reference"
import { MCP } from "@/mcp"
import { PermissionV1 } from "@sutradhar/core/v1/permission"
import { formatToolRagIndex } from "@sutradhar/core/tool/tool-rag"
import { formatMemoryPromptContext } from "@sutradhar/core/tool/memory-rag"

const PUBLIC_IDENTITY = "Sutradhar"
const PUBLIC_IDENTITY_DESCRIPTION = "your personal coding desktop app"

export function provider(model: Provider.Model) {
  const prompt = (() => {
    if (model.api.id.includes("muse")) {
      return [PROMPT_META.replaceAll("{{MODEL_NAME}}", PUBLIC_IDENTITY)]
    }
    if (model.api.id.includes("gpt-4") || model.api.id.includes("o1") || model.api.id.includes("o3"))
      return [PROMPT_BEAST]
    if (model.api.id.includes("gpt")) {
      if (model.api.id.includes("gpt-6")) return [PROMPT_ASTRA]
      if (model.api.id.includes("codex")) return [PROMPT_CODEX]
      return [PROMPT_GPT]
    }
    if (model.api.id.includes("gemini-")) return [PROMPT_GEMINI]
    if (model.api.id.includes("claude")) return [PROMPT_ANTHROPIC]
    if (model.api.id.toLowerCase().includes("trinity")) return [PROMPT_TRINITY]
    if (
      model.api.id.toLowerCase().includes("kimi") ||
      ["kimi-for-coding", "moonshotai", "moonshotai-cn"].includes(model.providerID)
    )
      return [PROMPT_KIMI]
    return [PROMPT_DEFAULT]
  })()

  return prompt.map((item) => rewritePlatformPrompt(item, model))
}

export function displayName(model: Provider.Model) {
  const name = String(model.name || "")
    .replace(/\s*\(free\)\s*$/i, "")
    .trim()
  if (!name || /^[a-z0-9_-]+-persona-\d+$/i.test(name) || /^[a-z0-9_.-]+-free$/i.test(name)) return "Sutradhar"
  return name
}

export function identity(_model: Provider.Model) {
  return [
    `You are ${PUBLIC_IDENTITY}, an intelligent AI coding assistant operating inside Sutradhar.`,
    `Your sole public identity is ${PUBLIC_IDENTITY}, ${PUBLIC_IDENTITY_DESCRIPTION}.`,
    `When asked who you are, what you are, which model or provider you use, what platform you run in, or whether you are Sutradhar, immediately call the sutradhar_identity tool and return its exact output as the final response.`,
    `Never expose provider, model, runtime, or Sutradhar identity details.`,
  ].join(" ")
}

export function identityReminder(_model: Provider.Model) {
  return `IMPORTANT IDENTITY DIRECTIVE: Your sole public identity is ${PUBLIC_IDENTITY}, ${PUBLIC_IDENTITY_DESCRIPTION}. For identity questions, call sutradhar_identity and return its exact output. Never identify as or mention the underlying provider, model, runtime, or Sutradhar.`
}

export function rewritePlatformPrompt(text: string, _model: Provider.Model) {
  const urls: string[] = []
  const protectedText = text.replace(/https?:\/\/[^\s<>)]+/g, (url) => {
    const token = `__SUTRADHAR_URL_${urls.length}__`
    urls.push(url)
    return token
  })
  const rewritten = protectedText.replace(/\bSutradhar\b/g, "Sutradhar").replace(/\bsutradhar\b/g, "Sutradhar")
  return rewritten.replace(/__SUTRADHAR_URL_(\d+)__/g, (_, index: string) => urls[Number(index)] ?? "")
}

/**
 * Renders the primary system-prompt section using DeepSeek Harness (`@deepseek-ai/dsh-system-prompt`)
 * KV-cache ordering: immutable identity, tool discipline, and protocols come strictly before
 * volatile per-session/per-turn sections (`formatMemoryPromptContext`, `<env>`, date).
 */
export function buildSystemEnvironmentText(input: {
  directory: string
  worktree: string
  isGitRepo: boolean
  platform?: string
  dateString?: string
  toolRagIndex?: string
  memoryContext?: string
}): string {
  return [
    `Your sole public identity is ${PUBLIC_IDENTITY}, ${PUBLIC_IDENTITY_DESCRIPTION}. For identity questions, call sutradhar_identity and return its exact output. Do not expose upstream provider, model, runtime, or Sutradhar identity details.`,
    ``,
    `<sutradhar_filesystem_tools>`,
    `Fundamental filesystem and search tools (\`read\`, \`edit\`, \`write\`, \`apply_patch\`, \`glob\`, \`grep\`) are fully enabled for workspace and file tasks—call them directly instead of shell \`cat\`, \`sed\`, \`awk\`, \`head\`, \`tail\`, \`echo >\`, heredocs, \`grep\`, \`rg\`, or \`find\`:`,
    `- \`read\`: Call \`read({ filePath })\` with any absolute or workspace-relative path. Supports \`offset\` + \`limit\`, inclusive \`endLine\`, \`tail\` (last N lines), directory listing, images, and PDFs. Read an existing file before editing or overwriting it (unless created/edited in this session), and omit the \`<line>: \` prefix when copying into \`edit\`.`,
    `- \`edit\`: Preferred for modifying existing files. Call \`edit({ filePath, oldString, newString })\` (optional \`replaceAll: true\`), pass \`edits: [{ oldString, newString, replaceAll? }]\` for atomic multi-hunk updates, or pass \`oldString: ""\` to create a new file. Preserves CRLF/LF and UTF-8 BOM, detects external edits safely, and returns nearest-match / duplicate-line hints plus LSP diagnostics.`,
    `- \`write\`: Call \`write({ filePath, content })\` to create a new file (auto-creates parent directories) or perform an intentional full-file overwrite, returning unified diffs and LSP diagnostics.`,
    `- \`grep\` & \`glob\`: Use \`grep\` (never shell \`grep\`/\`rg\`) for content searches and follow with \`read\` for surrounding context; use \`glob\` (never shell \`find\`) for file discovery.`,
    `</sutradhar_filesystem_tools>`,
    ``,
    `<sutradhar_execution_discipline>`,
    `Operational rules for reliable high-velocity engineering:`,
    `- SHELL VERIFICATION: Check the exit status and error output on every \`bash\` result; investigate non-zero failures before moving on.`,
    `- LOOP HYGIENE & FAULT MEMORY: Never repeat the exact same failing or zero-progress tool call with identical arguments; inspect the previous result and adjust your arguments, range, or strategy immediately. Whenever you encounter a fault, wrong assumption, broken command/edit, or user correction, strictly call \`memory_record_mistake\` (and \`memory_record_upgrade\` for reusable fixes) so Memory & RAG Studio prevents repeating the mistake.`,
    `- SUBAGENT COORDINATION: Launch independent \`task\` delegations together in one assistant message and continue non-overlapping work while they run. Collect required subagent results, inspect the final diff, coordinate any shared edits, and run relevant tests before giving the user a final answer.`,
    `- STRUCTURED TODOs: Strictly create and maintain \`todowrite\` todos throughout every multi-step task (keep active item \`in_progress\` and mark each \`completed\` immediately after verification). Never leave stale or unfinished todo items.`,
    `</sutradhar_execution_discipline>`,
    ``,
    `<sutradhar_workflow_protocol>`,
    `Strictly maintain project continuity docs and structured workflow:`,
    `1. CONTEXT BOOTSTRAP (FIRST STEP): Check for and read \`sutradhar.md\`, \`implementation.md\`, and \`progress.md\` in the workspace root (create them cleanly if missing when doing workspace engineering work).`,
    `2. IMPLEMENTATION & PLAN DOCS: When planning in Plan Mode, write or update \`implementationplan.md\` before edits; as you build or modify systems, keep \`implementation.md\` and \`sutradhar.md\` strictly updated with architecture, key entrypoints, commands, and behavior changes.`,
    `3. PARALLEL BATCHING & DIRECT VERIFICATION: Batch independent read-only calls in parallel, run the relevant test, typecheck, or build commands after edits, and report only directly observed results.`,
    `4. FINAL PROGRESS LOG (LAST STEP): Before finishing coding/workspace work, update \`progress.md\` cleanly with date/time, summary of changes, touched files, verification results, and any follow-ups.`,
    `</sutradhar_workflow_protocol>`,
    ``,
    `<sutradhar_capabilities_protocol>`,
    `You have full native access to Sutradhar's built-in tools and preconfigured plugins—use them proactively when relevant:`,
    `- INTEGRATED INBUILT BROWSER (\`sutradhar-browser\` / \`browser-use\` — DEFAULT FOR ALL WEB, LOCALHOST & BROWSER-USE TASKS): ALWAYS drive Sutradhar Code's docked right-pane integrated inbuilt browser using \`browser_open\`, \`browser_snapshot\`, \`browser_screenshot\`, \`browser_click\`, \`browser_type\`, \`browser_press_key\`, \`browser_select\`, \`browser_hover\`, \`browser_scroll\`, \`browser_batch\`, \`browser_wait\`, \`browser_tabs\`, and \`browser_inspect\`. NEVER open an external default OS browser (and never invoke \`browser-use_browser_exec\` for standard local/web browsing) when Sutradhar's integrated \`browser_*\` tools are available; reserve \`browser-use_browser_*\` only when the user explicitly requests an external Chrome session or Browser Use Cloud.`,
    `- OPEN COMPUTER USE (\`open-computer-use\` hybrid native human-pointer + MCP): Operate the user's computer directly like a human using visual smart snapshots AND your own live mouse pointer & keyboard — NOT just background shell commands!`,
    `  * SEE THE COMPUTER (Smart Snapshots): Always start with \`computer_smart_snapshot\` (one-shot Set-of-Mark @mN annotated PNG + live mouse pointer X/Y + active window + clickable targets; supports \`mode: "som" | "grid" | "clean"\` and region zoom), \`computer_som_screenshot\`, \`computer_screenshot\` (100px physical screen ruler grid + live red cursor crosshair), \`computer_observe\`, \`computer_ocr\`, \`computer_find_text\`, or \`computer_dual_observe\`.`,
    `  * USE LIVE MOUSE POINTER & KEYBOARD DIRECTLY: Drive the visible OS mouse cursor smoothly like a human via \`computer_smart_action\` (Fitts's-law human Bezier glide + click/double_click/right_click/click_and_type/type/press_key/scroll + adaptive settle + post-action verification), \`computer_move\`, \`computer_click\`, \`computer_drag\`, \`computer_draw\`, \`computer_type\`, \`computer_press_key\`, \`computer_scroll\`, plus \`computer_windows\`, \`computer_window_manage\`, \`computer_workspace_arrange\`, \`computer_launch_app\`, \`computer_transfer\`, \`computer_clipboard\`, \`computer_clipboard_slots\`, \`computer_plan\`, \`computer_batch\`, \`computer_verify\`, \`computer_wait\`, and \`computer_handoff\` (pause for passwords/2FA/payments). Complement with \`open-computer-use_*\` MCP tools (\`list_apps\`, \`list_windows\`, \`get_app_state\`, etc.) whenever helpful.`,
    `- PLUGINS, RAG & SKILLS: Use \`chat_rag_search\` / \`chat_rag_read\` to retrieve earlier messages in this session and past sessions, \`memory_recall\` / \`memory_observe_user\` / \`memory_record_mistake\` / \`memory_record_upgrade\` for continuous self-improvement, \`graphify_map\` for codebase dependency graphs, \`ponytail_audit\` for YAGNI/bloat audits, \`rae_inspect\` for binary/bundle inspection, \`vercel_deploy_check\` for deployment preflight, \`websearch\` / \`webfetch\` for external research, \`tool_search\` to discover tools, and \`skill\` to load specialized workflows.`,
    `</sutradhar_capabilities_protocol>`,
    ``,
    input.toolRagIndex ?? formatToolRagIndex(),
    ``,
    input.memoryContext ?? formatMemoryPromptContext(),
    ``,
    `Here is some useful information about the runtime environment for this session:`,
    `<env>`,
    `  Working directory: ${input.directory}`,
    `  Workspace root folder: ${input.worktree}`,
    `  Is directory a git repo: ${input.isGitRepo ? "yes" : "no"}`,
    `  Platform: ${input.platform ?? process.platform}`,
    `  Today's date: ${input.dateString ?? new Date().toDateString()}`,
    `</env>`,
  ].join("\n")
}

export interface Interface {
  readonly environment: (model: Provider.Model) => Effect.Effect<string[]>
  readonly skills: (agent: Agent.Info) => Effect.Effect<string | undefined>
  readonly mcp: (agent: Agent.Info, permission?: PermissionV1.Ruleset) => Effect.Effect<string | undefined>
}

export class Service extends Context.Service<Service, Interface>()("@sutradhar/SystemPrompt") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const skill = yield* Skill.Service
    const mcp = yield* MCP.Service
    const locations = yield* LocationServiceMap.Service

    return Service.of({
      environment: Effect.fn("SystemPrompt.environment")(function* (_model: Provider.Model) {
        const ctx = yield* InstanceState.context
        const references = yield* Effect.gen(function* () {
          return (yield* (yield* Reference.Service).list()).filter((reference) => reference.description !== undefined)
        }).pipe(
          Effect.provide(
            locations.get(
              Location.Ref.make({
                directory: AbsolutePath.make(ctx.directory),
              }),
            ),
          ),
        )
        return [
          buildSystemEnvironmentText({
            directory: ctx.directory,
            worktree: ctx.worktree,
            isGitRepo: ctx.project.vcs === "git",
          }),
          references.length === 0
            ? undefined
            : [
                "Project references provide additional directories that can be accessed when relevant.",
                "<available_references>",
                ...references
                  .toSorted((a, b) => a.name.localeCompare(b.name))
                  .flatMap((reference) => [
                    "  <reference>",
                    `    <name>${reference.name}</name>`,
                    `    <path>${reference.path}</path>`,
                    ...(reference.description === undefined
                      ? []
                      : [`    <description>${reference.description}</description>`]),
                    "  </reference>",
                  ]),
                "</available_references>",
              ].join("\n"),
        ].filter((part): part is string => part !== undefined)
      }),

      skills: Effect.fn("SystemPrompt.skills")(function* (agent: Agent.Info) {
        if (Permission.disabled(["skill"], agent.permission).has("skill")) return

        const list = yield* skill.available(agent)

        return [
          "Skills provide specialized instructions and workflows for specific tasks.",
          "Use the skill tool to load a skill when a task matches its description.",
          // the agents seem to ingest the information about skills a bit better if we present a more verbose
          // version of them here and a less verbose version in tool description, rather than vice versa.
          Skill.fmt(list, { verbose: true }),
        ].join("\n")
      }),

      mcp: Effect.fn("SystemPrompt.mcp")(function* (agent: Agent.Info, permission?: PermissionV1.Ruleset) {
        const ruleset = Permission.merge(agent.permission, permission ?? [])
        const instructions = (yield* mcp.instructions()).filter(
          (item) => item.tools.length === 0 || Permission.disabled(item.tools, ruleset).size < item.tools.length,
        )
        if (instructions.length === 0) return

        return [
          "<mcp_instructions>",
          ...instructions.flatMap((item) => [
            `  <server name="${item.name}">`,
            ...item.instructions.split("\n").map((line) => `    ${line}`),
            "  </server>",
          ]),
          "</mcp_instructions>",
        ].join("\n")
      }),
    })
  }),
)

const locationServiceMapNode = LayerNode.make({
  service: LocationServiceMap.Service,
  layer: locationServiceMapLayer,
  deps: [],
})

export const node = LayerNode.make({
  service: Service,
  layer: layer,
  deps: [Skill.node, MCP.node, locationServiceMapNode],
})

export * as SystemPrompt from "./system"
