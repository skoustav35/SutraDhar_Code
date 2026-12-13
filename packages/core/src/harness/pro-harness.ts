import { createAgentHarness, type AgentHarness, type HarnessExecutionPolicy, type HarnessFeatureFlags } from "./types"

/**
 * PRO HARNESS (Independent Execution Harness for Pro-Tier Models)
 *
 * Completely separate from FREE_HARNESS so Pro-subscribed models can unlock
 * Pro-exclusive tools, deeper prompt harnesses, priority execution, and higher
 * autonomy budgets without affecting Free-tier execution.
 *
 * Current state: Intentionally configured with the exact same tools, features,
 * and execution policies as FREE_HARNESS until Pro subscription differentiation
 * is activated.
 */

export const PRO_HARNESS_TOOLS: readonly string[] = Object.freeze([
  // Core coding & workspace tools
  "bash",
  "read",
  "write",
  "edit",
  "apply_patch",
  "glob",
  "grep",
  "lsp",
  "task",
  "todowrite",
  "question",
  "skill",
  "plan_exit",
  "webfetch",
  "websearch",
  "sutradhar_identity",
  "tool_search",

  // Cross-chat RAG & self-improving user memory tools
  "chat_rag_search",
  "chat_rag_read",
  "memory_observe_user",
  "memory_record_mistake",
  "memory_record_upgrade",
  "memory_recall",

  // Inbuilt persistent browser automation tools
  "browser_open",
  "browser_snapshot",
  "browser_click",
  "browser_type",
  "browser_hover",
  "browser_select",
  "browser_press_key",
  "browser_scroll",
  "browser_batch",
  "browser_drag",
  "browser_wait",
  "browser_screenshot",
  "browser_som_screenshot",
  "browser_tabs",
  "browser_inspect",

  // Full native Computer Use v4 suite
  "computer_plan",
  "computer_smart_action",
  "computer_screen_info",
  "computer_screenshot",
  "computer_som_screenshot",
  "computer_observe",
  "computer_dual_observe",
  "computer_ocr",
  "computer_find_text",
  "computer_click",
  "computer_move",
  "computer_drag",
  "computer_type",
  "computer_press_key",
  "computer_scroll",
  "computer_wait",
  "computer_verify",
  "computer_batch",
  "computer_windows",
  "computer_window_manage",
  "computer_workspace_arrange",
  "computer_launch_app",
  "computer_clipboard",
  "computer_clipboard_slots",
  "computer_transfer",
  "computer_handoff",

  // Built-in plugin intelligence tools
  "deep_wiki",
  "graphify_map",
  "ponytail_audit",
  "rae_inspect",
  "vercel_deploy_check",

  // Structured output & wildcard for MCP/custom tools
  "StructuredOutput",
])

export const PRO_HARNESS_DENIED_TOOLS: readonly string[] = Object.freeze([])

export const PRO_HARNESS_FEATURES: HarnessFeatureFlags = Object.freeze({
  computerUse: true,
  browserAutomation: true,
  crossChatRag: true,
  selfImprovementMemory: true,
  webSearch: true,
  mcpTools: true,
  subagents: true,
  lsp: true,
  structuredOutput: true,
})

export const PRO_HARNESS_POLICY: HarnessExecutionPolicy = Object.freeze({
  maxStepsOverride: undefined,
  toolTimeoutMultiplier: 1.25,
  priorityQueue: true,
  allowDynamicTools: true,
  ragOnlyHistory: false,
  enforceMaxReasoning: false,
  maximizeOutputToInputRatio: false,
  deepResearchDiscipline: false,
  streamPacing: Object.freeze({
    enabled: false,
    chunkSize: 0,
    intervalMs: 0,
    smoothAutoScroll: false,
  }),
})

export const PRO_HARNESS_SYSTEM_PROMPTS: readonly string[] = Object.freeze([
  [
    `<sutradhar_pro_harness_protocol>`,
    `HIGH-VELOCITY PRO EXECUTION HARNESS (DEEPSEEK-HARNESS DISCIPLINE):`,
    `1. PARALLEL & NATIVE-FIRST: Batch independent \`glob\` (never shell \`find\`), \`grep\` (never shell \`rg\`/\`grep\`), \`read\` (never \`cat\`/\`sed\`; read before editing unless created/edited this session), and \`lsp\` calls in parallel; edit directly with \`edit\` (single or atomic multi-hunk \`edits: [...]\`), \`apply_patch\`, or \`write\`, and check exit status on every \`bash\` command before moving on.`,
    `2. LOOP HYGIENE & VERIFICATION: Never repeat identical zero-progress tool calls; vary approach immediately. Launch independent \`task\` subagents in parallel, review integrated diffs, and run exact tests/typechecks before reporting verified results.`,
    `</sutradhar_pro_harness_protocol>`,
  ].join("\n"),
])

export const PRO_HARNESS: AgentHarness = createAgentHarness({
  id: "pro",
  tier: "pro",
  displayName: "Sutradhar Pro Harness (Priority & Full-Speed)",
  description: "Dedicated high-velocity execution harness for Pro-tier models with priority execution and unthrottled streaming.",
  version: "1.0.0",
  allowedTools: PRO_HARNESS_TOOLS,
  deniedTools: PRO_HARNESS_DENIED_TOOLS,
  extraSystemPrompts: PRO_HARNESS_SYSTEM_PROMPTS,
  features: PRO_HARNESS_FEATURES,
  policy: PRO_HARNESS_POLICY,
})
