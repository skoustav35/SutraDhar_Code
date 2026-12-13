import { Effect, Schema } from "effect"
import {
  runGraphifyMap,
  runPonytailAudit,
  runRaeInspect,
  runVercelDeployCheck,
} from "@sutradhar/core/tool/plugins"
import { InstanceState } from "@/effect/instance-state"
import * as Tool from "./tool"

export const RaeInspectTool = Tool.define(
  "rae_inspect",
  Effect.succeed({
    description:
      "RAE (Reverse Engineer Anything) plugin tool. Inspect a binary, APK, Electron ASAR, JS bundle, archive, or directory for magic bytes, SHA-256, embedded URLs, API routes, and printable strings.",
    parameters: Schema.Struct({
      path: Schema.String,
      extractStrings: Schema.optional(Schema.Boolean),
      maxStrings: Schema.optional(Schema.Number),
    }),
    execute: (args) =>
      Effect.gen(function* () {
        const ctx = yield* InstanceState.context
        const output = runRaeInspect(ctx.directory, args.path, args.extractStrings ?? true, args.maxStrings ?? 60)
        return { title: `RAE inspect ${args.path}`, output, metadata: {} }
      }),
  }),
)

export const GraphifyMapTool = Tool.define(
  "graphify_map",
  Effect.succeed({
    description:
      "Graphify plugin tool. Build a compressed AST/import knowledge graph for a directory and write graphify-out/graph.json + GRAPH_REPORT.md.",
    parameters: Schema.Struct({
      directory: Schema.optional(Schema.String),
      writeOutput: Schema.optional(Schema.Boolean),
      maxFiles: Schema.optional(Schema.Number),
    }),
    execute: (args) =>
      Effect.gen(function* () {
        const ctx = yield* InstanceState.context
        const output = runGraphifyMap(ctx.directory, args.directory ?? ".", args.writeOutput ?? true, args.maxFiles ?? 250)
        return { title: `Graphify map ${args.directory ?? "."}`, output, metadata: {} }
      }),
  }),
)

export const PonytailAuditTool = Tool.define(
  "ponytail_audit",
  Effect.succeed({
    description:
      "Ponytail plugin tool. Run a ruthless YAGNI & anti-bloat audit on the workspace or target directory.",
    parameters: Schema.Struct({
      path: Schema.optional(Schema.String),
    }),
    execute: (args) =>
      Effect.gen(function* () {
        const ctx = yield* InstanceState.context
        const output = runPonytailAudit(ctx.directory, args.path)
        return { title: `Ponytail audit ${args.path ?? "."}`, output, metadata: {} }
      }),
  }),
)

export const VercelDeployCheckTool = Tool.define(
  "vercel_deploy_check",
  Effect.succeed({
    description:
      "Deploy-to-Vercel skill tool. Check package.json build scripts, framework, .vercel/project.json linkage, vercel.json, and Vercel CLI availability.",
    parameters: Schema.Struct({
      directory: Schema.optional(Schema.String),
    }),
    execute: (args) =>
      Effect.gen(function* () {
        const ctx = yield* InstanceState.context
        const output = runVercelDeployCheck(ctx.directory, args.directory ?? ".")
        return { title: `Vercel preflight ${args.directory ?? "."}`, output, metadata: {} }
      }),
  }),
)
