import { describe, expect, test } from "bun:test"
import { formatToolRagIndex, formatToolRagResults, searchToolRag } from "../src/tool/tool-rag"

describe("tool-rag", () => {
  test("retrieves inbuilt browser tools for natural browser queries", () => {
    const matches = searchToolRag("inbuilt sutradhar browser open click snapshot")
    const names = matches.map((entry) => entry.name)
    expect(names).toContain("browser_open")
    expect(names).toContain("browser_snapshot")
    expect(names).toContain("browser_click")
  })

  test("retrieves plugin tools by plugin name", () => {
    expect(searchToolRag("graphify", "graphify")[0]?.name).toBe("graphify_map")
    expect(searchToolRag("reverse engineer binary", "rae")[0]?.name).toBe("rae_inspect")
    expect(searchToolRag("architecture bloat audit", "ponytail")[0]?.name).toBe("ponytail_audit")
    expect(searchToolRag("deploy nextjs vercel", "deploy-to-vercel")[0]?.name).toBe("vercel_deploy_check")
    const cu = searchToolRag("desktop screenshot click window app", "sutradhar-computer-use").map((e) => e.name)
    expect(cu).toContain("computer_screenshot")
    expect(cu).toContain("computer_click")
    const transfer = searchToolRag("copy paste transfer two windows dual", "sutradhar-computer-use").map((e) => e.name)
    expect(transfer).toContain("computer_transfer")
    expect(transfer).toContain("computer_dual_observe")
    const ocr = searchToolRag("ocr set-of-mark find text", "sutradhar-computer-use").map((e) => e.name)
    expect(ocr).toContain("computer_ocr")
    expect(ocr).toContain("computer_som_screenshot")
  })

  test("renders RAG index and formatted retrieval output cleanly", () => {
    const index = formatToolRagIndex()
    expect(index).toContain("<available_plugin_tools_rag>")
    expect(index).toContain("browser_open")
    expect(index).toContain("tool_search")
    expect(index).toContain("graphify_map")

    const output = formatToolRagResults("browser", searchToolRag("browser", undefined, 4))
    expect(output).toContain("browser_open")
  })
})
