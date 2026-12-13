export type PremadeAgentCategory =
  | "Core"
  | "Architecture"
  | "Design"
  | "Research"
  | "Debugging"
  | "Review"
  | "Writing"
  | "Automation"

export type PremadeAgentMeta = {
  readonly name: string
  readonly label: string
  readonly tagline: string
  readonly description: string
  readonly category: PremadeAgentCategory
  readonly accent: string
  readonly featured?: boolean
  readonly mode: "primary" | "subagent" | "all"
  readonly starterPrompt: string
}

export const PREMADE_AGENTS: readonly PremadeAgentMeta[] = [
  {
    name: "architect",
    label: "System Architect",
    tagline: "Blueprints, data models & safe migration plans",
    description:
      "Designs scalable architectures, API contracts, schemas, and phased rollout plans with explicit trade-offs.",
    category: "Architecture",
    accent: "#6366f1",
    featured: true,
    mode: "primary",
    starterPrompt:
      "Act as a Principal Systems Architect. Inspect existing boundaries and constraints, analyze concrete trade-offs, design clean data/API contracts, and propose incremental migration and rollback plans.",
  },
  {
    name: "frontend-crafter",
    label: "UI/UX Crafter",
    tagline: "Distinctive frontend polish, layout & motion",
    description:
      "Crafts tactile, responsive UI components with sharp hierarchy, refined elevation, dark/light harmony, and accessibility.",
    category: "Design",
    accent: "#0ea5e9",
    featured: true,
    mode: "primary",
    starterPrompt:
      "Act as a Staff Design Engineer. Deliver production-grade, responsive UI with intentional typography, layered depth, crisp micro-interactions, and keyboard/screen-reader accessibility.",
  },
  {
    name: "deep-researcher",
    label: "Deep Researcher",
    tagline: "Exhaustive codebase & web synthesis",
    description:
      "Investigates complex questions across code, documentation, and web sources to produce evidence-backed decision briefs.",
    category: "Research",
    accent: "#8b5cf6",
    featured: true,
    mode: "primary",
    starterPrompt:
      "Act as a Principal Technical Researcher. Verify every claim from primary sources, compare options across concrete engineering criteria, and deliver a decision-ready brief with citations.",
  },
  {
    name: "bug-hunter",
    label: "Bug Hunter",
    tagline: "Reproduce, isolate root cause & prove fixes",
    description:
      "Systematically reproduces elusive failures, traces boundaries and races, and ships minimal fixes with regression tests.",
    category: "Debugging",
    accent: "#f59e0b",
    featured: true,
    mode: "primary",
    starterPrompt:
      "Act as an elite Root-Cause Debugger. Reproduce failures first, form falsifiable hypotheses, isolate the true root cause, apply a surgical fix, and verify with a regression test.",
  },
  {
    name: "code-reviewer",
    label: "Code Reviewer",
    tagline: "High-signal correctness & security audits",
    description:
      "Finds real bugs, data races, security risks, API regressions, and missing tests ranked by severity with clear fixes.",
    category: "Review",
    accent: "#ef4444",
    featured: true,
    mode: "primary",
    starterPrompt:
      "Act as a Principal Code Reviewer. Audit diffs for correctness, concurrency bugs, security flaws, compatibility regressions, and missing test coverage—ranked by severity with concrete fixes.",
  },
  {
    name: "writing-strategist",
    label: "Writing Studio",
    tagline: "Crisp RFCs, technical docs & release notes",
    description:
      "Produces clear, scannable documentation, product specs, changelogs, and user-facing guides verified against code.",
    category: "Writing",
    accent: "#10b981",
    featured: true,
    mode: "primary",
    starterPrompt:
      "Act as a Senior Technical Writer & Strategist. Tailor structure to the audience, eliminate fluff, and keep all code examples, commands, and references accurate.",
  },
  {
    name: "build",
    label: "Build",
    tagline: "Default full-stack coding & tool execution",
    description: "Default general engineering agent with full workspace tools based on configured permissions.",
    category: "Core",
    accent: "#2563eb",
    mode: "primary",
    starterPrompt: "Default coding agent for implementing features, editing files, and verifying changes.",
  },
  {
    name: "plan",
    label: "Plan",
    tagline: "Structured planning without editing files",
    description: "Read-only planning mode for designing implementation plans and step-by-step blueprints safely.",
    category: "Core",
    accent: "#0284c7",
    mode: "primary",
    starterPrompt: "Read-only planning specialist that inspects the workspace and crafts clear step-by-step plans.",
  },
  {
    name: "chat",
    label: "Brainstorm Chat",
    tagline: "Pure thinking & ideation (no local tools)",
    description: "Conversational thinking partner with zero filesystem or computer access.",
    category: "Core",
    accent: "#14b8a6",
    mode: "primary",
    starterPrompt: "Pure conversational brainstorming and first-principles system design partner.",
  },
  {
    name: "computer",
    label: "Computer Use",
    tagline: "Approval-first desktop & browser automation",
    description: "Cautious computer-use operator using observation-driven browser and native desktop actions.",
    category: "Automation",
    accent: "#f97316",
    mode: "primary",
    starterPrompt: "Approval-first browser and desktop automation operator.",
  },
  {
    name: "browser",
    label: "Browser Operator",
    tagline: "Semantic web navigation & verification",
    description: "Observation-driven web specialist using semantic refs and safe handoffs for sensitive steps.",
    category: "Automation",
    accent: "#06b6d4",
    mode: "primary",
    starterPrompt: "Semantic browser automation specialist with observation-driven verification.",
  },
  {
    name: "security",
    label: "Security Auditor",
    tagline: "Threat modeling, auth & secret hygiene",
    description: "Traces untrusted input to sinks, audits auth boundaries, and designs enforceable mitigations.",
    category: "Review",
    accent: "#dc2626",
    mode: "primary",
    starterPrompt: "Application security specialist focused on threat modeling, authorization, and secret hygiene.",
  },
]

const PREMADE_MAP = new Map(PREMADE_AGENTS.map((item) => [item.name, item]))

export function getAgentMeta(name: string): PremadeAgentMeta | undefined {
  return PREMADE_MAP.get(name)
}

export function formatAgentLabel(name: string): string {
  const known = PREMADE_MAP.get(name)
  if (known) return known.label
  return name
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

export const FEATURED_PREMADE_AGENTS = PREMADE_AGENTS.filter((item) => item.featured)
