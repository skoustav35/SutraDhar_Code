import { describe, expect, test } from "bun:test"
import { fetchAdviverseDisplayAd, sendAdviverseBeacon } from "./adviverse-service"

describe("adviverse-service", () => {
  test("sends verified Origin and Referer on web strategy with zero oc://renderer leakage", async () => {
    const seen: Array<{ url: string; headers: Record<string, string> }> = []
    const mockFetch = async (input: string | URL, init?: RequestInit) => {
      seen.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
      })
      return new Response(
        JSON.stringify({
          request_id: "req_web_1",
          format: "banner",
          click_url: "/click?rid=req_web_1",
          imp_url: "/imp?rid=req_web_1",
          creative: {
            id: "cr_1",
            advertiser: "Acme",
            asset_url: "https://cdn.adviverse.com/banner.png",
            width: 300,
            height: 250,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )
    }

    const result = await fetchAdviverseDisplayAd(
      {
        token: "tk_0cd131cffe37fe13ca",
        appDomain: "https://sutradhar-portal.vercel.app",
        bundleId: "ai.sutradhar.desktop",
        uid: "ins_abc123",
        forceRefresh: true,
      },
      mockFetch,
    )

    expect(result.ok).toBe(true)
    expect(result.strategy).toBe("web")
    expect(seen.length).toBe(1)
    expect(seen[0].url).toContain("client=web")
    expect(seen[0].url).toContain("page=https%3A%2F%2Fsutradhar-portal.vercel.app")
    expect(seen[0].headers.Origin).toBe("https://sutradhar-portal.vercel.app")
    expect(seen[0].headers.Referer).toBe("https://sutradhar-portal.vercel.app/")
  })

  test("falls back from web 204 to app/bundle and then secondary fallback token", async () => {
    const urls: string[] = []
    const origins: Array<string | undefined> = []
    const mockFetch = async (input: string | URL, init?: RequestInit) => {
      const url = String(input)
      const headers = (init?.headers ?? {}) as Record<string, string>
      urls.push(url)
      origins.push(headers.Origin)
      if (url.includes("tag=tk_secondary") && url.includes("client=app")) {
        return new Response(
          JSON.stringify({
            request_id: "req_sec_app",
            click_url: "/click?rid=req_sec_app",
            imp_url: "/imp?rid=req_sec_app",
            creative: { title: "Try Cloud DB", brand_name: "CloudDB" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      }
      return new Response(null, { status: 204, headers: { "x-adviverse-nofill": "no_fill" } })
    }

    const result = await fetchAdviverseDisplayAd(
      {
        token: "tk_primary",
        fallbackTokens: ["tk_secondary"],
        appDomain: "https://sutradhar-portal.vercel.app",
        bundleId: "ai.sutradhar.desktop",
      },
      mockFetch,
    )

    expect(result.ok).toBe(true)
    expect(result.tokenUsed).toBe("tk_secondary")
    expect(result.strategy).toBe("app")
    expect(urls.length).toBe(4)
    expect(origins[0]).toBe("https://sutradhar-portal.vercel.app")
    expect(origins[1]).toBeUndefined()
    expect(origins[2]).toBe("https://sutradhar-portal.vercel.app")
    expect(origins[3]).toBeUndefined()
  })

  test("dispatches beacons only to adviverse.com hosts with clean origin headers", async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = []
    const mockFetch = async (input: string | URL, init?: RequestInit) => {
      calls.push({ url: String(input), headers: (init?.headers ?? {}) as Record<string, string> })
      return new Response(null, { status: 204 })
    }

    expect(
      await sendAdviverseBeacon(
        "https://serve.adviverse.com/imp?rid=123",
        "https://sutradhar-portal.vercel.app",
        mockFetch,
      ),
    ).toBe(true)
    expect(calls.length).toBe(1)
    expect(calls[0].headers.Origin).toBe("https://sutradhar-portal.vercel.app")

    expect(await sendAdviverseBeacon("https://evil.example/imp", "https://sutradhar-portal.vercel.app", mockFetch)).toBe(
      false,
    )
    expect(calls.length).toBe(1)
  })
})
