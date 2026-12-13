import { afterEach, describe, expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  clearAgentMemoryStore,
  deleteAgentMemoryItem,
  getGlobalTokenAnalytics,
  loadAgentMemoryPayload,
  upsertAgentMemoryItem,
} from "./studio-data"

const originalMemoryDir = process.env.SUTRADHAR_MEMORY_DIR
let tempDir: string | undefined

afterEach(() => {
  if (originalMemoryDir === undefined) delete process.env.SUTRADHAR_MEMORY_DIR
  else process.env.SUTRADHAR_MEMORY_DIR = originalMemoryDir
  if (tempDir && existsSync(tempDir)) {
    rmSync(tempDir, { recursive: true, force: true })
  }
  tempDir = undefined
})

describe("studio-data Agent Memory & Global Token Analytics", () => {
  test("creates, updates, mirrors to markdown, deletes, and clears agent memory entries", () => {
    tempDir = mkdtempSync(join(tmpdir(), "sutradhar-studio-mem-"))
    process.env.SUTRADHAR_MEMORY_DIR = tempDir

    const initial = loadAgentMemoryPayload()
    expect(initial.store.observations.length).toBe(0)

    const afterObs = upsertAgentMemoryItem({
      kind: "observation",
      item: {
        category: "design_taste",
        confidence: "high",
        fact: "Prefers macOS porcelain-light aesthetics with serif display titles",
        tags: "ui,design",
      },
    })
    expect(afterObs.store.observations.length).toBe(1)
    expect(afterObs.store.observations[0]!.tags).toEqual(["ui", "design"])

    const afterMistake = upsertAgentMemoryItem({
      kind: "mistake",
      item: {
        severity: "critical",
        mistake: "Ran parallel tsgo commands on Windows",
        rootCause: "OOM memory spike",
        ruleToFollow: "Always run tsgo typechecks sequentially on Windows",
      },
    })
    expect(afterMistake.store.mistakes.length).toBe(1)

    const afterUpgrade = upsertAgentMemoryItem({
      kind: "upgrade",
      item: {
        title: "Three.js GPU disposal pattern",
        whenToApply: "Any WebGL canvas component",
        lesson: "Always pause on document.hidden and dispose geometries/materials on cleanup",
      },
    })
    expect(afterUpgrade.store.upgrades.length).toBe(1)

    const md = readFileSync(afterUpgrade.markdownPath, "utf8")
    expect(md).toContain("Always run tsgo typechecks sequentially on Windows")
    expect(md).toContain("Prefers macOS porcelain-light aesthetics")
    expect(md).toContain("Three.js GPU disposal pattern")

    const afterDel = deleteAgentMemoryItem({ kind: "observation", id: afterObs.store.observations[0]!.id })
    expect(afterDel.store.observations.length).toBe(0)

    const cleared = clearAgentMemoryStore()
    expect(cleared.store.observations.length).toBe(0)
    expect(cleared.store.mistakes.length).toBe(0)
    expect(cleared.store.upgrades.length).toBe(0)
  })

  test("computes global token analytics cleanly with 14-day series", () => {
    const analytics = getGlobalTokenAnalytics()
    expect(analytics.daily.length).toBe(14)
    expect(analytics.totals.grandTotal).toBeGreaterThanOrEqual(0)
    expect(analytics.totals.cacheHitPct).toBeGreaterThanOrEqual(0)
    expect(analytics.totals.cacheHitPct).toBeLessThanOrEqual(100)
  })
})
