import { createAgentHarness, type AgentHarness, type HarnessExecutionPolicy, type HarnessFeatureFlags } from "./types"

/**
 * FREE HARNESS (Independent Execution Harness for Free-Tier Models)
 *
 * Completely separate from PRO_HARNESS so Free and Pro models can diverge cleanly
 * in tool access, system instructions, rate/step limits, and subscription features.
 *
 * Current state: Intentionally configured with the exact same tools, features,
 * and execution policies as PRO_HARNESS until Pro subscription differentiation
 * is activated.
 */

export const FREE_HARNESS_TOOLS: readonly string[] = Object.freeze([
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

export const FREE_HARNESS_DENIED_TOOLS: readonly string[] = Object.freeze([])

export const FREE_HARNESS_FEATURES: HarnessFeatureFlags = Object.freeze({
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

export const FREE_HARNESS_POLICY: HarnessExecutionPolicy = Object.freeze({
  maxStepsOverride: 120,
  toolTimeoutMultiplier: 1.5,
  priorityQueue: false,
  allowDynamicTools: true,
  ragOnlyHistory: true,
  maxDirectPriorTurns: 2,
  enforceMaxReasoning: true,
  maximizeOutputToInputRatio: true,
  deepResearchDiscipline: true,
  streamPacing: Object.freeze({
    enabled: true,
    chunkSize: 2,
    intervalMs: 32,
    smoothAutoScroll: true,
  }),
})

export const FREE_HARNESS_SYSTEM_PROMPTS: readonly string[] = Object.freeze([
  [
    `<sutradhar_free_harness_protocol>`,
    `ELITE EXECUTION HARNESS (DEEPSEEK-HARNESS DISCIPLINE & 30 TPS POUCH):`,
    `1. DECISIVE FIRST-PRINCIPLES REASONING: Think deeply up front about root causes, invariants, edge cases, and callers—then execute cleanly without redundant narration or ceremonial filler.`,
    `2. NATIVE TOOLS, DOCS & PARALLEL DISCOVERY: Batch independent \`glob\` (never shell \`find\`), \`grep\` (never shell \`grep\`/\`rg\`), \`read\` (never \`cat\`/\`sed\`/\`head\`/\`tail\`; use \`offset\`/\`limit\`/\`endLine\`/\`tail\`), and \`lsp\` calls in parallel. Strictly read and maintain \`sutradhar.md\`, \`implementation.md\`, \`progress.md\`, and \`todowrite\` todos throughout workspace tasks.`,
    `3. SURGICAL FILE OPS & LOOP HYGIENE: Read a file before editing or overwriting it unless just created/edited in this session. Apply single or atomic multi-hunk \`edit\` (\`edits: [...]\`), \`apply_patch\`, or \`write\` directly. Check exit status on every \`bash\` result and investigate failures before moving on. Never repeat identical failing or zero-progress tool calls—change arguments, range, or strategy immediately.`,
    `4. PARALLEL SUBAGENTS, MEMORY & FAULT LOGGING: Launch independent \`task\` delegations together, integrate results carefully, and verify final diffs and tests before answering. Retrieve older decisions via \`chat_rag_search\`, \`chat_rag_read\`, and \`memory_recall\`, and STRICTLY log self-caught faults, user corrections, and reusable lessons to Memory & RAG Studio via \`memory_record_mistake\`, \`memory_record_upgrade\`, and \`memory_observe_user\` so mistakes never repeat.`,
    `5. RIGHT TOOL AT FULL FIDELITY: For docs/web info use \`websearch\`/\`webfetch\` or inbuilt browser tools (\`browser_open\`, \`browser_snapshot\`, \`browser_inspect\`, \`browser_screenshot\`). For live desktop control plan with \`computer_plan\` and act visually with \`computer_smart_snapshot\` + \`computer_smart_action\`. Deliver crisp, complete, strictly verified results.`,
    `</sutradhar_free_harness_protocol>`,
  ].join("\n"),
])

export const FREE_HARNESS: AgentHarness = createAgentHarness({
  id: "free",
  tier: "free",
  displayName: "Sutradhar Harness (High-Velocity & 30 TPS Pouch)",
  description:
    "Polished execution harness keeping the 2-turn/2-message memory window + RAG history, full parallel tool execution, surgical editing, maximum reasoning, and 25-30 TPS Virtual Token Pouch pacing.",
  version: "2.0.0",
  allowedTools: FREE_HARNESS_TOOLS,
  deniedTools: FREE_HARNESS_DENIED_TOOLS,
  extraSystemPrompts: FREE_HARNESS_SYSTEM_PROMPTS,
  features: FREE_HARNESS_FEATURES,
  policy: FREE_HARNESS_POLICY,
})
