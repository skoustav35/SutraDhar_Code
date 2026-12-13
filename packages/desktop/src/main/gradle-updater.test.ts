import { describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { compareGradleVersions, downloadAdminInstaller, selectPlatformInstaller } from "./gradle-updater"

describe("gradle-updater", () => {
  test("compares gradle version numbers accurately", () => {
    expect(compareGradleVersions("1.0.0", "1.0.0")).toBe(0)
    expect(compareGradleVersions("1.0.0", "1.0.1")).toBe(-1)
    expect(compareGradleVersions("1.0.0", "2.0.0")).toBe(-1)
    expect(compareGradleVersions("1.2.0", "1.1.9")).toBe(1)
    expect(compareGradleVersions("1.0.0-local", "1.0.1")).toBe(-1)
  })

  test("selects the matching platform installer URL and default filename", () => {
    const release = {
      gradleVersion: "1.0.2",
      winExeUrl: "https://sutradhar-admin.vercel.app/downloads/Sutradhar-Setup-1.0.2.exe",
      macDmgUrl: "https://sutradhar-admin.vercel.app/downloads/Sutradhar-1.0.2.dmg",
    }

    expect(selectPlatformInstaller(release, "win32")).toEqual({
      url: "https://sutradhar-admin.vercel.app/downloads/Sutradhar-Setup-1.0.2.exe",
      filename: "Sutradhar-Setup-1.0.2.exe",
    })
    expect(selectPlatformInstaller(release, "darwin")).toEqual({
      url: "https://sutradhar-admin.vercel.app/downloads/Sutradhar-1.0.2.dmg",
      filename: "Sutradhar-1.0.2.dmg",
    })
  })

  test("downloads installer with progress and reuses cached file on repeat checks", async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), "sutradhar-gradle-test-"))
    const originalFetch = globalThis.fetch
    let fetches = 0
    globalThis.fetch = (async () => {
      fetches += 1
      const payload = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])
      return new Response(payload, {
        status: 200,
        headers: { "Content-Length": String(payload.byteLength) },
      })
    }) as unknown as typeof fetch

    try {
      const progress: Array<number | undefined> = []
      const first = await downloadAdminInstaller({
        tempRoot,
        version: "1.0.3",
        url: "https://example.test/Sutradhar-Setup-1.0.3.exe",
        filename: "Sutradhar-Setup-1.0.3.exe",
        onProgress: (p) => progress.push(p),
      })
      const second = await downloadAdminInstaller({
        tempRoot,
        version: "1.0.3",
        url: "https://example.test/Sutradhar-Setup-1.0.3.exe",
        filename: "Sutradhar-Setup-1.0.3.exe",
      })

      expect(first).toBe(second)
      expect(fetches).toBe(1)
      expect(progress.at(-1)).toBe(100)
      expect(Array.from(await readFile(first))).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    } finally {
      globalThis.fetch = originalFetch
      await rm(tempRoot, { recursive: true, force: true })
    }
  })
})
