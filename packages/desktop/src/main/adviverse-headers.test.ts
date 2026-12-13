import { describe, expect, test } from "bun:test"
import { applyAdviverseRequestHeaders, applyAdviverseResponseHeaders } from "./adviverse-headers"

describe("adviverse-headers", () => {
  test("rewrites oc://renderer Origin and Referer to page origin for web-mode ad requests", () => {
    const headers: Record<string, string> = {
      Origin: "oc://renderer",
      Referer: "oc://renderer/index.html",
      Accept: "application/json",
    }
    const handled = applyAdviverseRequestHeaders(
      "https://serve.adviverse.com/ad?tag=tk_abc&client=web&page=https%3A%2F%2Fsutradhar-portal.vercel.app",
      headers,
    )
    expect(handled).toBe(true)
    expect(headers.Origin).toBe("https://sutradhar-portal.vercel.app")
    expect(headers.Referer).toBe("https://sutradhar-portal.vercel.app/")
    expect(headers.Accept).toBe("application/json")
  })

  test("strips oc://renderer Origin and Referer for app/bundle mode and beacons", () => {
    const headers: Record<string, string> = {
      origin: "oc://renderer",
      referer: "oc://renderer/index.html",
    }
    const handled = applyAdviverseRequestHeaders(
      "https://serve.adviverse.com/ad?tag=tk_abc&client=app&bundle=ai.sutradhar.desktop&platform=windows",
      headers,
    )
    expect(handled).toBe(true)
    expect(headers.origin).toBeUndefined()
    expect(headers.Origin).toBeUndefined()
    expect(headers.referer).toBeUndefined()
    expect(headers.Referer).toBeUndefined()
  })

  test("does not touch non-adviverse URLs", () => {
    const headers: Record<string, string> = {
      Origin: "oc://renderer",
    }
    const handled = applyAdviverseRequestHeaders("https://api.example.com/v1/chat", headers)
    expect(handled).toBe(false)
    expect(headers.Origin).toBe("oc://renderer")
  })

  test("overwrites restrictive CORS headers on adviverse responses", () => {
    const responseHeaders: Record<string, string[]> = {
      "access-control-allow-origin": ["https://sutradhar-portal.vercel.app"],
    }
    const handled = applyAdviverseResponseHeaders("https://serve.adviverse.com/ad?tag=tk_abc", responseHeaders)
    expect(handled).toBe(true)
    expect(responseHeaders["Access-Control-Allow-Origin"]).toEqual(["*"])
    expect(responseHeaders["Access-Control-Allow-Methods"]).toEqual(["GET, POST, OPTIONS"])
  })
})
