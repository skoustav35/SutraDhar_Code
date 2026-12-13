import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/unstable/httpapi"
import { Authorization } from "../middleware/authorization"
import { InstanceContextMiddleware } from "../middleware/instance-context"
import {
  WorkspaceRoutingMiddleware,
  WorkspaceRoutingQuery,
  WorkspaceRoutingQueryFields,
} from "../middleware/workspace-routing"
import { described } from "./metadata"

export const StudioWikiQuery = Schema.Struct({
  ...WorkspaceRoutingQueryFields,
  refresh: Schema.optional(Schema.Literals(["true", "false"])),
})

export const StudioWikiSearchQuery = Schema.Struct({
  ...WorkspaceRoutingQueryFields,
  q: Schema.String,
})

export const StudioPouchStatusQuery = Schema.Struct({
  ...WorkspaceRoutingQueryFields,
  sessionID: Schema.optional(Schema.String),
})

export const StudioPouchConfigPayload = Schema.Struct({
  enabled: Schema.optional(Schema.Boolean),
  mode: Schema.optional(Schema.Literals(["pouch_25_30", "custom", "bypass"])),
  minTps: Schema.optional(Schema.Number),
  maxTps: Schema.optional(Schema.Number),
  targetTps: Schema.optional(Schema.Number),
  charsPerToken: Schema.optional(Schema.Number),
  strictTurnBarrier: Schema.optional(Schema.Boolean),
})

export const StudioPaths = {
  wiki: "/studio/wiki",
  wikiSearch: "/studio/wiki/search",
  wikiExport: "/studio/wiki/export",
  pouchStatus: "/studio/pouch/status",
  pouchConfig: "/studio/pouch/config",
  syncCatalog: "/studio/sync-catalog",
  whatsNew: "/studio/whats-new",
} as const

export const StudioApi = HttpApi.make("studio").add(
  HttpApiGroup.make("studio")
    .add(
      HttpApiEndpoint.get("wiki", StudioPaths.wiki, {
        query: StudioWikiQuery,
        success: described(Schema.Unknown, "Deep Wiki workspace document"),
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "studio.wiki",
          summary: "Get Deep Wiki",
          description:
            "Build or retrieve the Deep Wiki architecture index, module pages, dependency graph, API surface, and codebase health pulse for the active workspace.",
        }),
      ),
      HttpApiEndpoint.get("wikiSearch", StudioPaths.wikiSearch, {
        query: StudioWikiSearchQuery,
        success: described(Schema.Unknown, "Deep Wiki search hits"),
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "studio.wiki.search",
          summary: "Search Deep Wiki",
          description: "Search across Deep Wiki pages, exported symbols, files, API routes, and TODO markers.",
        }),
      ),
      HttpApiEndpoint.post("wikiExport", StudioPaths.wikiExport, {
        query: WorkspaceRoutingQuery,
        success: described(Schema.Unknown, "Exported Deep Wiki files"),
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "studio.wiki.export",
          summary: "Export Deep Wiki",
          description: "Export the full Deep Wiki documentation set as Markdown files into .sutradhar/deep-wiki.",
        }),
      ),
      HttpApiEndpoint.get("pouchStatus", StudioPaths.pouchStatus, {
        query: StudioPouchStatusQuery,
        success: described(Schema.Unknown, "Virtual Streaming Middleman pouch telemetry"),
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "studio.pouch.status",
          summary: "Virtual Pouch status",
          description: "Retrieve live telemetry and configuration for the 25-30 TPS Virtual Streaming Middleman pouch.",
        }),
      ),
      HttpApiEndpoint.post("pouchConfig", StudioPaths.pouchConfig, {
        query: WorkspaceRoutingQuery,
        payload: StudioPouchConfigPayload,
        success: described(Schema.Unknown, "Updated Virtual Pouch configuration"),
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "studio.pouch.config",
          summary: "Update Virtual Pouch config",
          description: "Configure the Virtual Streaming Middleman pouch pacing band and mode.",
        }),
      ),
      HttpApiEndpoint.post("syncCatalog", StudioPaths.syncCatalog, {
        query: WorkspaceRoutingQuery,
        success: described(Schema.Unknown, "Synchronized curated models and gateway configuration"),
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "studio.syncCatalog",
          summary: "Sync Models & API",
          description:
            "Force-refresh the curated models, display names, and gateway configuration and reset cached provider SDKs.",
        }),
      ),
      HttpApiEndpoint.get("whatsNew", StudioPaths.whatsNew, {
        query: Schema.Struct({
          directory: Schema.optional(Schema.String),
          workspace: Schema.optional(Schema.String),
          currentVersion: Schema.optional(Schema.String),
          force: Schema.optional(Schema.Literals(["true", "false"])),
        }),
        success: described(Schema.Unknown, "Sanitized release notes and What's New history"),
      }).annotateMerge(
        OpenApi.annotations({
          identifier: "studio.whatsNew",
          summary: "What's New & Release Notes",
          description: "Fetch published release notes and update highlights without exposing upstream URLs.",
        }),
      ),
    )
    .middleware(InstanceContextMiddleware)
    .middleware(WorkspaceRoutingMiddleware)
    .middleware(Authorization),
)
