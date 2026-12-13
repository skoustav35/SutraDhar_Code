import { PermissionV1 } from "@sutradhar/core/v1/permission"
import { Effect, Schema } from "effect"
import { SessionV1 } from "@sutradhar/core/v1/session"
import type { JSONSchema7 } from "@ai-sdk/provider"
import type { MessageV2 } from "../session/message-v2"
import type { Permission } from "../permission"
import type { SessionID, MessageID } from "../session/schema"
import * as Truncate from "./truncate"
import { Agent } from "@/agent/agent"

interface Metadata {
  [key: string]: any
}

// TODO: remove this hack
export type DynamicDescription = (agent: Agent.Info) => Effect.Effect<string>

/**
 * Raised when the LLM calls a tool with arguments that fail the parameter
 * schema. This is the canonical "rewrite the input" tool error: the typed
 * error class makes it matchable upstream, and its `message` getter produces
 * the model-facing prose that the AI SDK feeds back as the tool result.
 */
export class InvalidArgumentsError extends Schema.TaggedErrorClass<InvalidArgumentsError>()(
  "ToolInvalidArgumentsError",
  {
    tool: Schema.String,
    detail: Schema.String,
  },
) {
  override get message() {
    return `The ${this.tool} tool was called with invalid arguments: ${this.detail}.\nPlease rewrite the input so it satisfies the expected schema.`
  }
}

export type Context<M extends Metadata = Metadata> = {
  sessionID: SessionID
  messageID: MessageID
  agent: string
  abort: AbortSignal
  callID?: string
  extra?: { [key: string]: unknown }
  messages: SessionV1.WithParts[]
  metadata(input: { title?: string; metadata?: M }): Effect.Effect<void>
  ask(input: Omit<PermissionV1.Request, "id" | "sessionID" | "tool">): Effect.Effect<void>
}

export interface ExecuteResult<M extends Metadata = Metadata> {
  title: string
  metadata: M
  output: string
  attachments?: Omit<SessionV1.FilePart, "id" | "sessionID" | "messageID">[]
}

export interface Def<
  Parameters extends Schema.Decoder<unknown> = Schema.Decoder<unknown>,
  M extends Metadata = Metadata,
> {
  id: string
  description: string
  parameters: Parameters
  jsonSchema?: JSONSchema7
  execute(args: Schema.Schema.Type<Parameters>, ctx: Context): Effect.Effect<ExecuteResult<M>>
  formatValidationError?(error: unknown): string
}
export type DefWithoutID<
  Parameters extends Schema.Decoder<unknown> = Schema.Decoder<unknown>,
  M extends Metadata = Metadata,
> = Omit<Def<Parameters, M>, "id">

export interface Info<
  Parameters extends Schema.Decoder<unknown> = Schema.Decoder<unknown>,
  M extends Metadata = Metadata,
> {
  id: string
  init: () => Effect.Effect<DefWithoutID<Parameters, M>>
}

type Init<Parameters extends Schema.Decoder<unknown>, M extends Metadata> =
  | DefWithoutID<Parameters, M>
  | (() => Effect.Effect<DefWithoutID<Parameters, M>>)

export type InferParameters<T> =
  T extends Info<infer P, any>
    ? Schema.Schema.Type<P>
    : T extends Effect.Effect<Info<infer P, any>, any, any>
      ? Schema.Schema.Type<P>
      : never
export type InferMetadata<T> =
  T extends Info<any, infer M> ? M : T extends Effect.Effect<Info<any, infer M>, any, any> ? M : never

export type InferDef<T> =
  T extends Info<infer P, infer M>
    ? Def<P, M>
    : T extends Effect.Effect<Info<infer P, infer M>, any, any>
      ? Def<P, M>
      : never

function stripNullValues(input: unknown): unknown {
  if (Array.isArray(input)) {
    return input.map((item) => stripNullValues(item))
  }
  if (!input || typeof input !== "object") return input
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (value === null || value === undefined) continue
    out[key] = stripNullValues(value)
  }
  return out
}

function coerceNonNegativeInt(value: unknown): unknown {
  if (typeof value === "number") return value
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (/^\d+$/.test(trimmed)) return Number(trimmed)
  }
  return value
}

function coerceBoolean(value: unknown): unknown {
  if (typeof value === "boolean") return value
  if (value === "true") return true
  if (value === "false") return false
  return value
}

function pickAlias(record: Record<string, unknown>, target: string, aliases: readonly string[]) {
  if (record[target] !== undefined) return
  for (const alias of aliases) {
    if (record[alias] !== undefined) {
      record[target] = record[alias]
      delete record[alias]
      return
    }
  }
}

function normalizeEditOp(op: unknown): unknown {
  if (!op || typeof op !== "object" || Array.isArray(op)) return op
  const rec: Record<string, unknown> = { ...(op as Record<string, unknown>) }
  pickAlias(rec, "oldString", ["old_string", "oldText", "old_text", "search", "find"])
  pickAlias(rec, "newString", ["new_string", "newText", "new_text", "replace", "replacement"])
  pickAlias(rec, "replaceAll", ["replace_all", "global", "all"])
  if (rec.replaceAll !== undefined) rec.replaceAll = coerceBoolean(rec.replaceAll)
  return rec
}

export function normalizeToolArgs(id: string, rawArgs: unknown): unknown {
  let parsed: unknown = rawArgs
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed)
    } catch {
      return rawArgs
    }
  }
  const clean = stripNullValues(parsed)
  if (!clean || typeof clean !== "object" || Array.isArray(clean)) return clean
  const rec = { ...(clean as Record<string, unknown>) }

  if (id === "read") {
    pickAlias(rec, "filePath", ["file_path", "filepath", "path"])
    pickAlias(rec, "offset", ["startLine", "start_line", "from", "start"])
    pickAlias(rec, "endLine", ["end_line", "to", "end"])
    pickAlias(rec, "limit", ["maxLines", "max_lines", "count"])
    for (const key of ["offset", "limit", "endLine", "tail"] as const) {
      if (rec[key] !== undefined) rec[key] = coerceNonNegativeInt(rec[key])
    }
    if (rec.tail !== undefined && (rec.offset === 0 || rec.offset === 1)) {
      delete rec.offset
    }
    if (rec.limit === 0) {
      delete rec.limit
    }
    return rec
  }

  if (id === "write") {
    pickAlias(rec, "filePath", ["file_path", "filepath", "path"])
    pickAlias(rec, "content", ["contents", "text", "code", "body"])
    return rec
  }

  if (id === "edit") {
    pickAlias(rec, "filePath", ["file_path", "filepath", "path"])
    pickAlias(rec, "oldString", ["old_string", "oldText", "old_text", "search", "find"])
    pickAlias(rec, "newString", ["new_string", "newText", "new_text", "replace", "replacement"])
    pickAlias(rec, "replaceAll", ["replace_all", "global", "all"])
    if (rec.replaceAll !== undefined) rec.replaceAll = coerceBoolean(rec.replaceAll)
    if (Array.isArray(rec.edits)) {
      const normalizedEdits = rec.edits.map(normalizeEditOp)
      if (normalizedEdits.length === 0 && (rec.oldString !== undefined || rec.newString !== undefined)) {
        delete rec.edits
      } else {
        rec.edits = normalizedEdits
      }
    }
    return rec
  }

  return rec
}

function wrap<Parameters extends Schema.Decoder<unknown>, Result extends Metadata>(
  id: string,
  init: Init<Parameters, Result>,
  truncate: Truncate.Interface,
  agents: Agent.Interface,
) {
  return () =>
    Effect.gen(function* () {
      const toolInfo = typeof init === "function" ? { ...(yield* init()) } : { ...init }
      // Compile the parser closure once per tool init; `decodeUnknownEffect`
      // allocates a new closure per call, so hoisting avoids re-closing it for
      // every LLM tool invocation.
      const decode = Schema.decodeUnknownEffect(toolInfo.parameters)
      const execute = toolInfo.execute
      toolInfo.execute = (args, ctx) => {
        const attrs = {
          "tool.name": id,
          "session.id": ctx.sessionID,
          "message.id": ctx.messageID,
          ...(ctx.callID ? { "tool.call_id": ctx.callID } : {}),
        }
        return Effect.gen(function* () {
          const normalizedArgs = normalizeToolArgs(id, args)
          const decoded = yield* decode(normalizedArgs).pipe(
            Effect.mapError(
              (error) =>
                new InvalidArgumentsError({
                  tool: id,
                  detail: toolInfo.formatValidationError ? toolInfo.formatValidationError(error) : String(error),
                }),
            ),
          )
          const result = yield* execute(decoded as Schema.Schema.Type<Parameters>, ctx)
          if (result.metadata.truncated !== undefined) {
            return result
          }
          const agent = yield* agents.get(ctx.agent)
          const truncated = yield* truncate.output(result.output, {}, agent)
          return {
            ...result,
            output: truncated.content,
            metadata: {
              ...result.metadata,
              truncated: truncated.truncated,
              ...(truncated.truncated && { outputPath: truncated.outputPath }),
            },
          }
        }).pipe(Effect.orDie, Effect.withSpan("Tool.execute", { attributes: attrs }))
      }
      return toolInfo
    })
}

export function define<
  Parameters extends Schema.Decoder<unknown>,
  Result extends Metadata,
  R,
  ID extends string = string,
>(
  id: ID,
  init: Effect.Effect<Init<Parameters, Result>, never, R>,
): Effect.Effect<Info<Parameters, Result>, never, R | Truncate.Service | Agent.Service> & { id: ID } {
  return Object.assign(
    Effect.gen(function* () {
      const resolved = yield* init
      const truncate = yield* Truncate.Service
      const agents = yield* Agent.Service
      return { id, init: wrap(id, resolved, truncate, agents) }
    }),
    { id },
  )
}

export function init<P extends Schema.Decoder<unknown>, M extends Metadata>(
  info: Info<P, M>,
): Effect.Effect<Def<P, M>> {
  return Effect.gen(function* () {
    const init = yield* info.init()
    return {
      ...init,
      id: info.id,
    }
  })
}

export * as Tool from "./tool"
