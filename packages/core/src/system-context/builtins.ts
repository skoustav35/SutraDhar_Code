export * as SystemContextBuiltIns from "./builtins"

import { makeLocationNode } from "../effect/app-node"
import { DateTime, Effect, Layer, Schema } from "effect"
import { Location } from "../location"
import { SystemContext } from "./index"
import { InstructionContext } from "../instruction-context"
import { SystemContextRegistry } from "./registry"
import { FSUtil } from "../fs-util"
import { Global } from "../global"
import { formatToolRagIndex } from "../tool/tool-rag"
import { formatMemoryPromptContext } from "../tool/memory-rag"

const WORKFLOW_PROTOCOL = [
  "<sutradhar_workflow_protocol>",
  "For EVERY coding or workspace task (unless operating in pure read-only chat mode without filesystem tools), strictly maintain continuity docs and todos:",
  "1. BOOTSTRAP & CONTEXT READ (FIRST STEP): Immediately check for and read `sutradhar.md`, `implementation.md`, and `progress.md` in the workspace root directory. If any is missing, create it cleanly (`sutradhar.md` for project overview, architecture, key paths, conventions, and commands; `implementation.md` for technical design, module responsibilities, and verification map; `progress.md` for chronological progress logs).",
  "2. PLAN & IMPLEMENTATION DOCS: In Plan Mode, create or update `implementationplan.md` in the workspace root before editing code. As you implement changes, keep `implementation.md` and `sutradhar.md` strictly accurate whenever architecture, tools, or commands change.",
  "3. STRICT TODO & FAULT-MEMORY MAINTENANCE: Maintain an accurate task list via `todowrite` throughout the entire task—create concrete steps up front, mark a step `in_progress` before starting it, and mark it `completed` immediately after verifying it. Whenever you catch your own fault/error or receive a user correction, strictly update Memory & RAG Studio via `memory_record_mistake` (and `memory_record_upgrade` for reusable solutions).",
  "4. POLISHED FINAL PROGRESS LOG (LAST STEP): Before finishing any work, strictly write/update `progress.md` in the workspace root with the date/time, concise summary of work completed, exact files created/modified, verification commands and outcomes, and any remaining follow-ups.",
  "</sutradhar_workflow_protocol>",
].join("\n")

const builtIns = Layer.effectDiscard(
  Effect.gen(function* () {
    const location = yield* Location.Service
    const registry = yield* SystemContextRegistry.Service
    const environment = [
      "<env>",
      `  Working directory: ${location.directory}`,
      `  Workspace root folder: ${location.project.directory}`,
      `  Is directory a git repo: ${location.vcs?.type === "git" ? "yes" : "no"}`,
      `  Platform: ${process.platform}`,
      "</env>",
    ].join("\n")
    const context = SystemContext.combine([
      SystemContext.make({
        key: SystemContext.Key.make("core/environment"),
        codec: Schema.toCodecJson(Schema.String),
        load: Effect.succeed(environment),
        baseline: (environment) =>
          [
            "Here is some useful information about the environment you are running in:",
            environment,
            "",
            formatToolRagIndex(),
            "",
            formatMemoryPromptContext(),
            "",
            WORKFLOW_PROTOCOL,
          ].join("\n"),
        update: (_previous, environment) => ["The environment you are running in is now:", environment].join("\n"),
      }),
      SystemContext.make({
        key: SystemContext.Key.make("core/date"),
        codec: Schema.toCodecJson(Schema.String),
        load: DateTime.nowAsDate.pipe(Effect.map((date) => date.toDateString())),
        baseline: (date) => `Today's date: ${date}`,
        update: (_previous, date) => `Today's date is now: ${date}`,
      }),
    ])

    yield* registry.register({ key: SystemContext.Key.make("core/builtins"), load: Effect.succeed(context) })
  }),
)

export const node = makeLocationNode({
  name: "system-context-builtins",
  layer: builtIns,
  deps: [Location.node, SystemContextRegistry.node, InstructionContext.node, FSUtil.node, Global.node],
})
