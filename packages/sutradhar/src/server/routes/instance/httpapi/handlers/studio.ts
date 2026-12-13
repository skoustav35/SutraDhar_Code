import * as InstanceState from "@/effect/instance-state"
import { Auth } from "@/auth"
import { isOfflineTestBypass, resolveSutradharUserEntitlement } from "@/auth/sutradhar-session"
import { emitGlobalDisposed } from "@/server/global-lifecycle"
import {
  FREE_ENFORCED_POUCH_CONFIG,
  getVirtualPouchSnapshot,
  updateVirtualPouchConfig,
  type VirtualPouchConfig,
} from "@/session/virtual-stream-middleman"
import { buildDeepWiki, exportDeepWikiToDisk, searchDeepWiki } from "@/wiki/deep-wiki"
import { ModelsDev } from "@sutradhar/core/models-dev"
import {
  fetchAdminCatalogState,
  fetchAdminReleaseNotes,
  invalidateAdminCatalogCache,
  resolveAdminModelDisplayName,
} from "@sutradhar/core/plugin/provider/sutradhar"
import { InstallationVersion } from "@sutradhar/core/installation/version"
import { Effect, Option } from "effect"
import { HttpApiBuilder } from "effect/unstable/httpapi"
import { getAppUpdateRequired } from "@sutradhar/core/update-gate"
import { InstanceHttpApi } from "../api"

export const studioHandlers = HttpApiBuilder.group(InstanceHttpApi, "studio", (handlers) =>
  Effect.gen(function* () {
    const modelsDev = yield* Effect.serviceOption(ModelsDev.Service)
    const authService = yield* Effect.serviceOption(Auth.Service)

    const wiki = Effect.fn("StudioHttpApi.wiki")(function* (ctx: { query: { refresh?: "true" | "false" } }) {
      const directory = (yield* InstanceState.context).directory
      return yield* Effect.sync(() =>
        buildDeepWiki(directory, { forceRefresh: ctx.query.refresh === "true" }),
      )
    })

    const wikiSearch = Effect.fn("StudioHttpApi.wikiSearch")(function* (ctx: { query: { q: string } }) {
      const directory = (yield* InstanceState.context).directory
      return yield* Effect.sync(() => {
        const doc = buildDeepWiki(directory)
        return {
          query: ctx.query.q,
          hits: searchDeepWiki(doc, ctx.query.q, 32),
        }
      })
    })

    const wikiExport = Effect.fn("StudioHttpApi.wikiExport")(function* () {
      const directory = (yield* InstanceState.context).directory
      return yield* Effect.sync(() => {
        const doc = buildDeepWiki(directory)
        return exportDeepWikiToDisk(doc)
      })
    })

    const pouchStatus = Effect.fn("StudioHttpApi.pouchStatus")(function* (ctx: {
      query: { sessionID?: string }
    }) {
      return yield* Effect.sync(() => getVirtualPouchSnapshot(ctx.query.sessionID))
    })

    const pouchConfig = Effect.fn("StudioHttpApi.pouchConfig")(function* (ctx: {
      payload: Partial<VirtualPouchConfig>
    }) {
      if (!isOfflineTestBypass() && Option.isSome(authService)) {
        const entitlement = yield* resolveSutradharUserEntitlement(authService.value)
        const sub = entitlement.subscription
        const isPro = Boolean(
          sub &&
            (sub.status === "active" || sub.status === "trialing") &&
            (sub.plan === "pro" || sub.plan === "enterprise"),
        )
        if (!isPro) {
          // Free users cannot disable or reconfigure the Virtual Pouch — always keep steady slow pacing locked.
          const locked = updateVirtualPouchConfig(FREE_ENFORCED_POUCH_CONFIG)
          return { ...locked, lockedForFree: true }
        }
      }
      return yield* Effect.sync(() => updateVirtualPouchConfig(ctx.payload))
    })

    const syncCatalog = Effect.fn("StudioHttpApi.syncCatalog")(function* () {
      if (getAppUpdateRequired().required) {
        return {
          ok: false,
          providerName: "Sutradhar",
          apiKeyConfigured: false,
          modelCount: 0,
          models: [],
          syncedAt: Date.now(),
        }
      }
      invalidateAdminCatalogCache()
      const live = yield* Effect.promise(() => fetchAdminCatalogState(true).catch(() => undefined))
      if (Option.isSome(modelsDev)) {
        yield* modelsDev.value.refresh(true)
      }
      yield* emitGlobalDisposed
      const models = (live?.models ?? []).map((m) => ({
        id: m.id,
        name: resolveAdminModelDisplayName(m),
        tier: m.tier ?? "free",
        sortOrder: m.sortOrder ?? 999,
      }))
      return {
        ok: Boolean(live),
        providerName: live?.providerName ?? "Sutradhar",
        apiKeyConfigured: live?.apiKeyConfigured ?? false,
        modelCount: models.length,
        models,
        syncedAt: Date.now(),
      }
    })

    const parseVersionTokens = (version: string): number[] => {
      const cleaned = version.trim().replace(/^v/i, "").split(/[-+]/)[0] ?? ""
      const tokens = cleaned
        .split(".")
        .map((part) => Number.parseInt(part.replace(/[^0-9]/g, ""), 10))
        .filter((num) => !Number.isNaN(num))
      return tokens.length > 0 ? tokens : [0]
    }

    const compareReleaseVersions = (left: string, right: string): number => {
      const a = parseVersionTokens(left)
      const b = parseVersionTokens(right)
      const len = Math.max(a.length, b.length)
      for (let i = 0; i < len; i++) {
        const av = a[i] ?? 0
        const bv = b[i] ?? 0
        if (av < bv) return -1
        if (av > bv) return 1
      }
      return 0
    }

    const whatsNew = Effect.fn("StudioHttpApi.whatsNew")(function* (ctx: {
      query: { currentVersion?: string; force?: "true" | "false" }
    }) {
      const release = yield* Effect.promise(() =>
        fetchAdminReleaseNotes(ctx.query.force === "true").catch(() => undefined),
      )
      const currentVersion = (ctx.query.currentVersion || InstallationVersion || "1.0.0").trim()
      const latestVersion = release?.version ?? currentVersion
      return {
        ok: Boolean(release),
        currentVersion,
        latestVersion,
        hasUpdate: compareReleaseVersions(currentVersion, latestVersion) < 0,
        latestTitle: release?.title ?? "",
        latestNotes: release?.releaseNotes ?? "",
        updatedAt: release?.updatedAt ?? 0,
        mandatory: release?.mandatory ?? false,
        entries: release?.entries ?? [],
        fetchedAt: Date.now(),
      }
    })

    return handlers
      .handle("wiki", wiki)
      .handle("wikiSearch", wikiSearch)
      .handle("wikiExport", wikiExport)
      .handle("pouchStatus", pouchStatus)
      .handle("pouchConfig", pouchConfig)
      .handle("syncCatalog", syncCatalog)
      .handle("whatsNew", whatsNew)
  }),
)
