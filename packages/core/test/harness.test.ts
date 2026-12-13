import { describe, expect, test } from "bun:test"
import {
  applyRemoteProPlatformConfig,
  canonicalizeToolArguments,
  compactFreeHarnessMessages,
  compactFreeSystemParts,
  detectRepeatToolLoop,
  evaluateSubscriptionAccess,
  FREE_HARNESS,
  HARNESS_REGISTRY,
  PRO_HARNESS,
  pruneToolTextMiddle,
  resetRemoteProPlatformConfig,
  resolveHarness,
  resolveHarnessForModel,
  resolveModelTier,
  sliceStreamForPacing,
  sortToolMapForCache,
} from "../src/harness"
import { searchToolRag } from "../src/tool/tool-rag"

describe("Free & Pro Agent Harnesses", () => {
  test("Free and Pro harnesses are separate instances with distinct deep-research/pacing vs priority policies", () => {
    expect(FREE_HARNESS).not.toBe(PRO_HARNESS)
    expect(FREE_HARNESS.id).toBe("free")
    expect(FREE_HARNESS.tier).toBe("free")
    expect(PRO_HARNESS.id).toBe("pro")
    expect(PRO_HARNESS.tier).toBe("pro")

    // Independent references
    expect(FREE_HARNESS.allowedTools).not.toBe(PRO_HARNESS.allowedTools)
    expect(FREE_HARNESS.deniedTools).not.toBe(PRO_HARNESS.deniedTools)
    expect(FREE_HARNESS.features).not.toBe(PRO_HARNESS.features)
    expect(FREE_HARNESS.policy).not.toBe(PRO_HARNESS.policy)

    // Both expose the full toolset (browser, computer use, RAG, plugins)
    expect(FREE_HARNESS.allowedTools).toEqual(PRO_HARNESS.allowedTools)
    expect(FREE_HARNESS.deniedTools).toEqual(PRO_HARNESS.deniedTools)
    expect(FREE_HARNESS.features).toEqual(PRO_HARNESS.features)
    expect(HARNESS_REGISTRY.free).toBe(FREE_HARNESS)
    expect(HARNESS_REGISTRY.pro).toBe(PRO_HARNESS)

    // Free harness keeps recent 2-turn window (at least 2 prior messages), offloads older history to RAG, enforces max reasoning, and keeps 25-30 TPS Virtual Token Pouch pacing
    expect(FREE_HARNESS.policy.ragOnlyHistory).toBe(true)
    expect(FREE_HARNESS.policy.maxDirectPriorTurns).toBe(2)
    expect(FREE_HARNESS.policy.maxStepsOverride).toBe(120)
    expect(FREE_HARNESS.policy.enforceMaxReasoning).toBe(true)
    expect(FREE_HARNESS.policy.maximizeOutputToInputRatio).toBe(true)
    expect(FREE_HARNESS.policy.deepResearchDiscipline).toBe(true)
    expect(FREE_HARNESS.policy.streamPacing?.enabled).toBe(true)
    expect(FREE_HARNESS.policy.streamPacing?.chunkSize).toBe(2)
    expect(FREE_HARNESS.policy.streamPacing?.intervalMs).toBe(32)
    expect(FREE_HARNESS.policy.streamPacing?.smoothAutoScroll).toBe(true)

    // Pro harness runs unthrottled with priority queue and direct context
    expect(PRO_HARNESS.policy.priorityQueue).toBe(true)
    expect(PRO_HARNESS.policy.ragOnlyHistory).toBe(false)
    expect(PRO_HARNESS.policy.streamPacing?.enabled).toBe(false)

    const sampleTools = {
      bash: { id: "bash" },
      computer_click: { id: "computer_click" },
      browser_open: { id: "browser_open" },
      chat_rag_search: { id: "chat_rag_search" },
      custom_mcp_tool: { id: "custom_mcp_tool" },
    }
    expect(Object.keys(FREE_HARNESS.filterTools(sampleTools))).toEqual(
      Object.keys(PRO_HARNESS.filterTools(sampleTools)),
    )
    const freePrompt = FREE_HARNESS.augmentSystemPrompt(["base"]).join("\n")
    expect(freePrompt).toContain("<sutradhar_free_harness_protocol>")
    expect(freePrompt).toContain("chat_rag_search")
    const proPrompt = PRO_HARNESS.augmentSystemPrompt(["base"]).join("\n")
    expect(proPrompt).toContain("<sutradhar_pro_harness_protocol>")
  })

  test("Free harness retains at least the last 2 prior messages/turns by default and offloads older history to RAG", () => {
    const history = [
      { role: "user", content: "Earlier question 1 about database schema" },
      { role: "assistant", content: "Long earlier answer ".repeat(80) },
      { role: "user", content: "Earlier question 2 about auth" },
      { role: "assistant", content: "Recent answer 2 about auth" },
      { role: "user", content: "Earlier question 3 about routing" },
      { role: "assistant", content: "Recent answer 3 about routing" },
      { role: "user", content: "Current task: refactor sidebar" },
      { role: "assistant", content: [{ type: "tool-call", toolName: "read" }] },
      { role: "tool", content: "X".repeat(7000) },
      { role: "assistant", content: "Working on it..." },
    ]
    const defaultCompacted = compactFreeHarnessMessages(history, "ses_free_123")
    expect(defaultCompacted.archivedCount).toBe(2)
    expect(defaultCompacted.estimatedCharsSaved).toBeGreaterThan(1000)
    // Pointer + 2 recent prior turns (4 msgs) + 4 active-turn messages
    expect(defaultCompacted.messages.length).toBe(9)
    expect(String(defaultCompacted.messages[0]?.content)).toContain("[RAG HISTORY]")
    expect(String(defaultCompacted.messages[0]?.content)).toContain("ses_free_123")
    expect(String(defaultCompacted.messages[0]?.content)).toContain("chat_rag_search")
    expect(defaultCompacted.messages[1]?.content).toBe("Earlier question 2 about auth")
    expect(defaultCompacted.messages[3]?.content).toBe("Earlier question 3 about routing")
    expect(defaultCompacted.messages[5]?.content).toBe("Current task: refactor sidebar")
    // Oversized prior tool output in turn trimmed cleanly without truncating typical code reads (<4.8K)
    expect(String(defaultCompacted.messages[7]?.content).length).toBeLessThan(5200)

    const zeroPrior = compactFreeHarnessMessages(history, "ses_free_123", 0)
    expect(zeroPrior.archivedCount).toBe(6)
    expect(zeroPrior.messages.length).toBe(5)

    // System prompt compaction strips pre-digested memory dumps so model works via RAG
    const sysCompacted = compactFreeSystemParts(
      [
        "Core prompt\n<sutradhar_memory_context>Huge pre-digested user profile</sutradhar_memory_context>\nKeep this",
      ],
      "ses_free_123",
    )
    expect(sysCompacted[0]).not.toContain("Huge pre-digested user profile")
    expect(sysCompacted[0]).toContain("Core prompt")
    expect(sysCompacted[0]).toContain("Keep this")

    // Pacing slicer preserves surrogate pairs (emojis) cleanly
    const chunks = sliceStreamForPacing("Hi🦊✨!", 2)
    expect(chunks.join("")).toBe("Hi🦊✨!")
    expect(chunks).toEqual(["Hi", "🦊✨", "!"])
  })

  test("resolves model tier and routes to the matching harness", () => {
    expect(resolveModelTier({ id: "deepseek-flash", tier: "free" })).toBe("free")
    expect(resolveModelTier({ id: "deepseek-v4-pro", tier: "pro" })).toBe("pro")
    expect(resolveModelTier({ id: "deepseek-v4-pro", tier: "free" })).toBe("free")
    expect(resolveModelTier({ id: "custom-model", options: { tier: "pro" } })).toBe("pro")
    expect(resolveModelTier({ id: "claude-opus-4" })).toBe("pro")
    expect(resolveModelTier({ id: "deepseek-chat" })).toBe("free")

    expect(resolveHarness("free")).toBe(FREE_HARNESS)
    expect(resolveHarness("pro")).toBe(PRO_HARNESS)
    expect(resolveHarnessForModel({ id: "deepseek-v4-pro", tier: "pro" })).toBe(PRO_HARNESS)
    expect(resolveHarnessForModel({ id: "deepseek-flash", tier: "free" })).toBe(FREE_HARNESS)
  })

  test("evaluates subscription access cleanly in preview and enforced modes", () => {
    const preview = evaluateSubscriptionAccess("pro", { plan: "free", status: "none" }, { enforce: false })
    expect(preview.allowed).toBe(true)
    expect(preview.enforced).toBe(false)
    expect(preview.harnessID).toBe("pro")

    const blocked = evaluateSubscriptionAccess("pro", { plan: "free", status: "none" }, { enforce: true })
    expect(blocked.allowed).toBe(false)
    expect(blocked.enforced).toBe(true)
    expect(blocked.reason).toContain("Pro subscription")

    const activePro = evaluateSubscriptionAccess(
      "pro",
      { plan: "pro", status: "active", expiresAt: 2_000_000 },
      { enforce: true, now: 1_000_000 },
    )
    expect(activePro.allowed).toBe(true)

    const expiredPro = evaluateSubscriptionAccess(
      "pro",
      { plan: "pro", status: "active", expiresAt: 500_000 },
      { enforce: true, now: 1_000_000 },
    )
    expect(expiredPro.allowed).toBe(false)

    const freeModel = evaluateSubscriptionAccess("free", { plan: "free", status: "none" }, { enforce: true })
    expect(freeModel.allowed).toBe(true)
    expect(freeModel.harnessID).toBe("free")

    // Default enforcement is fail-closed (blocks unsigned and free users on Pro models)
    resetRemoteProPlatformConfig()
    const unsignedBlocked = evaluateSubscriptionAccess("pro", null)
    expect(unsignedBlocked.allowed).toBe(false)
    expect(unsignedBlocked.enforced).toBe(true)
    const unsignedBlockedInPreview = evaluateSubscriptionAccess("pro", null, { enforce: false })
    expect(unsignedBlockedInPreview.allowed).toBe(false)
    const defaultFreeBlocked = evaluateSubscriptionAccess("pro", { plan: "free", status: "none" })
    expect(defaultFreeBlocked.allowed).toBe(false)
  })

  test("applies live Admin Pro harness overrides independently for Free vs Pro", () => {
    try {
      applyRemoteProPlatformConfig({
        proEnforcementEnabled: true,
        harnesses: {
          free: {
            features: { computerUse: false },
            deniedTools: ["browser_click"],
          },
          pro: {
            features: { computerUse: true },
            deniedTools: [],
            extraSystemPrompts: ["[PRO HARNESS ACTIVE]"],
          },
        },
      })

      const tools = { bash: {}, computer_click: {}, browser_click: {}, browser_open: {} }
      const freeResolved = resolveHarness("free")
      const proResolved = resolveHarness("pro")

      expect(Object.keys(freeResolved.filterTools(tools))).toEqual(["bash", "browser_open"])
      expect(Object.keys(proResolved.filterTools(tools))).toEqual([
        "bash",
        "computer_click",
        "browser_click",
        "browser_open",
      ])
      expect(proResolved.augmentSystemPrompt(["base"])).toEqual(["base", "[PRO HARNESS ACTIVE]"])
      expect(evaluateSubscriptionAccess("pro", { plan: "free", status: "none" }).allowed).toBe(false)
    } finally {
      resetRemoteProPlatformConfig()
    }
  })

  test("exposes read, write, and edit in Tool RAG and preserves full system protocols in Free compaction", () => {
    const hits = searchToolRag("read write edit file", "core", 8).map((item) => item.name)
    expect(hits).toContain("read")
    expect(hits).toContain("write")
    expect(hits).toContain("edit")

    const longProtocol = `${"x".repeat(7_000)}\n<sutradhar_filesystem_tools>read/write/edit</sutradhar_filesystem_tools>`
    const compacted = compactFreeSystemParts([longProtocol], "ses_fs_test")
    expect(compacted[0]).toContain("<sutradhar_filesystem_tools>read/write/edit</sutradhar_filesystem_tools>")
  })

  test("adopts DeepSeek Harness middle-pruner, repeat-tool loop guard, and canonical KV-cache tool ordering", () => {
    // 1. Code-point-safe middle pruning keeps head + DSH marker + trailing exit/summary without splitting surrogate pairs
    const emojiHead = "🚀".repeat(25)
    const oversized = `${emojiHead}${"A".repeat(400)}${"✅".repeat(25)}`
    const pruned = pruneToolTextMiddle(oversized, 150, 40, 40)
    expect(pruned).toContain("[... tool result middle pruned ...]")
    expect(pruned.startsWith("🚀".repeat(25))).toBe(true)
    expect(pruned.endsWith("✅".repeat(25))).toBe(true)
    expect(pruned).not.toContain("\uFFFD")

    // 2. Canonical repeat-tool-call loop guard catches property-reordered repeats despite interleaved todowrite
    const baseTurn = [{ role: "user", content: "Find config file" }]
    const makeCall = (args: unknown) => ({
      role: "assistant",
      content: [{ type: "tool-call", toolName: "grep", input: args }],
    })
    const todoInterleave = {
      role: "assistant",
      content: [{ type: "tool-call", toolName: "todowrite", input: { todos: [] } }],
    }
    const msgs3 = [
      ...baseTurn,
      makeCall({ pattern: "foo", path: "src" }),
      todoInterleave,
      makeCall({ path: "src", pattern: "foo" }),
      makeCall({ pattern: "foo", path: "src" }),
    ]
    const gentle = detectRepeatToolLoop(msgs3)
    expect(gentle?.severity).toBe("gentle")
    expect(gentle?.consecutiveCalls).toBe(3)
    expect(gentle?.reminder).toContain("repeating the exact same tool call")

    const msgs5 = [...msgs3, makeCall({ path: "src", pattern: "foo" }), makeCall({ pattern: "foo", path: "src" })]
    const detailed = detectRepeatToolLoop(msgs5)
    expect(detailed?.severity).toBe("detailed")
    expect(detailed?.consecutiveCalls).toBe(5)
    expect(detailed?.reminder).toContain("- tool: grep")
    expect(detailed?.reminder).toContain(canonicalizeToolArguments({ path: "src", pattern: "foo" }))

    // State-observing task call or fresh user message resets the chain cleanly
    const resetAfterTask = [...msgs5, { role: "assistant", content: [{ type: "tool-call", toolName: "task", input: {} }] }]
    expect(detectRepeatToolLoop(resetAfterTask)).toBeUndefined()

    // 3. Canonical cache-stable tool ordering places priority tools before lexicographically sorted MCP/custom tools
    const disordered = {
      zeta_mcp: 1,
      bash: 2,
      alpha_mcp: 3,
      read: 4,
      todowrite: 5,
      edit: 6,
    }
    expect(Object.keys(sortToolMapForCache(disordered))).toEqual([
      "todowrite",
      "read",
      "edit",
      "bash",
      "alpha_mcp",
      "zeta_mcp",
    ])
  })
})
