import { Effect, Schema } from "effect"
import { InstanceState } from "@/effect/instance-state"
import { buildDeepWiki, exportDeepWikiToDisk, searchDeepWiki } from "@/wiki/deep-wiki"
import * as Tool from "./tool"

type DeepWikiToolArgs = {
  action: "overview" | "page" | "search" | "graph" | "health" | "export"
  query?: string
  pageSlug?: string
  refresh?: boolean
}

const Parameters = Schema.Struct({
  action: Schema.Literals(["overview", "page", "search", "graph", "health", "export"]),
  query: Schema.optional(Schema.String),
  pageSlug: Schema.optional(Schema.String),
  refresh: Schema.optional(Schema.Boolean),
})

export const DeepWikiTool = Tool.define(
  "deep_wiki",
  Effect.succeed({
    description:
      "Deep Wiki codebase intelligence tool. Generate or query an interactive architectural wiki of the workspace: module pages, dependency graph, API/tool/context surfaces, codebase health pulse, symbol search, or export full Markdown docs to .sutradhar/deep-wiki.",
    parameters: Parameters,
    execute: (args: DeepWikiToolArgs) =>
      Effect.gen(function* () {
        const ctx = yield* InstanceState.context
        const doc = buildDeepWiki(ctx.directory, { forceRefresh: args.refresh })
        const emptyMeta: Record<string, unknown> = {}

        switch (args.action) {
          case "overview": {
            const overview = doc.pages.find((p) => p.id === "overview")
            const toc = doc.pages.map((p) => `- \`${p.slug}\`: ${p.title} (${p.fileCount} files)`).join("\n")
            return {
              title: `Deep Wiki Overview (${doc.projectName})`,
              output: `${overview?.markdown ?? ""}\n\n## Available Wiki Pages\n${toc}`,
              metadata: {
                totalFiles: doc.totalFiles,
                totalLines: doc.totalLines,
                pageCount: doc.pages.length,
              } as Record<string, unknown>,
            }
          }
          case "page": {
            const slug = (args.pageSlug ?? "overview").trim().toLowerCase()
            const page =
              doc.pages.find((p) => p.slug.toLowerCase() === slug || p.id.toLowerCase() === slug) ??
              doc.pages.find((p) => p.title.toLowerCase().includes(slug))
            if (!page) {
              return {
                title: `Deep Wiki page not found: ${slug}`,
                output: `No wiki page matched "${slug}". Available slugs:\n${doc.pages.map((p) => `- ${p.slug}`).join("\n")}`,
                metadata: emptyMeta,
              }
            }
            const diagram = page.mermaid ? `\n\n## Architecture Diagram\n\`\`\`mermaid\n${page.mermaid}\n\`\`\`` : ""
            return {
              title: `Deep Wiki: ${page.title}`,
              output: `${page.markdown}${diagram}`,
              metadata: {
                slug: page.slug,
                fileCount: page.fileCount,
                lineCount: page.lineCount,
              } as Record<string, unknown>,
            }
          }
          case "search": {
            const hits = searchDeepWiki(doc, args.query ?? "", 25)
            const body =
              hits.length > 0
                ? hits
                    .map(
                      (h, idx) =>
                        `${idx + 1}. [${h.matchType}] **${h.title}** (page: \`${h.pageId}\`) — ${h.snippet}${h.filePath ? ` (\`${h.filePath}\`)` : ""}`,
                    )
                    .join("\n")
                : `No Deep Wiki matches found for "${args.query ?? ""}".`
            return {
              title: `Deep Wiki search: ${args.query ?? ""}`,
              output: body,
              metadata: { count: hits.length } as Record<string, unknown>,
            }
          }
          case "graph": {
            const nodes = doc.graph.nodes
              .map((n) => `- **${n.label}** (\`${n.category}\`): ${n.fileCount} files, ${n.lineCount} LOC`)
              .join("\n")
            const edges = doc.graph.edges
              .slice(0, 40)
              .map((e) => `- \`${e.source}\` -> \`${e.target}\` (weight ${e.weight})`)
              .join("\n")
            return {
              title: `Deep Wiki Architecture Graph (${doc.graph.nodes.length} nodes)`,
              output: `## Nodes\n${nodes}\n\n## Dependency Edges\n${edges || "(no cross-module edges detected)"}`,
              metadata: { nodes: doc.graph.nodes.length, edges: doc.graph.edges.length } as Record<string, unknown>,
            }
          }
          case "health": {
            const healthPage = doc.pages.find((p) => p.id === "health-pulse")
            return {
              title: `Deep Wiki Health Pulse (${doc.projectName})`,
              output: healthPage?.markdown ?? "Health pulse unavailable.",
              metadata: {
                testFiles: doc.health.testFiles,
                testRatioPercent: doc.health.testRatioPercent,
                todos: doc.health.todos.length,
              } as Record<string, unknown>,
            }
          }
          case "export": {
            const result = exportDeepWikiToDisk(doc)
            return {
              title: `Exported Deep Wiki (${result.files.length} files)`,
              output: `Exported Deep Wiki to \`${result.outputDir}\`:\n${result.files.map((f) => `- \`${f}\``).join("\n")}`,
              metadata: result as Record<string, unknown>,
            }
          }
        }
      }),
  }),
)
