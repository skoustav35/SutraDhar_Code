export type ModelTier = "free" | "pro"
export type HarnessID = "free" | "pro"
export type SubscriptionPlan = "free" | "pro" | "enterprise"
export type SubscriptionStatus = "active" | "trialing" | "past_due" | "canceled" | "none"

export interface UserSubscriptionContext {
  readonly plan: SubscriptionPlan
  readonly status: SubscriptionStatus
  readonly userId?: string
  readonly expiresAt?: number
  readonly entitledTiers?: readonly ModelTier[]
}

export interface SubscriptionAccessDecision {
  readonly allowed: boolean
  readonly requiredTier: ModelTier
  readonly currentPlan: SubscriptionPlan
  readonly harnessID: HarnessID
  readonly enforced: boolean
  readonly reason?: string
}

export interface HarnessFeatureFlags {
  readonly computerUse: boolean
  readonly browserAutomation: boolean
  readonly crossChatRag: boolean
  readonly selfImprovementMemory: boolean
  readonly webSearch: boolean
  readonly mcpTools: boolean
  readonly subagents: boolean
  readonly lsp: boolean
  readonly structuredOutput: boolean
}

export interface HarnessStreamPacing {
  readonly enabled: boolean
  /** Characters emitted per micro-chunk when pacing slow, steady streaming */
  readonly chunkSize: number
  /** Milliseconds between emitted micro-chunks */
  readonly intervalMs: number
  /** Smoothly glide the viewport scroll while streaming */
  readonly smoothAutoScroll: boolean
}

export interface HarnessExecutionPolicy {
  readonly maxStepsOverride?: number
  readonly toolTimeoutMultiplier: number
  readonly priorityQueue: boolean
  readonly allowDynamicTools: boolean
  /** Offload older turns of the current session and previous chats to RAG tools instead of raw prompt history */
  readonly ragOnlyHistory?: boolean
  /** Direct prior turns retained inline when ragOnlyHistory is enabled (default 2) */
  readonly maxDirectPriorTurns?: number
  /** Force maximum reasoning/thinking budget on reasoning-capable models */
  readonly enforceMaxReasoning?: boolean
  /** Aggressively minimize input prompt tokens and maximize output token ceiling + thoroughness */
  readonly maximizeOutputToInputRatio?: boolean
  /** Require deep codebase, web, and complex infrastructure research before implementation */
  readonly deepResearchDiscipline?: boolean
  /** Optional slow, steady, buttery-smooth stream pacing */
  readonly streamPacing?: HarnessStreamPacing
}

export interface HarnessModelHint {
  readonly id?: string
  readonly name?: string
  readonly family?: string
  readonly tier?: ModelTier
  readonly harness?: HarnessID
  readonly category?: string
  readonly options?: Readonly<Record<string, unknown>>
}

export interface AgentHarnessConfig {
  readonly id: HarnessID
  readonly tier: ModelTier
  readonly displayName: string
  readonly description: string
  readonly version: string
  readonly allowedTools: readonly string[]
  readonly deniedTools: readonly string[]
  readonly extraSystemPrompts: readonly string[]
  readonly features: HarnessFeatureFlags
  readonly policy: HarnessExecutionPolicy
}

export interface AgentHarness extends AgentHarnessConfig {
  readonly isToolEnabled: (toolID: string) => boolean
  readonly filterTools: <T extends Record<string, unknown>>(tools: T) => T
  readonly augmentSystemPrompt: (system: readonly string[], model?: HarnessModelHint) => string[]
}

function isToolAllowedByFeatures(toolID: string, features: HarnessFeatureFlags): boolean {
  if (!features.computerUse && toolID.startsWith("computer_")) return false
  if (!features.browserAutomation && toolID.startsWith("browser_")) return false
  if (!features.crossChatRag && toolID.startsWith("chat_rag_")) return false
  if (!features.selfImprovementMemory && toolID.startsWith("memory_")) return false
  if (!features.webSearch && (toolID === "websearch" || toolID === "webfetch")) return false
  if (!features.subagents && toolID === "task") return false
  if (!features.lsp && toolID === "lsp") return false
  if (!features.structuredOutput && toolID === "StructuredOutput") return false
  return true
}

export function createAgentHarness(config: AgentHarnessConfig): AgentHarness {
  const allowedSet = new Set(config.allowedTools)
  const deniedSet = new Set(config.deniedTools)

  const isToolEnabled = (toolID: string): boolean => {
    if (deniedSet.has(toolID)) return false
    if (!isToolAllowedByFeatures(toolID, config.features)) return false
    if (allowedSet.has("*") || allowedSet.has(toolID)) return true
    if (!config.features.mcpTools && toolID.includes("_")) return false
    return config.policy.allowDynamicTools
  }

  const filterTools = <T extends Record<string, unknown>>(tools: T): T => {
    const filtered: Record<string, unknown> = {}
    for (const [toolID, definition] of Object.entries(tools)) {
      if (isToolEnabled(toolID)) {
        filtered[toolID] = definition
      }
    }
    return filtered as T
  }

  const augmentSystemPrompt = (system: readonly string[], _model?: HarnessModelHint): string[] => {
    if (config.extraSystemPrompts.length === 0) return [...system]
    return [...system, ...config.extraSystemPrompts]
  }

  return Object.freeze({
    ...config,
    allowedTools: Object.freeze([...config.allowedTools]),
    deniedTools: Object.freeze([...config.deniedTools]),
    extraSystemPrompts: Object.freeze([...config.extraSystemPrompts]),
    features: Object.freeze({ ...config.features }),
    policy: Object.freeze({ ...config.policy }),
    isToolEnabled,
    filterTools,
    augmentSystemPrompt,
  })
}
