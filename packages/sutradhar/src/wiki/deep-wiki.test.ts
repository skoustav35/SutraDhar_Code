import { describe, expect, test } from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { buildDeepWiki, clearDeepWikiCache, exportDeepWikiToDisk, searchDeepWiki } from "./deep-wiki"

describe("DeepWiki Engine", () => {
  test("indexes modules, dependency edges, surfaces, health pulse, search, and markdown export", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sutradhar-deep-wiki-"))
    try {
      fs.writeFileSync(
        path.join(tmp, "package.json"),
        JSON.stringify({
          name: "demo-studio",
          dependencies: { "solid-js": "^1.9.0", effect: "^4.0.0" },
          scripts: { dev: "vite", test: "bun test" },
        }),
      )
      fs.mkdirSync(path.join(tmp, "src", "core"), { recursive: true })
      fs.mkdirSync(path.join(tmp, "src", "ui"), { recursive: true })
      fs.writeFileSync(
        path.join(tmp, "src", "core", "engine.ts"),
        `// TODO: optimize pouch scheduler\nexport function runVirtualPouch() { return true }\nexport class StreamScheduler {}\n`,
      )
      fs.writeFileSync(
        path.join(tmp, "src", "core", "engine.test.ts"),
        `import { runVirtualPouch } from "./engine"\nconsole.log(runVirtualPouch())\n`,
      )
      fs.writeFileSync(
        path.join(tmp, "src", "ui", "dashboard.tsx"),
        `import { runVirtualPouch } from "../core/engine"\nexport function DashboardView() { return runVirtualPouch() }\n`,
      )

      clearDeepWikiCache(tmp)
      const doc = buildDeepWiki(tmp, { forceRefresh: true })

      expect(doc.projectName).toBe("demo-studio")
      expect(doc.totalFiles).toBeGreaterThanOrEqual(4)
      expect(doc.health.techStack).toContain("TypeScript")
      expect(doc.health.techStack).toContain("SolidJS")
      expect(doc.health.testFiles).toBe(1)
      expect(doc.health.todos.length).toBe(1)
      expect(doc.health.todos[0]?.tag).toBe("TODO")

      // Dependency edge from src/ui -> src/core
      expect(doc.graph.edges.some((e) => e.source === "src/ui" && e.target === "src/core")).toBe(true)

      // Search finds exported symbol and TODO
      const hits = searchDeepWiki(doc, "runVirtualPouch")
      expect(hits.length).toBeGreaterThan(0)
      expect(hits.some((h) => h.matchType === "symbol" && h.title === "runVirtualPouch")).toBe(true)

      // Export writes README.md and module pages
      const exported = exportDeepWikiToDisk(doc)
      expect(exported.files.length).toBeGreaterThanOrEqual(4)
      expect(fs.existsSync(path.join(tmp, ".sutradhar", "deep-wiki", "README.md"))).toBe(true)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})
