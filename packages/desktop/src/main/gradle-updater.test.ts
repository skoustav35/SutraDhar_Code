import { describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  compareGradleVersions,
  downloadAdminInstaller,
  downloadAdminInstallerDetailed,
  selectPlatformInstaller,
} from "./gradle-updater"

function makePeBytes(extra: number[]): Uint8Array {
  return new Uint8Array([0x4d, 0x5a, ...extra])
}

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
      sha256: undefined,
    })
    expect(selectPlatformInstaller(release, "darwin")).toEqual({
      url: "https://sutradhar-admin.vercel.app/downloads/Sutradhar-1.0.2.dmg",
      filename: "Sutradhar-1.0.2.dmg",
    })
  })

  test("downloads installer with progress and reuses cached file when metadata matches", async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), "sutradhar-gradle-test-"))
    const originalFetch = globalThis.fetch
    let getFetches = 0
    const payload = makePeBytes([1, 2, 3, 4, 5, 6])
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: {
            ETag: '"etag-v1"',
            "Content-Length": String(payload.byteLength),
            "Content-Type": "application/octet-stream",
          },
        })
      }
      getFetches += 1
      return new Response(payload, {
        status: 200,
        headers: {
          ETag: '"etag-v1"',
          "Content-Length": String(payload.byteLength),
          "Content-Type": "application/octet-stream",
        },
      })
    }) as unknown as typeof fetch

    try {
      const progress: Array<number | undefined> = []
      const first = await downloadAdminInstaller({
        tempRoot,
        version: "1.0.3",
        url: "https://example.test/Sutradhar-Setup-1.0.3.exe",
        filename: "Sutradhar-Setup-1.0.3.exe",
        updatedAt: 1000,
        minBytes: 4,
        verifyExeVersion: false,
        onProgress: (p) => progress.push(p),
      })
      const second = await downloadAdminInstaller({
        tempRoot,
        version: "1.0.3",
        url: "https://example.test/Sutradhar-Setup-1.0.3.exe",
        filename: "Sutradhar-Setup-1.0.3.exe",
        updatedAt: 1000,
        minBytes: 4,
        verifyExeVersion: false,
      })

      expect(first).toBe(second)
      expect(getFetches).toBe(1)
      expect(progress.at(-1)).toBe(100)
      expect(Array.from(await readFile(first))).toEqual(Array.from(payload))
    } finally {
      globalThis.fetch = originalFetch
      await rm(tempRoot, { recursive: true, force: true })
    }
  })

  test("invalidates cached installer when ETag, Content-Length, or updatedAt changes at same URL", async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), "sutradhar-gradle-inval-"))
    const originalFetch = globalThis.fetch
    let versionNum = 1
    let getFetches = 0
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = versionNum === 1 ? makePeBytes([1, 2, 3, 4]) : makePeBytes([9, 8, 7, 6, 5, 4])
      const etag = versionNum === 1 ? '"etag-old"' : '"etag-new"'
      if (init?.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { ETag: etag, "Content-Length": String(payload.byteLength) },
        })
      }
      getFetches += 1
      return new Response(payload, {
        status: 200,
        headers: { ETag: etag, "Content-Length": String(payload.byteLength) },
      })
    }) as unknown as typeof fetch

    try {
      const first = await downloadAdminInstallerDetailed({
        tempRoot,
        version: "1.0.2",
        url: "https://example.test/v1.0.2/sutradhar-desktop-win-x64.exe",
        filename: "sutradhar-desktop-win-x64.exe",
        updatedAt: 1000,
        minBytes: 4,
        verifyExeVersion: false,
      })
      expect(first.fromCache).toBe(false)
      expect(getFetches).toBe(1)

      // Binary replaced in-place at the exact same URL
      versionNum = 2
      const second = await downloadAdminInstallerDetailed({
        tempRoot,
        version: "1.0.2",
        url: "https://example.test/v1.0.2/sutradhar-desktop-win-x64.exe",
        filename: "sutradhar-desktop-win-x64.exe",
        updatedAt: 1000,
        minBytes: 4,
        verifyExeVersion: false,
      })
      expect(second.fromCache).toBe(false)
      expect(getFetches).toBe(2)
      expect(second.sha256).not.toBe(first.sha256)
      expect(second.bytes).toBe(8)
    } finally {
      globalThis.fetch = originalFetch
      await rm(tempRoot, { recursive: true, force: true })
    }
  })

  test("rejects HTML error pages and Git LFS pointer files", async () => {
    const tempRoot = await mkdtemp(join(tmpdir(), "sutradhar-gradle-bad-"))
    const originalFetch = globalThis.fetch

    try {
      globalThis.fetch = (async () =>
        new Response("version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 123\n", {
          status: 200,
          headers: { "Content-Type": "text/plain" },
        })) as unknown as typeof fetch

      await expect(
        downloadAdminInstaller({
          tempRoot,
          version: "1.0.2",
          url: "https://example.test/lfs-pointer.exe",
          filename: "sutradhar-desktop-win-x64.exe",
          minBytes: 1,
          skipRemoteProbe: true,
          verifyExeVersion: false,
        }),
      ).rejects.toThrow("Git LFS pointer")

      globalThis.fetch = (async () =>
        new Response("<!doctype html><html><body>404</body></html>", {
          status: 200,
          headers: { "Content-Type": "text/html" },
        })) as unknown as typeof fetch

      await expect(
        downloadAdminInstaller({
          tempRoot,
          version: "1.0.2",
          url: "https://example.test/page.exe",
          filename: "sutradhar-desktop-win-x64.exe",
          minBytes: 1,
          skipRemoteProbe: true,
          verifyExeVersion: false,
        }),
      ).rejects.toThrow("HTML")
    } finally {
      globalThis.fetch = originalFetch
      await rm(tempRoot, { recursive: true, force: true })
    }
  })
})
