import { FREE_HARNESS } from "./free-harness"
import { PRO_HARNESS } from "./pro-harness"
import {
  createAgentHarness,
  type AgentHarness,
  type HarnessFeatureFlags,
  type HarnessID,
  type HarnessModelHint,
  type ModelTier,
  type SubscriptionAccessDecision,
  type SubscriptionPlan,
  type UserSubscriptionContext,
} from "./types"

export * from "./types"
export * from "./free-context"
export * from "./free-harness"
export * from "./pro-harness"

export interface RemoteHarnessConfigPatch {
  readonly displayName?: string
  readonly description?: string
  readonly maxStepsOverride?: number
  readonly toolTimeoutMultiplier?: number
  readonly priorityQueue?: boolean
  readonly deniedTools?: readonly string[]
  readonly extraSystemPrompts?: readonly string[]
  readonly features?: Partial<HarnessFeatureFlags>
}

export interface RemoteProPlatformConfig {
  readonly proEnforcementEnabled?: boolean
  readonly upgradeUrl?: string
  readonly harnesses?: {
    readonly free?: RemoteHarnessConfigPatch
    readonly pro?: RemoteHarnessConfigPatch
  }
}

export const HARNESS_REGISTRY: Readonly<Record<HarnessID, AgentHarness>> = Object.freeze({
  free: FREE_HARNESS,
  pro: PRO_HARNESS,
})

let liveHarnessOverrides: Partial<Record<HarnessID, AgentHarness>> = {}
let remoteProEnforcement: boolean | undefined

function buildOverriddenHarness(base: AgentHarness, patch?: RemoteHarnessConfigPatch): AgentHarness {
  if (!patch) return base
  return createAgentHarness({
    id: base.id,
    tier: base.tier,
    displayName: patch.displayName?.trim() || base.displayName,
    description: patch.description?.trim() || base.description,
    version: base.version,
    allowedTools: base.allowedTools,
    deniedTools: Array.isArray(patch.deniedTools) ? [...patch.deniedTools] : base.deniedTools,
    extraSystemPrompts: Array.isArray(patch.extraSystemPrompts) ? [...patch.extraSystemPrompts] : base.extraSystemPrompts,
    features: {
      ...base.features,
      ...(patch.features || {}),
    },
    policy: {
      ...base.policy,
      maxStepsOverride:
        typeof patch.maxStepsOverride === "number" && patch.maxStepsOverride > 0
          ? patch.maxStepsOverride
          : base.policy.maxStepsOverride,
      toolTimeoutMultiplier:
        typeof patch.toolTimeoutMultiplier === "number" && patch.toolTimeoutMultiplier > 0
          ? patch.toolTimeoutMultiplier
          : base.policy.toolTimeoutMultiplier,
      priorityQueue: typeof patch.priorityQueue === "boolean" ? patch.priorityQueue : base.policy.priorityQueue,
    },
  })
}

export function applyRemoteProPlatformConfig(remote?: RemoteProPlatformConfig | null): void {
  if (!remote) return
  if (remote.proEnforcementEnabled === true) {
    remoteProEnforcement = true
  }
  const next: Partial<Record<HarnessID, AgentHarness>> = {}
  if (remote.harnesses?.free) {
    next.free = buildOverriddenHarness(FREE_HARNESS, remote.harnesses.free)
  }
  if (remote.harnesses?.pro) {
    next.pro = buildOverriddenHarness(PRO_HARNESS, remote.harnesses.pro)
  }
  liveHarnessOverrides = next
}

export function resetRemoteProPlatformConfig(): void {
  liveHarnessOverrides = {}
  remoteProEnforcement = undefined
}

const PRO_MODEL_PATTERN = /\b(pro|opus|sonnet|gpt-5|o3|o4|reasoner|r1|ultra|max)\b/i

export function isSubscriptionEnforcementEnabled(): boolean {
  if (typeof remoteProEnforcement === "boolean") return remoteProEnforcement
  if (process.env.SUTRADHAR_ENFORCE_PRO_SUBSCRIPTION === "0") return false
  return true
}

export function resolveModelTier(model?: HarnessModelHint | null): ModelTier {
  if (!model) return "free"

  if (model.tier === "free" || model.tier === "pro") return model.tier
  if (model.harness === "free" || model.harness === "pro") return model.harness

  const optTier = model.options?.tier
  if (optTier === "free" || optTier === "pro") return optTier
  const optHarness = model.options?.harness
  if (optHarness === "free" || optHarness === "pro") return optHarness

  if (model.category === "flagship") return "pro"

  const signature = `${model.id ?? ""} ${model.name ?? ""} ${model.family ?? ""}`.trim()
  if (signature && PRO_MODEL_PATTERN.test(signature)) return "pro"

  return "free"
}

export function resolveHarness(tier: ModelTier): AgentHarness {
  if (tier === "pro") return liveHarnessOverrides.pro ?? HARNESS_REGISTRY.pro
  return liveHarnessOverrides.free ?? HARNESS_REGISTRY.free
}

export function resolveHarnessForModel(model?: HarnessModelHint | null): AgentHarness {
  return resolveHarness(resolveModelTier(model))
}

export function defaultFreeSubscription(): UserSubscriptionContext {
  return {
    plan: "free",
    status: "none",
    entitledTiers: ["free"],
  }
}

export function evaluateSubscriptionAccess(
  modelTier: ModelTier,
  subscription?: UserSubscriptionContext | null,
  options?: { enforce?: boolean; now?: number },
): SubscriptionAccessDecision {
  const enforce = options?.enforce ?? isSubscriptionEnforcementEnabled()
  const sub = subscription ?? defaultFreeSubscription()
  const harnessID: HarnessID = modelTier === "pro" ? "pro" : "free"
  const currentPlan: SubscriptionPlan = sub.plan

  if (modelTier === "free") {
    return {
      allowed: true,
      requiredTier: "free",
      currentPlan,
      harnessID,
      enforced: enforce,
    }
  }

  if (subscription == null) {
    return {
      allowed: false,
      requiredTier: "pro",
      currentPlan: "free",
      harnessID,
      enforced: true,
      reason: "Sign in and upgrade to Sutradhar Pro to use Pro models.",
    }
  }

  if (!enforce) {
    return {
      allowed: true,
      requiredTier: "pro",
      currentPlan,
      harnessID,
      enforced: false,
      reason: "Subscription gating is in preview mode (unrestricted until billing enforcement is enabled).",
    }
  }

  const now = options?.now ?? Date.now()
  const activeStatus = sub.status === "active" || sub.status === "trialing"
  const notExpired = !sub.expiresAt || sub.expiresAt > now
  const hasProEntitlement =
    Boolean(sub.entitledTiers?.includes("pro")) || currentPlan === "pro" || currentPlan === "enterprise"

  if (hasProEntitlement && activeStatus && notExpired) {
    return {
      allowed: true,
      requiredTier: "pro",
      currentPlan,
      harnessID,
      enforced: true,
    }
  }

  return {
    allowed: false,
    requiredTier: "pro",
    currentPlan,
    harnessID,
    enforced: true,
    reason: "This model requires an active Sutradhar Pro subscription. Upgrade to Sutradhar Pro to use this model.",
  }
}
