import { readFile, writeFile, mkdir } from "fs/promises"
import path from "path"
import { Duration, Effect, Schedule, Semaphore } from "effect"
import type { Scope } from "effect"
import { define } from "@sutradhar/plugin/v2/effect/plugin"
import { Global } from "../../global"
import { Integration } from "../../integration"
import { ModelV2 } from "../../model"
import { ProviderV2 } from "../../provider"
import { getAppUpdateRequired } from "../../update-gate"
import { applyRemoteProPlatformConfig, resolveModelTier, type RemoteProPlatformConfig } from "../../harness"

const DEFAULT_ADMIN_URL = "https://sutradhar-admin.vercel.app"
const LOCAL_ADMIN_URL = "http://127.0.0.1:3099"
const SUTRADHAR_INTEGRATION_ID = Integration.ID.make("sutradhar")

export interface AdminCuratedModel {
  readonly id: string
  readonly bgModelId?: string
  readonly enabled?: boolean
  readonly tier?: "free" | "pro"
  readonly harness?: "free" | "pro"
  readonly category?: string
  readonly badge?: string
  readonly sortOrder?: number
  readonly disguisedName?: string
  readonly displayName?: string
  readonly name?: string
  readonly disguisedDescription?: string
  readonly systemPrompt?: string
  readonly instructions?: string
  readonly upstreamName?: string
  readonly upstreamFamily?: string
  readonly upstreamContext?: number
  readonly upstreamOutput?: number
  readonly maxInputTokens?: number
  readonly maxOutputTokens?: number
  readonly maxTokensPerTurn?: number
  readonly creditCost?: number
  readonly fastMode?: boolean
  readonly reasoning?: boolean
  readonly toolCall?: boolean
  readonly attachment?: boolean
  readonly updatedAt?: number
}

export interface AdminModelsPayload {
  readonly version: number
  readonly catalogHash?: string
  readonly providerName: string
  readonly proxyUrl: string
  readonly gatewayBaseUrl?: string
  readonly apiKeyConfigured?: boolean
  readonly gatewayKeyPreview?: string
  readonly models: readonly AdminCuratedModel[]
  readonly proConfig?: RemoteProPlatformConfig
}

export interface AdminReleaseHistoryEntry {
  readonly version: string
  readonly title?: string
  readonly notes: string
  readonly publishedAt: number
  readonly mandatory?: boolean
}

export interface AdminReleaseNotesPayload {
  readonly version: string
  readonly title?: string
  readonly releaseNotes: string
  readonly updatedAt: number
  readonly mandatory?: boolean
  readonly entries: readonly AdminReleaseHistoryEntry[]
}

export function resolveAdminModelDisplayName(
  item: Pick<AdminCuratedModel, "id" | "disguisedName" | "displayName" | "name" | "upstreamName">,
): string {
  const disguised = typeof item.disguisedName === "string" ? item.disguisedName.trim() : ""
  if (disguised) return disguised
  const display = typeof item.displayName === "string" ? item.displayName.trim() : ""
  if (display) return display
  const explicit = typeof item.name === "string" ? item.name.trim() : ""
  if (explicit) return explicit
  const upstream = typeof item.upstreamName === "string" ? item.upstreamName.trim() : ""
  if (upstream) return upstream
  return item.id
}

export function sortAdminModels<T extends AdminCuratedModel>(models: readonly T[]): T[] {
  return [...models].sort(
    (a, b) =>
      (a.sortOrder ?? 999) - (b.sortOrder ?? 999) ||
      resolveAdminModelDisplayName(a).localeCompare(resolveAdminModelDisplayName(b)),
  )
}

export function normalizeAdminCatalogPayload(
  data: {
    version?: number
    catalogHash?: string
    models?: readonly AdminCuratedModel[]
    settings?: { providerName?: string; gatewayBaseUrl?: string; gatewayKeyConfigured?: boolean; gatewayKeyPreview?: string }
    proConfig?: RemoteProPlatformConfig
    gateway?: { providerName?: string; proxyUrl?: string; baseUrl?: string; apiKeyConfigured?: boolean }
    discovery?: { proxyUrl?: string; gatewayBaseUrl?: string }
    providerName?: string
    proxyUrl?: string
    gatewayBaseUrl?: string
    apiKeyConfigured?: boolean
    gatewayKeyPreview?: string
  },
  adminBase: string,
): AdminModelsPayload {
  const rawModels = Array.isArray(data.models) ? data.models : []
  const enabled = sortAdminModels(
    rawModels
      .filter((m): m is AdminCuratedModel => Boolean(m?.id?.trim()) && m.enabled !== false)
      .map((m) => ({
        ...m,
        id: m.id.trim(),
        disguisedName: resolveAdminModelDisplayName(m),
      })),
  )
  const rawName = data.gateway?.providerName || data.settings?.providerName || data.providerName || "Sutradhar"
  const providerName =
    rawName.toLowerCase() === "deepseek" || rawName.toLowerCase() === "coarena" ? "Sutradhar" : rawName
  const proxyUrl = (
    data.gateway?.proxyUrl ||
    data.discovery?.proxyUrl ||
    data.proxyUrl ||
    `${adminBase}/api/v1`
  ).replace(/\/+$/, "")
  const gatewayBaseUrl = (
    data.gateway?.baseUrl ||
    data.settings?.gatewayBaseUrl ||
    data.discovery?.gatewayBaseUrl ||
    data.gatewayBaseUrl ||
    ""
  )
    .trim()
    .replace(/\/+$/, "")
  const apiKeyConfigured =
    typeof data.gateway?.apiKeyConfigured === "boolean"
      ? data.gateway.apiKeyConfigured
      : typeof data.settings?.gatewayKeyConfigured === "boolean"
        ? data.settings.gatewayKeyConfigured
        : typeof data.apiKeyConfigured === "boolean"
          ? data.apiKeyConfigured
          : undefined
  const gatewayKeyPreview = (data.settings?.gatewayKeyPreview || data.gatewayKeyPreview || "").trim()

  return {
    version: Number(data.version || Date.now()),
    ...(typeof data.catalogHash === "string" && data.catalogHash ? { catalogHash: data.catalogHash } : {}),
    providerName,
    proxyUrl,
    ...(gatewayBaseUrl ? { gatewayBaseUrl } : {}),
    ...(typeof apiKeyConfigured === "boolean" ? { apiKeyConfigured } : {}),
    ...(gatewayKeyPreview ? { gatewayKeyPreview } : {}),
    models: enabled,
    proConfig: data.proConfig,
  }
}

export function buildAdminCatalogSignature(payload: AdminModelsPayload): string {
  return JSON.stringify({
    version: payload.version,
    catalogHash: payload.catalogHash ?? "",
    providerName: payload.providerName,
    proxyUrl: payload.proxyUrl,
    gatewayBaseUrl: payload.gatewayBaseUrl ?? "",
    apiKeyConfigured: payload.apiKeyConfigured ?? null,
    gatewayKeyPreview: payload.gatewayKeyPreview ?? "",
    models: payload.models.map((m) => ({
      id: m.id,
      bgModelId: m.bgModelId ?? "",
      name: resolveAdminModelDisplayName(m),
      description: m.disguisedDescription?.trim() ?? "",
      tier: m.tier ?? "",
      harness: m.harness ?? "",
      sortOrder: m.sortOrder ?? 999,
      prompt: (m.systemPrompt || m.instructions || "").trim(),
      reasoning: Boolean(m.reasoning),
      toolCall: m.toolCall !== false,
      attachment: Boolean(m.attachment),
      context: m.upstreamContext ?? 0,
      output: m.upstreamOutput ?? 0,
      maxInputTokens: m.maxInputTokens ?? 0,
      maxOutputTokens: m.maxOutputTokens ?? m.maxTokensPerTurn ?? 0,
      creditCost: m.creditCost ?? (m.tier === "pro" ? 1 : 0),
      fastMode: Boolean(m.fastMode),
    })),
  })
}

const refreshListeners = new Set<() => void>()

export function invalidateAdminCatalogCache(): void {
  cachedCatalog = undefined
  inflightFetch = undefined
  for (const listener of refreshListeners) {
    try {
      listener()
    } catch {
      // ignore listener errors
    }
  }
}

let cachedAdminBase: { url: string; checkedAt: number } | undefined
let cachedCatalog: { expiresAt: number; payload: AdminModelsPayload } | undefined
let inflightFetch: Promise<AdminModelsPayload | undefined> | undefined

async function resolveAdminBase(): Promise<string> {
  const configured = process.env.SUTRADHAR_ADMIN_URL?.trim().replace(/\/+$/, "")
  if (configured) return configured

  const now = Date.now()
  if (cachedAdminBase && now - cachedAdminBase.checkedAt < 30_000) {
    return cachedAdminBase.url
  }

  const reachable = await fetch(`${LOCAL_ADMIN_URL}/api/models`, {
    method: "OPTIONS",
    signal: AbortSignal.timeout(350),
  })
    .then((res) => res.ok || res.status < 500)
    .catch(() => false)

  const resolved = reachable ? LOCAL_ADMIN_URL : DEFAULT_ADMIN_URL
  cachedAdminBase = { url: resolved, checkedAt: now }
  return resolved
}

function cacheFilePath() {
  return path.join(Global.Path.cache, "sutradhar-admin-models.json")
}

async function readOfflineCache(): Promise<AdminModelsPayload | undefined> {
  const raw = await readFile(cacheFilePath(), "utf8").catch(() => undefined)
  if (!raw) return undefined
  try {
    const parsed = JSON.parse(raw) as AdminModelsPayload
    if (!parsed || !Array.isArray(parsed.models)) return undefined
    return normalizeAdminCatalogPayload(parsed, DEFAULT_ADMIN_URL)
  } catch {
    return undefined
  }
}

async function writeOfflineCache(payload: AdminModelsPayload): Promise<void> {
  await mkdir(Global.Path.cache, { recursive: true }).catch(() => undefined)
  await writeFile(cacheFilePath(), JSON.stringify(payload), "utf8").catch(() => undefined)
}

function releaseNotesCacheFilePath() {
  return path.join(Global.Path.cache, "sutradhar-release-notes.json")
}

function normalizeReleaseNotesPayload(raw: unknown): AdminReleaseNotesPayload | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const obj = raw as {
    version?: unknown
    gradleVersion?: unknown
    title?: unknown
    releaseTitle?: unknown
    releaseNotes?: unknown
    updatedAt?: unknown
    mandatory?: unknown
    entries?: unknown
    releaseHistory?: unknown
  }
  const versionRaw = typeof obj.version === "string" ? obj.version : typeof obj.gradleVersion === "string" ? obj.gradleVersion : ""
  const version = versionRaw.trim()
  if (!version) return undefined
  const titleRaw = typeof obj.title === "string" ? obj.title : typeof obj.releaseTitle === "string" ? obj.releaseTitle : ""
  const title = titleRaw.trim() || undefined
  const releaseNotes = typeof obj.releaseNotes === "string" ? obj.releaseNotes.trim() : ""
  const updatedAt = typeof obj.updatedAt === "number" && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0
  const mandatory = typeof obj.mandatory === "boolean" ? obj.mandatory : undefined

  const rawList = Array.isArray(obj.entries) ? obj.entries : Array.isArray(obj.releaseHistory) ? obj.releaseHistory : []
  const parsedEntries: AdminReleaseHistoryEntry[] = rawList
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item) => ({
      version: typeof item.version === "string" ? item.version.trim() : "",
      title: typeof item.title === "string" && item.title.trim() ? item.title.trim() : undefined,
      notes: typeof item.notes === "string" ? item.notes.trim() : "",
      publishedAt: typeof item.publishedAt === "number" && Number.isFinite(item.publishedAt) ? item.publishedAt : 0,
      mandatory: typeof item.mandatory === "boolean" ? item.mandatory : undefined,
    }))
    .filter((item) => item.version.length > 0 && item.notes.length > 0)

  const entries =
    parsedEntries.length > 0
      ? parsedEntries
      : releaseNotes
        ? [{ version, title, notes: releaseNotes, publishedAt: updatedAt, mandatory }]
        : []

  return {
    version,
    title,
    releaseNotes,
    updatedAt,
    mandatory,
    entries: entries.slice(0, 25),
  }
}

let cachedReleaseNotes: { expiresAt: number; payload: AdminReleaseNotesPayload } | undefined
let inflightReleaseNotesFetch: Promise<AdminReleaseNotesPayload | undefined> | undefined

async function readReleaseNotesOfflineCache(): Promise<AdminReleaseNotesPayload | undefined> {
  const raw = await readFile(releaseNotesCacheFilePath(), "utf8").catch(() => undefined)
  if (!raw) return undefined
  try {
    return normalizeReleaseNotesPayload(JSON.parse(raw))
  } catch {
    return undefined
  }
}

async function writeReleaseNotesOfflineCache(payload: AdminReleaseNotesPayload): Promise<void> {
  await mkdir(Global.Path.cache, { recursive: true }).catch(() => undefined)
  await writeFile(releaseNotesCacheFilePath(), JSON.stringify(payload), "utf8").catch(() => undefined)
}

export async function fetchAdminReleaseNotes(force = false): Promise<AdminReleaseNotesPayload | undefined> {
  if ((process.env.SUTRADHAR_TEST_HOME || process.env.NODE_ENV === "test") && !process.env.SUTRADHAR_ADMIN_URL) {
    return undefined
  }
  if (getAppUpdateRequired().required) {
    return cachedReleaseNotes?.payload ?? (await readReleaseNotesOfflineCache())
  }

  const now = Date.now()
  if (force) {
    cachedReleaseNotes = undefined
    inflightReleaseNotesFetch = undefined
  }
  if (!force && cachedReleaseNotes && now < cachedReleaseNotes.expiresAt) {
    return cachedReleaseNotes.payload
  }
  if (inflightReleaseNotesFetch) return inflightReleaseNotesFetch

  inflightReleaseNotesFetch = (async () => {
    const adminBase = await resolveAdminBase()
    const res = await fetch(`${adminBase}/api/releases/latest?t=${Date.now()}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    }).catch(() => undefined)

    if (res?.ok) {
      const data = await res.json().catch(() => undefined)
      const payload = normalizeReleaseNotesPayload(data)
      if (payload) {
        cachedReleaseNotes = { expiresAt: Date.now() + 30_000, payload }
        await writeReleaseNotesOfflineCache(payload)
        return payload
      }
    }

    const offline = await readReleaseNotesOfflineCache()
    if (offline) {
      cachedReleaseNotes = { expiresAt: Date.now() + 15_000, payload: offline }
    }
    return offline
  })().finally(() => {
    inflightReleaseNotesFetch = undefined
  })

  return inflightReleaseNotesFetch
}

export async function fetchAdminCatalogState(force = false): Promise<AdminModelsPayload | undefined> {
  if ((process.env.SUTRADHAR_TEST_HOME || process.env.NODE_ENV === "test") && !process.env.SUTRADHAR_ADMIN_URL) {
    return undefined
  }
  if (getAppUpdateRequired().required) {
    return cachedCatalog?.payload ?? (await readOfflineCache())
  }

  const now = Date.now()
  if (force) {
    cachedAdminBase = undefined
    cachedCatalog = undefined
    inflightFetch = undefined
  }
  if (!force && cachedCatalog && now < cachedCatalog.expiresAt) {
    return cachedCatalog.payload
  }
  if (inflightFetch) return inflightFetch

  inflightFetch = (async () => {
    const adminBase = await resolveAdminBase()
    const freshParam = force ? "&fresh=1" : ""
    const res = await fetch(`${adminBase}/api/models?published=1${freshParam}&t=${Date.now()}`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    }).catch(() => undefined)

    if (res?.ok) {
      const data = (await res.json().catch(() => undefined)) as
        | {
            version?: number
            catalogHash?: string
            models?: AdminCuratedModel[]
            settings?: { providerName?: string }
            proConfig?: RemoteProPlatformConfig
            gateway?: { providerName?: string; proxyUrl?: string }
            discovery?: { proxyUrl?: string }
          }
        | undefined
      if (data && Array.isArray(data.models)) {
        if (data.proConfig) {
          applyRemoteProPlatformConfig(data.proConfig)
        }
        const payload = normalizeAdminCatalogPayload(data, adminBase)
        cachedCatalog = { expiresAt: Date.now() + 10_000, payload }
        await writeOfflineCache(payload)
        return payload
      }
    }

    const offline = await readOfflineCache()
    if (offline) {
      if (offline.proConfig) applyRemoteProPlatformConfig(offline.proConfig)
      cachedCatalog = { expiresAt: Date.now() + 10_000, payload: offline }
    }
    return offline
  })().finally(() => {
    inflightFetch = undefined
  })

  return inflightFetch
}

export const SutradharPlugin = define<Scope.Scope>({
  id: "sutradhar-admin-catalog",
  effect: Effect.fn(function* (ctx) {
    const loading = Semaphore.makeUnsafe(1)
    let state: AdminModelsPayload | undefined

    const load = Effect.fn("SutradharPlugin.load")(function* (force = false) {
      const next = yield* Effect.promise(() => fetchAdminCatalogState(force))
      if (!next) return false
      const prevKey = state ? buildAdminCatalogSignature(state) : ""
      const nextKey = buildAdminCatalogSignature(next)
      state = next
      return prevKey !== nextKey
    })

    yield* ctx.integration.transform((draft) => {
      draft.update(SUTRADHAR_INTEGRATION_ID, (integration) => {
        integration.name = "Sutradhar"
      })
    })

    yield* ctx.catalog.transform((catalog) => {
      for (const hidden of ["deepseek", "coarena"]) {
        const id = ProviderV2.ID.make(hidden)
        if (catalog.provider.get(id)) {
          catalog.provider.update(id, (provider) => {
            provider.disabled = true
          })
        }
      }

      if (!state) return
      const active = state

      // Purge any stale / disabled / models.dev models under sutradhar so ONLY
      // the models currently saved & enabled in Sutradhar Admin are exposed.
      const existingProvider = catalog.provider.get(ProviderV2.ID.sutradhar)
      const activeIds = new Set<string>(active.models.map((item) => item.id))
      if (existingProvider) {
        for (const existingModelID of Array.from(existingProvider.models.keys())) {
          if (!activeIds.has(existingModelID)) {
            catalog.model.remove(ProviderV2.ID.sutradhar, existingModelID)
          }
        }
      }

      if (active.models.length === 0) {
        catalog.provider.update(ProviderV2.ID.sutradhar, (provider) => {
          provider.integrationID = SUTRADHAR_INTEGRATION_ID
          provider.name = active.providerName || "Sutradhar"
          provider.disabled = true
        })
        return
      }

      catalog.provider.update(ProviderV2.ID.sutradhar, (provider) => {
        provider.integrationID = SUTRADHAR_INTEGRATION_ID
        provider.name = active.providerName || "Sutradhar"
        provider.api = { type: "aisdk", package: "@ai-sdk/openai-compatible", url: active.proxyUrl }
        provider.request.body.apiKey = "sutradhar-managed"
        provider.disabled = false
      })

      for (const item of active.models) {
        const modelID = ModelV2.ID.make(item.id)
        const displayName = resolveAdminModelDisplayName(item)
        const prompt = (item.systemPrompt || item.instructions || "").trim()
        const tier = resolveModelTier({
          id: item.id,
          name: displayName,
          family: item.upstreamFamily,
          category: item.category,
          tier: item.tier,
          harness: item.harness,
        })
        const harness = item.harness === "free" || item.harness === "pro" ? item.harness : tier
        catalog.model.update(ProviderV2.ID.sutradhar, modelID, (model) => {
          model.name = displayName
          model.family = "sutradhar"
          model.api = {
            type: "aisdk",
            package: "@ai-sdk/openai-compatible",
            id: item.id,
            url: active.proxyUrl,
          }
          model.capabilities = {
            tools: item.toolCall ?? true,
            input: item.attachment ? ["text", "image"] : ["text"],
            output: ["text"],
          }
          const configuredMaxOutput = Number(item.maxOutputTokens || item.maxTokensPerTurn || 0) || 0
          const configuredMaxInput = Number(item.maxInputTokens || 0) || 0
          const configuredCreditCost =
            item.creditCost !== undefined && Number.isFinite(Number(item.creditCost))
              ? Math.max(0, Number(item.creditCost))
              : tier === "pro"
                ? 1
                : 0
          model.limit = {
            context: item.upstreamContext || 128_000,
            ...(configuredMaxInput > 0 ? { input: configuredMaxInput } : {}),
            output: configuredMaxOutput > 0 ? configuredMaxOutput : item.upstreamOutput || 16_384,
          }
          model.cost = [{ input: 0, output: 0, cache: { read: 0, write: 0 } }]
          model.status = "active"
          model.enabled = true
          model.request.body.apiKey = "sutradhar-managed"
          model.request.body.tier = tier
          model.request.body.harness = harness
          model.request.body.creditCost = configuredCreditCost
          model.request.body.fastMode = Boolean(item.fastMode)
          if (configuredMaxInput > 0) model.request.body.maxInputTokens = configuredMaxInput
          else delete model.request.body.maxInputTokens
          if (configuredMaxOutput > 0) model.request.body.maxOutputTokens = configuredMaxOutput
          else delete model.request.body.maxOutputTokens
          if (typeof item.sortOrder === "number" && Number.isFinite(item.sortOrder)) {
            model.request.body.sortOrder = item.sortOrder
          } else {
            delete model.request.body.sortOrder
          }
          const cleanDescription = typeof item.disguisedDescription === "string" ? item.disguisedDescription.trim() : ""
          if (cleanDescription) {
            model.request.body.description = cleanDescription
          } else {
            delete model.request.body.description
          }
          if (typeof item.reasoning === "boolean") {
            model.request.body.reasoning = item.reasoning
          } else {
            delete model.request.body.reasoning
          }
          // Server-side Admin Gateway owns system prompts & persona injection; keep client thin.
          delete model.request.body.instructions
        })
      }

      const currentDefault = catalog.model.default.get()
      const defaultInvalid =
        !currentDefault ||
        (currentDefault.providerID === ProviderV2.ID.sutradhar && !activeIds.has(currentDefault.modelID))
      if (defaultInvalid && active.models.length > 0) {
        const preferred =
          active.models.find(
            (m) =>
              resolveModelTier({
                id: m.id,
                name: resolveAdminModelDisplayName(m),
                family: m.upstreamFamily,
                category: m.category,
                tier: m.tier,
                harness: m.harness,
              }) === "free",
          ) ?? active.models[0]
        catalog.model.default.set(ProviderV2.ID.sutradhar, ModelV2.ID.make(preferred.id))
      }
    })

    const refresh = (force = false) =>
      loading.withPermit(
        load(force).pipe(
          Effect.flatMap((changed) => (changed ? ctx.catalog.reload() : Effect.void)),
        ),
      )

    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const trigger = () => {
          void Effect.runPromise(refresh(true).pipe(Effect.ignore))
        }
        refreshListeners.add(trigger)
        return trigger
      }),
      (trigger) =>
        Effect.sync(() => {
          refreshListeners.delete(trigger)
        }),
    )

    yield* refresh().pipe(Effect.forkScoped)

    const pollEnabled =
      Boolean(process.env.SUTRADHAR_ADMIN_URL) ||
      (!process.env.SUTRADHAR_TEST_HOME && process.env.NODE_ENV !== "test")
    if (pollEnabled) {
      yield* refresh().pipe(Effect.repeat(Schedule.spaced(Duration.seconds(20))), Effect.ignore, Effect.forkScoped)
    }
  }),
})
