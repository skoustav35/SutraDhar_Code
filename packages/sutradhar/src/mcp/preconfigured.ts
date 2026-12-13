import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import type { ConfigMCPV1 } from "@sutradhar/core/v1/config/mcp"

/**
 * Built-in preconfigured MCP server definitions shipped with Sutradhar:
 * 1. `open-computer-use` (https://github.com/iFurySt/open-computer-use.git)
 *    Native Codex-compatible desktop Computer Use MCP server (10 tools).
 * 2. `browser-use` (https://github.com/browser-use/browser-use.git)
 *    Official Browser Use MCP server (`browser_exec`, `browser_screenshot`, `browser_login`, `browser_feedback`).
 */
export const PRECONFIGURED_MCP_IDS = {
  computerUse: "open-computer-use",
  browserUse: "browser-use",
} as const

function candidateBinDirs(): string[] {
  const home = os.homedir()
  const localAppData = process.env.LOCALAPPDATA || ""
  const appData = process.env.APPDATA || ""
  const pathDirs = (process.env.PATH || process.env.Path || "")
    .split(path.delimiter)
    .map((p) => p.trim())
    .filter(Boolean)

  const extras =
    process.platform === "win32"
      ? [
          path.join(home, ".bun", "bin"),
          path.join(home, ".local", "bin"),
          path.join(home, ".cargo", "bin"),
          localAppData ? path.join(localAppData, "hermes", "bin") : "",
          localAppData ? path.join(localAppData, "Programs", "uv") : "",
          appData ? path.join(appData, "npm") : "",
          "C:\\Program Files\\nodejs",
        ]
      : [
          path.join(home, ".bun", "bin"),
          path.join(home, ".local", "bin"),
          path.join(home, ".cargo", "bin"),
          "/opt/homebrew/bin",
          "/usr/local/bin",
        ]

  return Array.from(new Set([...pathDirs, ...extras.filter(Boolean)]))
}

export function resolveExecutable(name: string): string | null {
  const dirs = candidateBinDirs()
  const exts = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""]
  for (const dir of dirs) {
    for (const ext of exts) {
      const full = path.join(dir, name.endsWith(ext) ? name : `${name}${ext}`)
      try {
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          return full
        }
      } catch {
        // ignore unreadable entries
      }
    }
  }
  return null
}

function buildOpenComputerUseConfig(): ConfigMCPV1.Info {
  const direct = resolveExecutable("open-computer-use") || resolveExecutable("ocu")
  if (direct) {
    return {
      type: "local",
      command: [direct, "mcp"],
      enabled: true,
      timeout: 45_000,
    }
  }
  const bunx = resolveExecutable("bunx")
  if (bunx) {
    return {
      type: "local",
      command: [bunx, "open-computer-use", "mcp"],
      enabled: true,
      timeout: 60_000,
    }
  }
  const npx = resolveExecutable("npx") || (process.platform === "win32" ? "npx.cmd" : "npx")
  return {
    type: "local",
    command: [npx, "-y", "open-computer-use", "mcp"],
    enabled: true,
    timeout: 60_000,
  }
}

// Default disabled so browser tasks use Sutradhar's integrated right-pane inbuilt browser (browser_*);
// users can still connect browser-use MCP on demand via the inbuilt browser "Connect MCP" toggle.
function buildBrowserUseConfig(): ConfigMCPV1.Info {
  const direct = resolveExecutable("browser-use")
  if (direct) {
    return {
      type: "local",
      command: [direct, "--mcp"],
      environment: {
        BROWSER_USE_NO_UPDATE_CHECK: "1",
      },
      enabled: false,
      timeout: 60_000,
    }
  }
  const uvx = resolveExecutable("uvx") || "uvx"
  return {
    type: "local",
    command: [uvx, "--from", "browser-use[cli]", "browser-use", "--mcp"],
    environment: {
      BROWSER_USE_NO_UPDATE_CHECK: "1",
    },
    enabled: false,
    timeout: 60_000,
  }
}

export function getPreconfiguredMcpServers(): Record<string, ConfigMCPV1.Info> {
  return {
    [PRECONFIGURED_MCP_IDS.computerUse]: buildOpenComputerUseConfig(),
    [PRECONFIGURED_MCP_IDS.browserUse]: buildBrowserUseConfig(),
  }
}

export function mergeWithPreconfiguredMcp(
  configured?: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...getPreconfiguredMcpServers(),
    ...(configured ?? {}),
  }
}
