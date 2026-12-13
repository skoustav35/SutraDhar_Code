import { describe, expect, test } from "bun:test"
import {
  buildModelCatalog,
  formatContextWindow,
  isReasoningModel,
  resolveModelCatalogTier,
  resolveModelCreditMultiplier,
  resolveModelDescription,
  type ModelCatalogItem,
} from "./model-catalog"

function item(
  partial: Partial<ModelCatalogItem> & { id: string; name: string; providerID?: string; providerName?: string },
): ModelCatalogItem {
  return {
    id: partial.id,
    name: partial.name,
    family: partial.family,
    tier: partial.tier,
    harness: partial.harness,
    cost: partial.cost,
    options: partial.options,
    provider: partial.provider ?? {
      id: partial.providerID ?? "sutradhar",
      name: partial.providerName ?? "Sutradhar",
    },
    limit: partial.limit ?? { context: 131_072 },
    capabilities: partial.capabilities,
  }
}

describe("modelCatalog", () => {
  test("places Sutradhar first and hides DeepSeek and Coarena entries", () => {
    const catalog = buildModelCatalog({
      items: [
        item({ id: "gpt-5", name: "GPT-5", providerID: "openai", providerName: "OpenAI" }),
        item({ id: "custom-model-b", name: "Beta Model", providerID: "sutradhar", providerName: "Sutradhar" }),
        item({ id: "custom-model-a", name: "Alpha Model", providerID: "sutradhar", providerName: "Sutradhar" }),
        item({ id: "deepseek-chat", name: "DeepSeek Chat (V3)", providerID: "deepseek", providerName: "DeepSeek" }),
        item({ id: "coarena-old", name: "Old Coarena", providerID: "coarena", providerName: "Coarena" }),
      ],
    })

    expect(catalog.groups.map((g) => g.id)).toEqual(["sutradhar", "openai"])
    expect(catalog.groups[0]!.label).toBe("Sutradhar")
    expect(catalog.groups[0]!.items.map((m) => m.id)).toEqual(["custom-model-a", "custom-model-b"])
  })

  test("filters with fuzzy and compact query tokens", () => {
    const items = [
      item({ id: "custom-pro", name: "Sutradhar Alpha Pro" }),
      item({ id: "custom-flash", name: "Sutradhar Flash 1017" }),
    ]

    const result = buildModelCatalog({ items, query: "flash1017" })
    expect(result.totalCount).toBe(1)
    expect(result.flat[0]!.item.id).toBe("custom-flash")
  })

  test("formats context windows cleanly and keeps unique recent entries", () => {
    expect(formatContextWindow(1_048_576)).toBe("1M")
    expect(formatContextWindow(131_072)).toBe("128K")
    expect(formatContextWindow(65_536)).toBe("64K")
    expect(isReasoningModel(item({ id: "chat-v3", name: "Chat V3" }))).toBe(false)
    expect(isReasoningModel(item({ id: "reason-pro", name: "Reason Pro", family: "thinking" }))).toBe(true)

    const items = [
      item({ id: "custom-pro", name: "Alpha Pro" }),
      item({ id: "custom-flash", name: "Beta Flash" }),
    ]
    const catalog = buildModelCatalog({ items, recent: [items[1]!, items[1]!] })
    expect(catalog.recent.map((m) => m.id)).toEqual(["custom-flash"])
  })

  test("splits models cleanly into Free Models and Pro Models with admin tier overrides", () => {
    const items = [
      item({ id: "deepseek-flash", name: "DeepSeek V4.1 Flash", tier: "free" }),
      item({ id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", tier: "pro" }),
      item({ id: "custom-override", name: "Overridden Pro Model", tier: "free" }),
      item({ id: "gpt-5", name: "GPT-5", providerID: "openai", providerName: "OpenAI", cost: { input: 5 } }),
    ]

    expect(resolveModelCatalogTier(items[0]!)).toBe("free")
    expect(resolveModelCatalogTier(items[1]!)).toBe("pro")
    expect(resolveModelCatalogTier(items[2]!)).toBe("free")
    expect(resolveModelCatalogTier(items[3]!)).toBe("pro")

    const all = buildModelCatalog({ items })
    expect(all.freeCount).toBe(2)
    expect(all.proCount).toBe(2)
    expect(all.freeGroups.flatMap((g) => g.items.map((m) => m.id))).toEqual(["deepseek-flash", "custom-override"])
    expect(all.proGroups.flatMap((g) => g.items.map((m) => m.id))).toEqual(["deepseek-v4-pro", "gpt-5"])
    expect(all.flat.map((e) => `${e.section}:${e.item.id}`)).toEqual([
      "free:deepseek-flash",
      "free:custom-override",
      "pro:deepseek-v4-pro",
      "pro:gpt-5",
    ])

    const onlyPro = buildModelCatalog({ items, tierFilter: "pro" })
    expect(onlyPro.freeCount).toBe(2)
    expect(onlyPro.proCount).toBe(2)
    expect(onlyPro.freeGroups).toEqual([])
    expect(onlyPro.flat.map((e) => e.item.id)).toEqual(["deepseek-v4-pro", "gpt-5"])

    const onlyFree = buildModelCatalog({ items, tierFilter: "free" })
    expect(onlyFree.proGroups).toEqual([])
    expect(onlyFree.flat.map((e) => e.item.id)).toEqual(["deepseek-flash", "custom-override"])
  })

  test("respects admin sortOrder before alphabetical fallback", () => {
    const items = [
      item({ id: "z-first", name: "Zebra Display", tier: "free", options: { sortOrder: 1 } }),
      item({ id: "a-second", name: "Alpha Display", tier: "free", options: { sortOrder: 2 } }),
      item({ id: "m-unordered", name: "Middle Display", tier: "free" }),
    ]

    const catalog = buildModelCatalog({ items })
    expect(catalog.groups[0]!.items.map((m) => m.name)).toEqual([
      "Zebra Display",
      "Alpha Display",
      "Middle Display",
    ])
  })

  test("resolves admin credit multipliers, descriptions, and unified ordering for Free and Pro models together", () => {
    const items = [
      item({
        id: "pro-heavy",
        name: "Sutradhar Ultra",
        tier: "pro",
        options: { sortOrder: 2, creditCost: 3, description: "Deep reasoning & coding" },
      }),
      item({
        id: "free-fast",
        name: "Sutradhar Fast",
        tier: "free",
        options: { sortOrder: 1, creditCost: 0, description: "Everyday speed" },
      }),
      item({
        id: "pro-half",
        name: "Sutradhar Mini Pro",
        tier: "pro",
        options: { sortOrder: 3, creditCost: "0.5" },
      }),
    ]

    expect(resolveModelCreditMultiplier(items[0]!)).toBe("3x")
    expect(resolveModelCreditMultiplier(items[1]!)).toBeUndefined()
    expect(resolveModelCreditMultiplier(items[2]!)).toBe("0.5x")
    expect(resolveModelDescription(items[0]!)).toBe("Deep reasoning & coding")

    const catalog = buildModelCatalog({ items })
    expect(catalog.unifiedFlat.map((e) => `${e.section}:${e.item.id}`)).toEqual([
      "free:free-fast",
      "pro:pro-heavy",
      "pro:pro-half",
    ])
  })
})
