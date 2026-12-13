import { describe, expect, test } from "bun:test"
import {
  buildAdminCatalogSignature,
  normalizeAdminCatalogPayload,
  resolveAdminModelDisplayName,
  type AdminCuratedModel,
} from "./sutradhar"

describe("sutradhar admin model catalog normalization", () => {
  test("strictly keeps enabled admin-saved models with their display names and sortOrder", () => {
    const rawModels: AdminCuratedModel[] = [
      {
        id: "raw-base-url-model",
        bgModelId: "raw-base-url-model",
        upstreamName: "Raw Base URL Model",
        disguisedName: "Raw Base URL Model",
        enabled: false,
        sortOrder: 1,
      },
      {
        id: "sutradhar-pro-architect",
        bgModelId: "gpt-6-luna",
        upstreamName: "GPT-6 Luna",
        disguisedName: "Sutradhar Architect Pro",
        enabled: true,
        tier: "pro",
        harness: "pro",
        sortOrder: 20,
      },
      {
        id: "sutradhar-flash",
        bgModelId: "gemini-3-8-flash",
        upstreamName: "Gemini 3.8 Flash",
        disguisedName: "Sutradhar Flash",
        enabled: true,
        tier: "free",
        harness: "free",
        sortOrder: 5,
      },
    ]

    const normalized = normalizeAdminCatalogPayload(
      {
        version: 1700000000000,
        models: rawModels,
        gateway: {
          providerName: "Sutradhar",
          proxyUrl: "https://sutradhar-admin.vercel.app/api/deepseek/v1/",
        },
      },
      "https://sutradhar-admin.vercel.app",
    )

    expect(normalized.proxyUrl).toBe("https://sutradhar-admin.vercel.app/api/deepseek/v1")
    expect(normalized.models.map((m) => m.id)).toEqual(["sutradhar-flash", "sutradhar-pro-architect"])
    expect(normalized.models.map((m) => resolveAdminModelDisplayName(m))).toEqual([
      "Sutradhar Flash",
      "Sutradhar Architect Pro",
    ])
  })

  test("signature changes on display name rename, reorder, or deletion even if version stays constant", () => {
    const base = normalizeAdminCatalogPayload(
      {
        version: 12345,
        models: [
          { id: "m1", disguisedName: "Alpha", enabled: true, sortOrder: 10 },
          { id: "m2", disguisedName: "Beta", enabled: true, sortOrder: 20 },
        ],
      },
      "https://sutradhar-admin.vercel.app",
    )

    const renamed = normalizeAdminCatalogPayload(
      {
        version: 12345,
        models: [
          { id: "m1", disguisedName: "Alpha Custom", enabled: true, sortOrder: 10 },
          { id: "m2", disguisedName: "Beta", enabled: true, sortOrder: 20 },
        ],
      },
      "https://sutradhar-admin.vercel.app",
    )

    const deleted = normalizeAdminCatalogPayload(
      {
        version: 12345,
        models: [{ id: "m1", disguisedName: "Alpha", enabled: true, sortOrder: 10 }],
      },
      "https://sutradhar-admin.vercel.app",
    )

    const reordered = normalizeAdminCatalogPayload(
      {
        version: 12345,
        models: [
          { id: "m1", disguisedName: "Alpha", enabled: true, sortOrder: 30 },
          { id: "m2", disguisedName: "Beta", enabled: true, sortOrder: 20 },
        ],
      },
      "https://sutradhar-admin.vercel.app",
    )

    expect(buildAdminCatalogSignature(renamed)).not.toBe(buildAdminCatalogSignature(base))
    expect(buildAdminCatalogSignature(deleted)).not.toBe(buildAdminCatalogSignature(base))
    expect(buildAdminCatalogSignature(reordered)).not.toBe(buildAdminCatalogSignature(base))

    const apiKeyRotated = normalizeAdminCatalogPayload(
      {
        version: 12345,
        gateway: {
          baseUrl: "https://api.deepseek.com/v1",
          apiKeyConfigured: true,
        },
        settings: {
          gatewayKeyPreview: "sk-ab••••9999",
        },
        models: [
          { id: "m1", disguisedName: "Alpha", enabled: true, sortOrder: 10 },
          { id: "m2", disguisedName: "Beta", enabled: true, sortOrder: 20 },
        ],
      },
      "https://sutradhar-admin.vercel.app",
    )

    expect(apiKeyRotated.gatewayBaseUrl).toBe("https://api.deepseek.com/v1")
    expect(apiKeyRotated.apiKeyConfigured).toBe(true)
    expect(apiKeyRotated.gatewayKeyPreview).toBe("sk-ab••••9999")
    expect(buildAdminCatalogSignature(apiKeyRotated)).not.toBe(buildAdminCatalogSignature(base))
  })
})
