import { matchesModelSearch } from "../dialog-select-model-search"

export type ModelCatalogTier = "free" | "pro"
export type ModelCatalogTierFilter = "all" | ModelCatalogTier

export interface ModelCatalogItem {
  readonly id: string
  readonly name: string
  readonly family?: string
  readonly description?: string
  readonly latest?: boolean
  readonly release_date?: string
  readonly tier?: ModelCatalogTier
  readonly harness?: ModelCatalogTier
  readonly creditCost?: number
  readonly sortOrder?: number
  readonly options?: Readonly<Record<string, unknown>>
  readonly provider: {
    readonly id: string
    readonly name: string
  }
  readonly limit?: {
    readonly context: number
  }
  readonly cost?: {
    readonly input: number
  }
  readonly capabilities?: {
    readonly reasoning?: boolean
    readonly input?: {
      readonly text: boolean
      readonly image: boolean
      readonly audio: boolean
      readonly video: boolean
      readonly pdf: boolean
    }
  }
  readonly modalities?: {
    readonly input: Array<string>
  }
  readonly reasoning?: boolean
}

export interface ModelCatalogGroup<T extends ModelCatalogItem = ModelCatalogItem> {
  readonly id: string
  readonly label: string
  readonly isDeepSeek: boolean
  readonly items: T[]
}

export interface ModelCatalogFlatEntry<T extends ModelCatalogItem = ModelCatalogItem> {
  readonly section: "recent" | "free" | "pro"
  readonly groupId: string
  readonly item: T
}

export interface ModelCatalogResult<T extends ModelCatalogItem = ModelCatalogItem> {
  readonly groups: ModelCatalogGroup<T>[]
  readonly freeGroups: ModelCatalogGroup<T>[]
  readonly proGroups: ModelCatalogGroup<T>[]
  readonly freeCount: number
  readonly proCount: number
  readonly recent: T[]
  readonly flat: ModelCatalogFlatEntry<T>[]
  readonly unifiedFlat: ModelCatalogFlatEntry<T>[]
  readonly totalCount: number
}

const PROVIDER_ORDER = ["sutradhar", "anthropic", "openai", "google", "openrouter", "vercel"]
const HIDDEN_PROVIDERS = new Set(["deepseek", "coarena"])
const PRO_TIER_PATTERN = /\b(pro|opus|sonnet|gpt-5|o3|o4|reasoner|r1|ultra|max)\b/i

export function modelCatalogKey(item: { providerID: string; modelID: string } | ModelCatalogItem) {
  if ("provider" in item) return `${item.provider.id}:${item.id}`
  return `${item.providerID}:${item.modelID}`
}

export function resolveModelCatalogTier(item: ModelCatalogItem): ModelCatalogTier {
  if (item.tier === "free" || item.tier === "pro") return item.tier
  if (item.harness === "free" || item.harness === "pro") return item.harness

  const optTier = item.options?.tier
  if (optTier === "free" || optTier === "pro") return optTier
  const optHarness = item.options?.harness
  if (optHarness === "free" || optHarness === "pro") return optHarness

  if (item.provider.id !== "sutradhar" && typeof item.cost?.input === "number") {
    if (item.cost.input === 0) return "free"
    if (item.cost.input > 0) return "pro"
  }

  const signature = `${item.id} ${item.name} ${item.family ?? ""}`
  if (PRO_TIER_PATTERN.test(signature)) return "pro"

  return "free"
}

export function resolveModelCreditMultiplier(item: ModelCatalogItem): string | undefined {
  const tier = resolveModelCatalogTier(item)
  if (tier !== "pro") return undefined
  const parseNumeric = (value: unknown): number | undefined => {
    if (typeof value === "number" && Number.isFinite(value)) return value
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value.trim())
      if (Number.isFinite(parsed)) return parsed
    }
    return undefined
  }
  const raw = parseNumeric(item.creditCost) ?? parseNumeric(item.options?.creditCost) ?? 1
  if (raw <= 0) return undefined
  const formatted = Number.isInteger(raw) ? String(raw) : String(Math.round(raw * 100) / 100)
  return `${formatted}x`
}

export function resolveModelDescription(item: ModelCatalogItem): string | undefined {
  if (typeof item.description === "string" && item.description.trim()) return item.description.trim()
  const optDesc = item.options?.description
  if (typeof optDesc === "string" && optDesc.trim()) return optDesc.trim()
  return undefined
}

export function formatContextWindow(tokens?: number): string {
  if (!tokens || tokens <= 0) return ""
  if (tokens >= 1_000_000) {
    const millions = Math.round((tokens / 1_048_576) * 10) / 10
    const clean = Number.isInteger(millions) ? String(millions) : String(Math.round(tokens / 1_000_000))
    return `${clean}M`
  }
  if (tokens >= 1024) return `${Math.round(tokens / 1024)}K`
  return String(tokens)
}

export function isReasoningModel(item: ModelCatalogItem): boolean {
  if (typeof item.options?.reasoning === "boolean") return item.options.reasoning
  if (item.capabilities?.reasoning) return true
  if (item.reasoning) return true
  return /reason|thinking|\br1\b|v4-pro|flash/i.test(`${item.id} ${item.family ?? ""}`)
}

function providerRank(id: string): number {
  const idx = PROVIDER_ORDER.indexOf(id)
  if (idx !== -1) return idx
  return PROVIDER_ORDER.length + 100
}

function compareProviderGroups(a: { id: string; label: string }, b: { id: string; label: string }): number {
  const rankDiff = providerRank(a.id) - providerRank(b.id)
  if (rankDiff !== 0) return rankDiff
  return a.label.localeCompare(b.label)
}

function resolveModelSortOrder(item: ModelCatalogItem): number {
  if (typeof item.sortOrder === "number" && Number.isFinite(item.sortOrder)) return item.sortOrder
  const optOrder = item.options?.sortOrder
  if (typeof optOrder === "number" && Number.isFinite(optOrder)) return optOrder
  return Number.POSITIVE_INFINITY
}

function compareModelsWithinGroup(_providerID: string, a: ModelCatalogItem, b: ModelCatalogItem): number {
  const orderA = resolveModelSortOrder(a)
  const orderB = resolveModelSortOrder(b)
  if (orderA !== orderB) return orderA - orderB
  const tierA = resolveModelCatalogTier(a) === "pro" ? 1 : 0
  const tierB = resolveModelCatalogTier(b) === "pro" ? 1 : 0
  if (tierA !== tierB) return tierA - tierB
  return a.name.localeCompare(b.name)
}

function groupByProvider<T extends ModelCatalogItem>(items: readonly T[]): ModelCatalogGroup<T>[] {
  const byProvider = new Map<string, { label: string; items: T[] }>()
  for (const item of items) {
    const group = byProvider.get(item.provider.id)
    if (group) {
      group.items.push(item)
      continue
    }
    byProvider.set(item.provider.id, {
      label: item.provider.name || item.provider.id,
      items: [item],
    })
  }

  return Array.from(byProvider.entries())
    .map(([id, entry]) => ({
      id,
      label: entry.label,
      isDeepSeek: false,
      items: entry.items.slice().sort((a, b) => compareModelsWithinGroup(id, a, b)),
    }))
    .sort(compareProviderGroups)
}

export function buildModelCatalog<T extends ModelCatalogItem>(input: {
  readonly items: readonly T[]
  readonly recent?: readonly T[]
  readonly visible?: (key: { providerID: string; modelID: string }) => boolean
  readonly providerFilter?: string
  readonly tierFilter?: ModelCatalogTierFilter
  readonly query?: string
  readonly includeHiddenOnSearch?: boolean
}): ModelCatalogResult<T> {
  const query = (input.query ?? "").trim()
  const searching = query.length > 0
  const tierFilter: ModelCatalogTierFilter = input.tierFilter ?? "all"
  const allowHidden = searching && input.includeHiddenOnSearch !== false
  const deduped = new Map<string, T>()

  for (const item of input.items) {
    if (HIDDEN_PROVIDERS.has(item.provider.id)) continue
    if (input.providerFilter && item.provider.id !== input.providerFilter) continue
    const key = modelCatalogKey(item)
    if (deduped.has(key)) continue
    if (!allowHidden && input.visible && !input.visible({ providerID: item.provider.id, modelID: item.id })) {
      continue
    }
    const tier = resolveModelCatalogTier(item)
    if (
      searching &&
      !matchesModelSearch(query, [item.name, item.id, item.provider.name, item.provider.id, item.family ?? "", tier])
    ) {
      continue
    }
    deduped.set(key, item)
  }

  const allItems = Array.from(deduped.values())
  const freeItems: T[] = []
  const proItems: T[] = []
  for (const item of allItems) {
    if (resolveModelCatalogTier(item) === "pro") {
      proItems.push(item)
    } else {
      freeItems.push(item)
    }
  }

  const allFreeGroups = groupByProvider(freeItems)
  const allProGroups = groupByProvider(proItems)

  const freeGroups = tierFilter === "pro" ? [] : allFreeGroups
  const proGroups = tierFilter === "free" ? [] : allProGroups

  const filteredItems =
    tierFilter === "free" ? freeItems : tierFilter === "pro" ? proItems : allItems
  const groups = groupByProvider(filteredItems)

  const recentList: T[] = []
  if (!searching && !input.providerFilter && tierFilter === "all" && input.recent?.length) {
    const seenRecent = new Set<string>()
    for (const candidate of input.recent) {
      const key = modelCatalogKey(candidate)
      if (seenRecent.has(key)) continue
      const live = deduped.get(key)
      if (!live) continue
      seenRecent.add(key)
      recentList.push(live)
      if (recentList.length >= 3) break
    }
  }

  const flat: ModelCatalogFlatEntry<T>[] = []
  for (const item of recentList) {
    flat.push({ section: "recent", groupId: "__recent__", item })
  }
  for (const group of freeGroups) {
    for (const item of group.items) {
      flat.push({ section: "free", groupId: group.id, item })
    }
  }
  for (const group of proGroups) {
    for (const item of group.items) {
      flat.push({ section: "pro", groupId: group.id, item })
    }
  }

  const unifiedFlat: ModelCatalogFlatEntry<T>[] = []
  for (const group of groups) {
    for (const item of group.items) {
      unifiedFlat.push({
        section: resolveModelCatalogTier(item),
        groupId: group.id,
        item,
      })
    }
  }

  return {
    groups,
    freeGroups,
    proGroups,
    freeCount: freeItems.length,
    proCount: proItems.length,
    recent: recentList,
    flat,
    unifiedFlat,
    totalCount: filteredItems.length,
  }
}
