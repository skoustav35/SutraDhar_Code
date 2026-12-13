import { Effect, Schema } from "effect"
import {
  observeUser,
  readCrossChatSession,
  recallMemory,
  recordMistake,
  recordUpgrade,
  searchCrossChatRag,
} from "@sutradhar/core/tool/memory-rag"
import * as Tool from "./tool"

function run<T>(title: string, fn: () => T) {
  return Effect.try({
    try: fn,
    catch: (error) => new Error(error instanceof Error ? error.message : String(error)),
  }).pipe(
    Effect.map((data) => ({
      title,
      output: JSON.stringify(data, null, 2),
      metadata: {},
    })),
  )
}

export const ChatRagSearchTool = Tool.define(
  "chat_rag_search",
  Effect.succeed({
    description:
      "RAG search across earlier messages in the CURRENT chat (pass sessionId) AND ALL previous Sutradhar chats (Agent, IDE, and Chat sessions) to recall prior decisions, preferences, project context, or earlier turns.",
    parameters: Schema.Struct({
      query: Schema.String,
      sessionId: Schema.optional(Schema.String),
      directory: Schema.optional(Schema.String),
      excludeSessionId: Schema.optional(Schema.String),
      limit: Schema.optional(Schema.Number),
    }),
    execute: (args) => run(`Search chats: "${args.query}"`, () => searchCrossChatRag(args)),
  }),
)

export const ChatRagReadTool = Tool.define(
  "chat_rag_read",
  Effect.succeed({
    description:
      "Read the chronological transcript of the current chat or any past chat session (discovered via chat_rag_search) with optional offset/maxMessages pagination to retrieve earlier messages via RAG.",
    parameters: Schema.Struct({
      sessionId: Schema.String,
      maxMessages: Schema.optional(Schema.Number),
      offset: Schema.optional(Schema.Number),
    }),
    execute: (args) => run(`Read chat ${args.sessionId}`, () => readCrossChatSession(args)),
  }),
)

export const MemoryObserveUserTool = Tool.define(
  "memory_observe_user",
  Effect.succeed({
    description:
      "Record or update a durable local observation about the user (preferences, workflow, tech stack, design taste, recurring projects, communication style) so you personalize and improve over time.",
    parameters: Schema.Struct({
      fact: Schema.String,
      category: Schema.optional(
        Schema.Literals(["preference", "workflow", "tech_stack", "design_taste", "project", "communication", "general"]),
      ),
      confidence: Schema.optional(Schema.Literals(["low", "medium", "high"])),
      tags: Schema.optional(Schema.Array(Schema.String)),
    }),
    execute: (args) => run(`Observe user [${args.category || "general"}]`, () => observeUser(args)),
  }),
)

export const MemoryRecordMistakeTool = Tool.define(
  "memory_record_mistake",
  Effect.succeed({
    description:
      "Mark an agent mistake with its root cause, correction, and a permanent rule to follow so you never repeat it and continuously upgrade your reliability.",
    parameters: Schema.Struct({
      mistake: Schema.String,
      rootCause: Schema.String,
      correction: Schema.String,
      ruleToFollow: Schema.String,
      severity: Schema.optional(Schema.Literals(["low", "medium", "high", "critical"])),
      tags: Schema.optional(Schema.Array(Schema.String)),
    }),
    execute: (args) => run(`Log mistake rule [${args.severity || "high"}]`, () => recordMistake(args)),
  }),
)

export const MemoryRecordUpgradeTool = Tool.define(
  "memory_record_upgrade",
  Effect.succeed({
    description:
      "Log a self-upgrade, refined engineering playbook, or newly discovered optimization so you apply it automatically in future chats.",
    parameters: Schema.Struct({
      title: Schema.String,
      lesson: Schema.String,
      whenToApply: Schema.String,
      tags: Schema.optional(Schema.Array(Schema.String)),
    }),
    execute: (args) => run(`Self-upgrade: ${args.title}`, () => recordUpgrade(args)),
  }),
)

export const MemoryRecallTool = Tool.define(
  "memory_recall",
  Effect.succeed({
    description:
      "Search, list, summarize, or delete entries in your local self-improving memory store (user observations, logged mistake rules, and self-upgrades).",
    parameters: Schema.Struct({
      action: Schema.optional(Schema.Literals(["search", "list", "delete", "summary"])),
      query: Schema.optional(Schema.String),
      kind: Schema.optional(Schema.Literals(["all", "observation", "mistake", "upgrade"])),
      id: Schema.optional(Schema.String),
      limit: Schema.optional(Schema.Number),
    }),
    execute: (args) => run(`Recall memory (${args.action || (args.query ? "search" : "summary")})`, () => recallMemory(args)),
  }),
)
