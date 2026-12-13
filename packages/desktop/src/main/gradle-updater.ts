import { createHash } from "node:crypto"
import { execFile, spawn } from "node:child_process"
import { createReadStream, createWriteStream } from "node:fs"
import { mkdir, open, readdir, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Readable, Transform } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { ReadableStream } from "node:stream/web"
import { promisify } from "node:util"

const execFileAsync = promisify(execFile)

const DEFAULT_ADMIN_URL = "https://sutradhar-admin.vercel.app"
const LOCAL_ADMIN_URL = "http://127.0.0.1:3099"
const DEFAULT_MIN_EXE_BYTES = 5 * 1024 * 1024

export interface AdminGradleRelease {
  readonly gradleVersion: string
  readonly winExeUrl?: string
  readonly winExeName?: string
  readonly winExeSha256?: string
  readonly macDmgUrl?: string
  readonly macDmgName?: string
  readonly releaseNotes?: string
  readonly mandatory?: boolean
  readonly updatedAt?: number
}

export interface InstallerCacheMeta {
  readonly url: string
  readonly version: string
  readonly updatedAt?: number
  readonly etag?: string
  readonly contentLength?: number
  readonly sha256?: string
}

export interface DownloadedInstallerResult {
  readonly path: string
  readonly sha256: string
  readonly bytes: number
  readonly etag?: string
  readonly fromCache: boolean
}

function parseVersionTokens(version: string): number[] {
  const cleaned = version.trim().replace(/^v/i, "").split(/[-+]/)[0] ?? ""
  const parts = cleaned
    .split(".")
    .map((token) => Number.parseInt(token.replace(/[^0-9]/g, ""), 10))
    .filter((num) => !Number.isNaN(num))
  return parts.length > 0 ? parts : [0]
}

/**
 * Returns < 0 when `currentVersion` is older than `remoteVersion`,
 * 0 when equal, and > 0 when `currentVersion` is newer.
 */
export function compareGradleVersions(currentVersion: string, remoteVersion: string): number {
  const left = parseVersionTokens(currentVersion)
  const right = parseVersionTokens(remoteVersion)
  const len = Math.max(left.length, right.length)
  for (let i = 0; i < len; i++) {
    const a = left[i] ?? 0
    const b = right[i] ?? 0
    if (a < b) return -1
    if (a > b) return 1
  }
  return 0
}

export function selectPlatformInstaller(
  release: AdminGradleRelease,
  platform: NodeJS.Platform = process.platform,
): { url: string; filename: string; sha256?: string } | undefined {
  if (platform === "win32") {
    const url = release.winExeUrl?.trim()
    if (!url) return undefined
    const filename = release.winExeName?.trim() || `Sutradhar-Setup-${release.gradleVersion}.exe`
    return { url, filename, sha256: release.winExeSha256?.trim().toLowerCase() || undefined }
  }
  if (platform === "darwin") {
    const url = release.macDmgUrl?.trim()
    if (!url) return undefined
    const filename = release.macDmgName?.trim() || `Sutradhar-${release.gradleVersion}.dmg`
    return { url, filename }
  }
  return undefined
}

export async function resolveAdminBaseUrl(): Promise<string> {
  const configured = process.env.SUTRADHAR_ADMIN_URL?.trim().replace(/\/+$/, "")
  if (configured) return configured

  const localReachable = await fetch(`${LOCAL_ADMIN_URL}/api/releases/latest`, {
    method: "OPTIONS",
    signal: AbortSignal.timeout(350),
  })
    .then((res) => res.ok || res.status < 500)
    .catch(() => false)

  return localReachable ? LOCAL_ADMIN_URL : DEFAULT_ADMIN_URL
}

export async function fetchLatestAdminGradleRelease(baseUrl?: string): Promise<AdminGradleRelease | undefined> {
  const adminBase = (baseUrl || (await resolveAdminBaseUrl())).replace(/\/+$/, "")
  const res = await fetch(`${adminBase}/api/releases/latest?t=${Date.now()}`, {
    headers: { Accept: "application/json", "Cache-Control": "no-cache" },
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  }).catch(() => undefined)
  if (!res?.ok) return undefined
  const data = (await res.json().catch(() => undefined)) as AdminGradleRelease | undefined
  if (!data || typeof data.gradleVersion !== "string" || !data.gradleVersion.trim()) return undefined
  return data
}

async function computeFileSha256(filePath: string): Promise<string> {
  const hash = createHash("sha256")
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(filePath)
    stream.on("data", (chunk) => hash.update(chunk))
    stream.on("error", reject)
    stream.on("end", resolve)
  })
  return hash.digest("hex").toLowerCase()
}

async function readHeadBytes(filePath: string, length = 128): Promise<Buffer> {
  const handle = await open(filePath, "r")
  try {
    const buf = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buf, 0, length, 0)
    return buf.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

function validateDownloadedHeader(head: Buffer, filename: string): string | undefined {
  const textPrefix = head.toString("utf8").trimStart().toLowerCase()
  if (textPrefix.startsWith("<!doctype") || textPrefix.startsWith("<html") || textPrefix.startsWith("<?xml")) {
    return "Downloaded installer returned HTML/XML instead of an executable binary"
  }
  if (textPrefix.startsWith("version https://git-lfs.github.com/spec/")) {
    return "Downloaded installer is a Git LFS pointer text file instead of the binary"
  }
  if (filename.toLowerCase().endsWith(".exe")) {
    if (head.length < 2 || head[0] !== 0x4d || head[1] !== 0x5a) {
      return "Downloaded .exe file is missing the Windows PE (MZ) executable header"
    }
  }
  return undefined
}

async function inspectWindowsExeVersion(installerPath: string): Promise<string | undefined> {
  if (process.platform !== "win32" || !installerPath.toLowerCase().endsWith(".exe")) return undefined
  try {
    const escaped = installerPath.replace(/'/g, "''")
    const { stdout } = await execFileAsync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-WindowStyle",
        "Hidden",
        "-Command",
        `$vi = (Get-Item -LiteralPath '${escaped}').VersionInfo; if ($vi.ProductVersion) { $vi.ProductVersion } elseif ($vi.FileVersion) { $vi.FileVersion }`,
      ],
      { windowsHide: true, timeout: 5_000 },
    )
    const raw = String(stdout || "").trim()
    if (!raw || !/^\d+(\.\d+)+/.test(raw)) return undefined
    // Ignore placeholder 0.0.0.0 versions on unsigned/custom NSIS wrappers
    const parsed = parseVersionTokens(raw)
    if (parsed.every((n) => n === 0)) return undefined
    return raw
  } catch {
    return undefined
  }
}

async function probeRemoteMetadata(
  url: string,
): Promise<{ etag?: string; contentLength?: number; contentType?: string } | undefined> {
  try {
    const res = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(6_000),
    })
    if (!res.ok) return undefined
    const etag = res.headers.get("etag")?.trim() || undefined
    const rawLen = Number(res.headers.get("content-length") || "0")
    const contentLength = Number.isFinite(rawLen) && rawLen > 0 ? rawLen : undefined
    const contentType = res.headers.get("content-type")?.trim().toLowerCase() || undefined
    return { etag, contentLength, contentType }
  } catch {
    return undefined
  }
}

async function hasValidCachedInstaller(input: {
  dest: string
  metaPath: string
  expectedUrl: string
  expectedVersion: string
  expectedUpdatedAt?: number
  expectedSha256?: string
  remoteEtag?: string
  remoteContentLength?: number
  minBytes: number
  filename: string
}): Promise<InstallerCacheMeta | undefined> {
  const [fileStat, rawMeta] = await Promise.all([
    stat(input.dest).catch(() => undefined),
    readFile(input.metaPath, "utf8").catch(() => undefined),
  ])
  if (!fileStat?.isFile() || fileStat.size <= 0 || fileStat.size < input.minBytes || !rawMeta) {
    return undefined
  }

  let parsed: InstallerCacheMeta
  try {
    parsed = JSON.parse(rawMeta) as InstallerCacheMeta
  } catch {
    return undefined
  }

  if (parsed.url !== input.expectedUrl || parsed.version !== input.expectedVersion) {
    return undefined
  }
  if (input.expectedUpdatedAt && parsed.updatedAt !== input.expectedUpdatedAt) {
    return undefined
  }
  if (input.expectedSha256 && parsed.sha256 !== input.expectedSha256) {
    return undefined
  }
  if (input.remoteEtag && parsed.etag && parsed.etag !== input.remoteEtag) {
    return undefined
  }
  if (input.remoteContentLength && fileStat.size !== input.remoteContentLength) {
    return undefined
  }

  const head = await readHeadBytes(input.dest).catch(() => Buffer.alloc(0))
  if (validateDownloadedHeader(head, input.filename)) {
    return undefined
  }
  return parsed
}

export async function clearCachedInstaller(tempRoot: string, version?: string): Promise<void> {
  const base = join(tempRoot, "sutradhar-gradle-updates")
  if (version) {
    const cleanVersion = version.trim().replace(/[^a-zA-Z0-9._-]/g, "-") || "latest"
    await rm(join(base, cleanVersion), { recursive: true, force: true }).catch(() => undefined)
    return
  }
  await rm(base, { recursive: true, force: true }).catch(() => undefined)
}

export async function pruneStaleUpdateCaches(tempRoot: string, currentVersion: string): Promise<void> {
  const base = join(tempRoot, "sutradhar-gradle-updates")
  const entries = await readdir(base, { withFileTypes: true }).catch(() => [])
  await Promise.all(
    entries.map(async (entry) => {
      if (entry.isDirectory()) {
        if (/^\d+(\.\d+)*$/.test(entry.name) && compareGradleVersions(entry.name, currentVersion) <= 0) {
          await rm(join(base, entry.name), { recursive: true, force: true }).catch(() => undefined)
        }
        return
      }
      // Clean up legacy loose .exe files in root of sutradhar-gradle-updates
      if (entry.isFile() && /\.(exe|dmg|part)$/i.test(entry.name)) {
        await unlink(join(base, entry.name)).catch(() => undefined)
      }
    }),
  )
}

export async function downloadAdminInstaller(input: {
  tempRoot: string
  version: string
  url: string
  filename: string
  updatedAt?: number
  expectedSha256?: string
  currentVersion?: string
  forceFresh?: boolean
  minBytes?: number
  skipRemoteProbe?: boolean
  verifyExeVersion?: boolean
  onProgress?: (percent: number | undefined) => void
}): Promise<string> {
  const detailed = await downloadAdminInstallerDetailed(input)
  return detailed.path
}

export async function downloadAdminInstallerDetailed(input: {
  tempRoot: string
  version: string
  url: string
  filename: string
  updatedAt?: number
  expectedSha256?: string
  currentVersion?: string
  forceFresh?: boolean
  minBytes?: number
  skipRemoteProbe?: boolean
  verifyExeVersion?: boolean
  onProgress?: (percent: number | undefined) => void
}): Promise<DownloadedInstallerResult> {
  const cleanVersion = input.version.trim().replace(/[^a-zA-Z0-9._-]/g, "-") || "latest"
  const dir = join(input.tempRoot, "sutradhar-gradle-updates", cleanVersion)
  await mkdir(dir, { recursive: true })
  const safeName = input.filename.replace(/[^a-zA-Z0-9._-]/g, "-")
  const dest = join(dir, safeName)
  const metaPath = `${dest}.meta.json`
  const minBytes = input.minBytes ?? (safeName.toLowerCase().endsWith(".exe") ? DEFAULT_MIN_EXE_BYTES : 1)

  const remoteMeta = input.skipRemoteProbe ? undefined : await probeRemoteMetadata(input.url)

  if (!input.forceFresh) {
    const cached = await hasValidCachedInstaller({
      dest,
      metaPath,
      expectedUrl: input.url,
      expectedVersion: input.version,
      expectedUpdatedAt: input.updatedAt,
      expectedSha256: input.expectedSha256,
      remoteEtag: remoteMeta?.etag,
      remoteContentLength: remoteMeta?.contentLength,
      minBytes,
      filename: safeName,
    })
    if (cached) {
      const fileStat = await stat(dest)
      const sha256 = cached.sha256 || (await computeFileSha256(dest))
      input.onProgress?.(100)
      return {
        path: dest,
        sha256,
        bytes: fileStat.size,
        etag: cached.etag,
        fromCache: true,
      }
    }
  }

  // Delete stale file before downloading fresh
  await Promise.all([unlink(dest).catch(() => undefined), unlink(metaPath).catch(() => undefined)])

  const res = await fetch(input.url, {
    redirect: "follow",
    cache: "no-store",
    headers: { "Cache-Control": "no-cache" },
  })
  if (!res.ok || !res.body) {
    throw new Error(`Failed to download installer (${res.status})`)
  }

  const contentType = (res.headers.get("content-type") || "").toLowerCase()
  if (contentType.includes("text/html")) {
    throw new Error("Installer URL returned an HTML page instead of a downloadable binary")
  }

  const contentLength = Number(res.headers.get("content-length") || "0")
  const responseEtag = res.headers.get("etag")?.trim() || remoteMeta?.etag
  let downloaded = 0
  let lastPercent = -1
  const hash = createHash("sha256")
  const partPath = `${dest}.${Date.now()}.part`
  const tracker = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      downloaded += chunk.length
      hash.update(chunk)
      if (contentLength > 0 && input.onProgress) {
        const nextPercent = Math.min(99, Math.floor((downloaded / contentLength) * 100))
        if (nextPercent !== lastPercent) {
          lastPercent = nextPercent
          input.onProgress(nextPercent)
        }
      }
      callback(null, chunk)
    },
  })

  try {
    const nodeStream = Readable.fromWeb(res.body as unknown as ReadableStream)
    await pipeline(nodeStream, tracker, createWriteStream(partPath))

    if (contentLength > 0 && downloaded !== contentLength) {
      throw new Error(`Installer download truncated (${downloaded} of ${contentLength} bytes)`)
    }
    if (downloaded < minBytes) {
      throw new Error(`Downloaded installer is unexpectedly small (${downloaded} bytes)`)
    }

    const head = await readHeadBytes(partPath)
    const headerErr = validateDownloadedHeader(head, safeName)
    if (headerErr) {
      throw new Error(headerErr)
    }

    const sha256 = hash.digest("hex").toLowerCase()
    if (input.expectedSha256 && sha256 !== input.expectedSha256.toLowerCase()) {
      throw new Error(`Installer SHA-256 mismatch (expected ${input.expectedSha256}, got ${sha256})`)
    }

    if (input.verifyExeVersion !== false && input.currentVersion && safeName.toLowerCase().endsWith(".exe")) {
      const exeVersion = await inspectWindowsExeVersion(partPath)
      if (exeVersion && compareGradleVersions(exeVersion, input.currentVersion) <= 0) {
        throw new Error(
          `Downloaded installer is still version ${exeVersion} (expected newer than ${input.currentVersion})`,
        )
      }
    }

    await rename(partPath, dest)
    const meta: InstallerCacheMeta = {
      url: input.url,
      version: input.version,
      updatedAt: input.updatedAt,
      etag: responseEtag,
      contentLength: downloaded,
      sha256,
    }
    await writeFile(metaPath, JSON.stringify(meta), "utf8").catch(() => undefined)
    input.onProgress?.(100)
    return {
      path: dest,
      sha256,
      bytes: downloaded,
      etag: responseEtag,
      fromCache: false,
    }
  } catch (error) {
    await unlink(partPath).catch(() => undefined)
    throw error
  }
}

export async function launchAdminInstaller(input: {
  installerPath: string
  stopSidecars?: () => Promise<void>
}): Promise<boolean> {
  const { app, shell } = await import("electron")
  const { setAppQuitting } = await import("./windows")

  if (process.platform === "win32") {
    setAppQuitting()
    if (input.stopSidecars) {
      await input.stopSidecars().catch(() => undefined)
    }
    // Wait for this Sutradhar.exe PID to fully exit before starting the NSIS installer
    // so NSIS never hits a file-lock error overwriting the running executable.
    const escapedPath = input.installerPath.replace(/'/g, "''")
    const pid = process.pid
    const psScript = [
      `$deadline = (Get-Date).AddSeconds(15)`,
      `while ((Get-Date) -lt $deadline) { if (-not (Get-Process -Id ${pid} -ErrorAction SilentlyContinue)) { break }; Start-Sleep -Milliseconds 250 }`,
      `Start-Sleep -Milliseconds 350`,
      `Start-Process -FilePath '${escapedPath}'`,
    ].join("; ")

    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", psScript],
      {
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      },
    )
    child.unref()
    app.quit()
    return true
  }

  if (process.platform === "darwin") {
    await shell.openPath(input.installerPath)
    return true
  }

  return false
}

export async function checkAndApplyAdminGradleUpdate(input: {
  stopSidecars: () => Promise<void>
  logger: {
    log: (message: string, meta?: unknown) => void
    warn: (message: string, meta?: unknown) => void
    error: (message: string, meta?: unknown) => void
  }
  currentVersion?: string
  adminBaseUrl?: string
}): Promise<{ updated: boolean; targetGradle?: string }> {
  const { app } = await import("electron")

  const forceInDev = process.env.SUTRADHAR_FORCE_GRADLE_UPDATE === "1"
  if (!app.isPackaged && !forceInDev) {
    return { updated: false }
  }

  const localGradle = (input.currentVersion || app.getVersion() || "1.0.2").trim()
  const release = await fetchLatestAdminGradleRelease(input.adminBaseUrl)
  if (!release) return { updated: false }

  const remoteGradle = release.gradleVersion.trim()
  if (compareGradleVersions(localGradle, remoteGradle) >= 0) {
    input.logger.log("gradle version up-to-date", { localGradle, remoteGradle })
    return { updated: false, targetGradle: remoteGradle }
  }

  const installer = selectPlatformInstaller(release)
  if (!installer) {
    input.logger.warn("newer gradle version found in admin but no platform installer URL configured", {
      localGradle,
      remoteGradle,
      platform: process.platform,
    })
    return { updated: false, targetGradle: remoteGradle }
  }

  input.logger.log("downloading newer gradle installer from admin", {
    localGradle,
    remoteGradle,
    url: installer.url,
  })

  try {
    const tempRoot = typeof app.getPath === "function" ? app.getPath("temp") : tmpdir()
    const installerPath = await downloadAdminInstaller({
      tempRoot,
      version: remoteGradle,
      url: installer.url,
      filename: installer.filename,
      updatedAt: release.updatedAt,
      expectedSha256: installer.sha256,
      currentVersion: localGradle,
    })
    input.logger.log("downloaded new gradle installer, launching reinstall", {
      installerPath,
      remoteGradle,
    })

    const launched = await launchAdminInstaller({
      installerPath,
      stopSidecars: input.stopSidecars,
    })
    if (launched) {
      return { updated: true, targetGradle: remoteGradle }
    }
  } catch (error) {
    input.logger.error("gradle auto-update failed", {
      localGradle,
      remoteGradle,
      error: error instanceof Error ? error.message : String(error),
    })
  }

  return { updated: false, targetGradle: remoteGradle }
}
