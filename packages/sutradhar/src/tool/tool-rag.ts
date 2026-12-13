import { Effect, Schema } from "effect"
import { formatToolRagResults, searchToolRag } from "@sutradhar/core/tool/tool-rag"
import * as Tool from "./tool"

export const ToolSearchTool = Tool.define(
  "tool_search",
  Effect.succeed({
    description:
      "RAG tool retriever across all enabled built-in and plugin tools (sutradhar-browser, rae, graphify, ponytail, deploy-to-vercel, core). Returns matching tool names, descriptions, and argument schemas.",
    parameters: Schema.Struct({
      query: Schema.String,
      plugin: Schema.optional(Schema.String),
      topK: Schema.optional(Schema.Number),
    }),
    execute: (args) =>
      Effect.succeed({
        title: `Tool RAG: ${args.query}`,
        output: formatToolRagResults(args.query, searchToolRag(args.query, args.plugin, args.topK ?? 8)),
        metadata: {},
      }),
  }),
)
