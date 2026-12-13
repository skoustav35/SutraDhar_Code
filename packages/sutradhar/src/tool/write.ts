import { Schema } from "effect"
import * as path from "path"
import { Effect } from "effect"
import * as Tool from "./tool"
import { LSP } from "@/lsp/lsp"
import DESCRIPTION from "./write.txt"
import { EventV2Bridge } from "@/event-v2-bridge"
import { FileSystem } from "@sutradhar/core/filesystem"
import { Watcher } from "@sutradhar/core/filesystem/watcher"
import { Format } from "../format"
import { FSUtil } from "@sutradhar/core/fs-util"
import { InstanceState } from "@/effect/instance-state"
import { assertExternalDirectoryEffect } from "./external-directory"
import * as Bom from "@/util/bom"
import { buildFileDiffStats, collectProjectDiagnostics, FileState, lockFile } from "./file-state"

export const Parameters = Schema.Struct({
  content: Schema.String.annotate({ description: "The content to write to the file" }),
  filePath: Schema.String.annotate({
    description: "The absolute path to the file to write (must be absolute, not relative)",
  }),
})

export const WriteTool = Tool.define(
  "write",
  Effect.gen(function* () {
    const lsp = yield* LSP.Service
    const fs = yield* FSUtil.Service
    const events = yield* EventV2Bridge.Service
    const format = yield* Format.Service

    return {
      description: DESCRIPTION,
      parameters: Parameters,
      execute: (params: { content: string; filePath: string }, ctx: Tool.Context) =>
        Effect.gen(function* () {
          const instance = yield* InstanceState.context
          const filepath = path.isAbsolute(params.filePath)
            ? params.filePath
            : path.join(instance.directory, params.filePath)
          yield* assertExternalDirectoryEffect(ctx, filepath)

          let exists = false
          let diff = ""
          let contentOld = ""
          let contentNew = ""
          let filediff = buildFileDiffStats(filepath, "", "", "added").filediff

          yield* lockFile(filepath).withPermits(1)(
            Effect.gen(function* () {
              const stat = yield* fs.stat(filepath).pipe(Effect.catch(() => Effect.succeed(undefined)))
              if (stat?.type === "Directory") {
                return yield* Effect.fail(new Error(`Path is a directory, not a file: ${filepath}`))
              }
              exists = Boolean(stat)

              const source = exists ? yield* Bom.readFile(fs, filepath) : { bom: false, text: "" }
              const next = Bom.split(params.content)
              const desiredBom = source.bom || next.bom
              contentOld = source.text
              contentNew = next.text

              const initialDiff = buildFileDiffStats(
                filepath,
                contentOld,
                contentNew,
                exists ? "modified" : "added",
              )
              diff = initialDiff.diff
              filediff = initialDiff.filediff

              yield* ctx.ask({
                permission: "edit",
                patterns: [path.relative(instance.worktree, filepath)],
                always: ["*"],
                metadata: {
                  filepath,
                  diff,
                },
              })

              yield* fs.writeWithDirs(filepath, Bom.join(contentNew, desiredBom))
              if (yield* format.file(filepath)) {
                contentNew = yield* Bom.syncFile(fs, filepath, desiredBom)
              }

              const finalDiff = buildFileDiffStats(
                filepath,
                contentOld,
                contentNew,
                exists ? "modified" : "added",
              )
              diff = finalDiff.diff
              filediff = finalDiff.filediff

              const afterStat = yield* fs.stat(filepath).pipe(Effect.catch(() => Effect.succeed(undefined)))
              FileState.record(ctx.sessionID, filepath, afterStat, contentNew)

              yield* events.publish(FileSystem.Event.Edited, { file: filepath })
              yield* events.publish(Watcher.Event.Updated, {
                file: filepath,
                event: exists ? "change" : "add",
              })
            }).pipe(Effect.orDie),
          )

          yield* ctx.metadata({
            metadata: {
              diagnostics: {},
              filepath,
              exists,
              diff,
              filediff,
            },
          })

          const lineCount = contentNew.length === 0 ? 0 : contentNew.replaceAll("\r\n", "\n").split("\n").length
          const byteCount = Buffer.byteLength(contentNew, "utf-8")
          const actionLabel = exists ? "overwrote" : "created"
          let output = `Wrote file successfully. (${actionLabel}, ${lineCount} lines, ${byteCount} bytes, +${filediff.additions}/-${filediff.deletions})`

          const { diagnostics, report } = yield* collectProjectDiagnostics(lsp, filepath, true)
          if (report) output += report

          return {
            title: path.relative(instance.worktree, filepath),
            metadata: {
              diagnostics,
              filepath,
              exists,
              diff,
              filediff,
              bytes: byteCount,
              lines: lineCount,
            },
            output,
          }
        }).pipe(Effect.orDie),
    }
  }),
)
