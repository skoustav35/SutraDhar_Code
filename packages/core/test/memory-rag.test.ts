import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { formatMemoryPromptContext, loadAgentMemory, recordAutoDetectedFault } from "../src/tool/memory-rag"

describe("memory-rag automatic fault recording", () => {
  let dir = ""
  const prevDir = process.env.SUTRADHAR_MEMORY_DIR

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "sutradhar-memory-test-"))
    process.env.SUTRADHAR_MEMORY_DIR = dir
  })

  afterEach(() => {
    if (prevDir === undefined) delete process.env.SUTRADHAR_MEMORY_DIR
    else process.env.SUTRADHAR_MEMORY_DIR = prevDir
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  test("records and deduplicates validation, edit, and shell faults into Memory Studio store", () => {
    const validation = recordAutoDetectedFault({
      kind: "validation",
      tool: "browser_open",
      error: "attempted to call tool 'browser_open' which was not in request.tools",
    })
    expect(validation.recorded).toBe(true)
    expect(validation.created).toBe(true)

    const shell1 = recordAutoDetectedFault({
      kind: "tool-error",
      tool: "bash",
      error: "The token '&&' is not a valid statement separator in this version.",
    })
    expect(shell1.recorded).toBe(true)

    const shell2 = recordAutoDetectedFault({
      kind: "tool-error",
      tool: "bash",
      error: "The token '&&' is not a valid statement separator in this version.",
    })
    expect(shell2.recorded).toBe(true)
    expect(shell2.updated).toBe(true)

    const store = loadAgentMemory()
    expect(store.mistakes).toHaveLength(2)
    expect(store.mistakes[0]?.occurrences).toBe(2)

    const promptCtx = formatMemoryPromptContext()
    expect(promptCtx).toContain("(Seen 2x)")
    expect(promptCtx).toContain("memory_record_mistake")
  })

  test("ignores aborted, permission-rejected, and update-gate transient errors", () => {
    expect(
      recordAutoDetectedFault({ kind: "tool-error", tool: "bash", error: "Permission rejected by user" }).recorded,
    ).toBe(false)
    expect(
      recordAutoDetectedFault({ kind: "tool-error", tool: "read", error: "Aborted" }).recorded,
    ).toBe(false)
    expect(loadAgentMemory().mistakes).toHaveLength(0)
  })
})
