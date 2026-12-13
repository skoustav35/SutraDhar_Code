import { afterEach, describe, expect, test } from "bun:test"
import {
  buildDesktopAdRequest,
  buildDisplayAdRequestUrl,
  clearAdviverseCache,
  fetchDesktopAd,
  fetchDisplayAd,
  fetchSponsoredSuggestion,
  normalizeAppPageOrigin,
  openAdExternal,
} from "./client"

afterEach(() => {
  clearAdviverseCache()
  delete (globalThis as any).adviverse
})

describe("Adviverse Client", () => {
  test("normalizes Electron renderer origins away from oc:// and file://", () => {
    expect(normalizeAppPageOrigin("https://sutradhar-portal.vercel.app/pricing")).toBe(
      "https://sutradhar-portal.vercel.app",
    )
    expect(normalizeAppPageOrigin("")).toBe("https://sutradhar-portal.vercel.app")
  })

  test("routes ts_ tokens to /terminal/serve and tk_ tags to /terminal", () => {
    const tsReq = buildDesktopAdRequest({ token: "ts_live_abc", client: "desktop" })
    expect(tsReq.url).toContain("https://serve.adviverse.com/terminal/serve?")
    expect(tsReq.url).toContain("token=ts_live_abc")
    expect(tsReq.url).toContain("client=desktop")

    const tkReq = buildDesktopAdRequest({ token: "tk_test", client: "desktop" })
    expect(tkReq.url).toContain("https://serve.adviverse.com/terminal?")
    expect(tkReq.url).toContain("tag=tk_test")
  })

  test("caches desktop ads for 60s and fires impressions idempotently", async () => {
    let calls = 0
    let impCalls = 0
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes("/imp")) {
        impCalls++
        return new Response("", { status: 204 })
      }
      calls++
      return new Response(
        JSON.stringify({
          text: "Ship faster with Acme Cloud",
          brand: "Acme",
          cta: "Try free",
          url: "https://acme.example/go",
          impression_url: "https://serve.adviverse.com/imp?id=123",
          label: "Ad",
          ttl: 60,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )
    }) as typeof fetch

    const ad1 = await fetchDesktopAd({ token: "tk_unit_desktop", fetchImpl: mockFetch })
    const ad2 = await fetchDesktopAd({ token: "tk_unit_desktop", fetchImpl: mockFetch })
    expect(calls).toBe(1)
    expect(ad1?.text).toBe("Ship faster with Acme Cloud")
    expect(ad2?.text).toBe("Ship faster with Acme Cloud")

    ad1?.trackImpression()
    ad1?.trackImpression()
    expect(impCalls).toBe(1)
  })

  test("collapses cleanly to null on 204 no_fill and when opted out via ac=n", async () => {
    let called = false
    const mockNoFill = (async () => {
      called = true
      return new Response(null, { status: 204 })
    }) as unknown as typeof fetch

    const optedOut = await fetchSponsoredSuggestion({
      token: "tk_ai",
      consent: { ac: "n" },
      messages: [{ role: "user", content: "React hosting" }],
      fetchImpl: mockNoFill,
    })
    expect(optedOut).toBeNull()
    expect(called).toBe(false)

    const noFill = await fetchSponsoredSuggestion({
      token: "tk_ai",
      messages: [{ role: "user", content: "React hosting" }],
      fetchImpl: mockNoFill,
    })
    expect(called).toBe(true)
    expect(noFill).toBeNull()
  })

  test("sends only redacted topic keywords to /ad and prefers window.adviverse.openExternal for clicks", async () => {
    let capturedUrl = ""
    const mockFetch = (async (input: RequestInfo | URL) => {
      capturedUrl = String(input)
      return new Response(
        JSON.stringify({
          request_id: "req_1",
          imp_url: "/imp?rid=req_1",
          click_url: "/click?rid=req_1",
          creative: {
            title: "Managed Postgres Hosting",
            description: "Scale Postgres clusters effortlessly.",
            cta: "Start free",
            brand_name: "PGHost",
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )
    }) as typeof fetch

    const ad = await fetchSponsoredSuggestion({
      token: "tk_test",
      slot: "after-answer",
      messages: [{ role: "user", content: "Setting up PostgreSQL indexing with JWT_SECRET=super_secret_99" }],
      fetchImpl: mockFetch,
    })

    const decoded = decodeURIComponent(capturedUrl)
    expect(decoded).toContain("kw=")
    expect(decoded).toContain("postgresql")
    expect(capturedUrl).not.toContain("super_secret")
    expect(capturedUrl).not.toContain("JWT_SECRET")
    expect(ad?.url).toBe("https://serve.adviverse.com/click?rid=req_1")
    expect(ad?.reportUrl).toBe("https://serve.adviverse.com/report?rid=req_1")

    const openedUrls: string[] = []
    ;(globalThis as any).adviverse = {
      openExternal: (u: string) => openedUrls.push(`electron:${u}`),
    }
    expect(openAdExternal(ad?.url)).toBe(true)
    expect(openedUrls).toEqual(["electron:https://serve.adviverse.com/click?rid=req_1"])
    expect(openAdExternal("javascript:alert(1)")).toBe(false)
  })

  test("fetches 280x250 display banner ads from /ad with app bundle, viewability, and mute beacons", async () => {
    const requestedUrls: string[] = []
    const mockFetch = (async (input: RequestInfo | URL) => {
      const url = String(input)
      requestedUrls.push(url)
      if (url.includes("/imp") || url.includes("/viewable") || url.includes("/mute")) {
        return new Response("", { status: 204 })
      }
      return new Response(
        JSON.stringify({
          request_id: "req_banner_1",
          format: "banner",
          creative: {
            id: "cr_banner_280",
            advertiser: "Adviverse",
            type: "image",
            asset_url: "data:image/svg+xml;base64,PHN2Zy8+",
            width: 280,
            height: 250,
          },
          imp_url: "/imp?rid=req_banner_1",
          viewable_url: "/viewable?rid=req_banner_1",
          click_url: "/click?rid=req_banner_1",
          report_url: "/report?rid=req_banner_1",
          mute_url: "/mute?rid=req_banner_1",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )
    }) as typeof fetch

    const built = buildDisplayAdRequestUrl({
      token: "tk_fd1a0a5395a507e8e9",
      width: 280,
      height: 250,
      client: "desktop",
      bundleId: "ai.sutradhar.desktop",
    })
    expect(built).toContain("https://serve.adviverse.com/ad?")
    expect(built).toContain("tag=tk_fd1a0a5395a507e8e9")
    expect(built).toContain("w=280")
    expect(built).toContain("h=250")
    expect(built).toContain("client=app")
    expect(built).toContain("bundle=ai.sutradhar.desktop")

    const banner = await fetchDisplayAd({
      token: "tk_fd1a0a5395a507e8e9",
      width: 280,
      height: 250,
      client: "desktop",
      bundleId: "ai.sutradhar.desktop",
      fetchImpl: mockFetch,
    })
    expect(banner?.format).toBe("banner")
    expect(banner?.assetUrl).toBe("data:image/svg+xml;base64,PHN2Zy8+")
    expect(banner?.url).toBe("https://serve.adviverse.com/click?rid=req_banner_1")

    banner?.trackImpression()
    banner?.trackImpression()
    banner?.trackViewable()
    banner?.trackViewable()
    banner?.mute()
    expect(requestedUrls.filter((u) => u.includes("/imp?rid=req_banner_1")).length).toBe(1)
    expect(requestedUrls.filter((u) => u.includes("/viewable?rid=req_banner_1")).length).toBe(1)
    expect(requestedUrls.filter((u) => u.includes("/mute?rid=req_banner_1")).length).toBe(1)
  })

  test("uses window.adviverse.fetchDisplayAd and window.adviverse.beacon bridge when available in Electron", async () => {
    const bridgeCalls: Array<Record<string, unknown>> = []
    const beaconCalls: Array<{ url: string; origin?: string }> = []
    ;(globalThis as any).adviverse = {
      openExternal: () => Promise.resolve(),
      fetchDisplayAd: async (req: Record<string, unknown>) => {
        bridgeCalls.push(req)
        return {
          ok: true,
          status: 200,
          strategy: "web",
          body: {
            request_id: "req_bridge_1",
            format: "banner",
            click_url: "/click?rid=req_bridge_1",
            imp_url: "/imp?rid=req_bridge_1",
            creative: {
              id: "cr_bridge",
              advertiser: "BridgeSponsor",
              asset_url: "https://cdn.adviverse.com/banner.png",
              width: 300,
              height: 250,
            },
          },
        }
      },
      beacon: async (url: string, origin?: string) => {
        beaconCalls.push({ url, origin })
        return true
      },
    }

    const ad = await fetchDisplayAd({
      token: "tk_0cd131cffe37fe13ca",
      fallbackTokens: ["tk_f1b48a25accc5835f9"],
      appDomain: "https://sutradhar-portal.vercel.app",
      bundleId: "ai.sutradhar.desktop",
      forceRefresh: true,
    })

    expect(bridgeCalls.length).toBe(1)
    expect(bridgeCalls[0].token).toBe("tk_0cd131cffe37fe13ca")
    expect(bridgeCalls[0].fallbackTokens).toEqual(["tk_f1b48a25accc5835f9"])
    expect(ad?.advertiser).toBe("BridgeSponsor")
    ad?.trackImpression()
    expect(beaconCalls.length).toBe(1)
    expect(beaconCalls[0].url).toContain("https://serve.adviverse.com/imp?rid=req_bridge_1")
    expect(beaconCalls[0].origin).toBe("https://sutradhar-portal.vercel.app")
  })
})
