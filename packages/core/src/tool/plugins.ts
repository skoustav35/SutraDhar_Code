export * as PreinstalledPluginTools from "./plugins"

import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, type Dirent } from "node:fs"
import { extname, join, relative, resolve } from "node:path"
import { ToolFailure } from "@sutradhar/llm"
import { Effect, Layer, Schema } from "effect"
import { makeLocationNode } from "../effect/app-node"
import { Location } from "../location"
import { ToolRegistry } from "./registry"
import { Tool } from "./tool"
import { Tools } from "./tools"

const IGNORED_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "out",
  ".turbo",
  "coverage",
  "graphify-out",
  ".venv",
  "__pycache__",
  "target",
])

const CODE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs", ".java", ".kt"])

function detectMagic(buf: Buffer, filePath: string): string {
  if (buf.length >= 4) {
    if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return "ELF binary (Linux/Android)"
    if (buf[0] === 0x4d && buf[1] === 0x5a) return "PE/COFF executable/DLL (Windows)"
    if (
      (buf[0] === 0xfe && buf[1] === 0xed && buf[2] === 0xfa && (buf[3] === 0xce || buf[3] === 0xcf)) ||
      (buf[0] === 0xcf && buf[1] === 0xfa && buf[2] === 0xed && buf[3] === 0xfe)
    ) {
      return "Mach-O binary (macOS/iOS)"
    }
    if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
      const ext = extname(filePath).toLowerCase()
      if (ext === ".apk" || ext === ".aab") return "Android Package (ZIP/APK/AAB)"
      if (ext === ".jar") return "Java Archive (JAR)"
      return "ZIP archive"
    }
    if (buf[0] === 0x64 && buf[1] === 0x65 && buf[2] === 0x78 && buf[3] === 0x0a) return "Android Dalvik DEX"
  }
  const ext = extname(filePath).toLowerCase()
  if (ext === ".asar") return "Electron ASAR archive"
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return "JavaScript bundle/source"
  if (ext === ".json") return "JSON document"
  return `File (${ext || "binary/unknown"})`
}

export function runRaeInspect(baseDir: string, targetPath: string, extractStrings = true, maxStrings = 60): string {
  const full = resolve(baseDir, targetPath)
  if (!existsSync(full)) throw new Error(`Target path not found: ${full}`)
  const st = statSync(full)
  if (st.isDirectory()) {
    const entries = readdirSync(full, { withFileTypes: true }).slice(0, 80)
    return [
      `RAE Directory Triage: ${full}`,
      `Entries (${entries.length}):`,
      ...entries.map((e) => `  ${e.isDirectory() ? "[dir]" : "[file]"} ${e.name}`),
    ].join("\n")
  }
  const maxRead = Math.min(st.size, 2 * 1024 * 1024)
  const raw = readFileSync(full).subarray(0, maxRead)
  const sha256 = createHash("sha256").update(raw).digest("hex")
  const kind = detectMagic(raw, full)
  const lines = [
    `RAE Artifact Inspection: ${full}`,
    `Type: ${kind}`,
    `Size: ${st.size} bytes (inspected first ${maxRead} bytes)`,
    `SHA-256 (prefix): ${sha256}`,
  ]

  if (extractStrings) {
    const text = raw.toString("latin1")
    const urls = [...new Set(text.match(/https?:\/\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]{6,140}/g) ?? [])].slice(0, 25)
    const apiPaths = [...new Set(text.match(/\/api\/[a-zA-Z0-9._/-]{2,80}/g) ?? [])].slice(0, 25)
    const printable = [...new Set(text.match(/[ -~]{8,90}/g) ?? [])]
      .filter((s) => /[a-zA-Z]{3,}/.test(s))
      .slice(0, Math.max(10, Math.min(120, maxStrings)))

    if (urls.length > 0) lines.push("", `Detected URLs (${urls.length}):`, ...urls.map((u) => `  - ${u}`))
    if (apiPaths.length > 0) lines.push("", `Detected API Routes (${apiPaths.length}):`, ...apiPaths.map((p) => `  - ${p}`))
    if (printable.length > 0) {
      lines.push("", `Sample Printable Strings (${printable.length}):`, ...printable.slice(0, 40).map((s) => `  ${s}`))
    }
  }
  return lines.join("\n")
}

function collectCodeFiles(dir: string, out: string[], limit: number) {
  if (out.length >= limit) return
  let entries: Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (out.length >= limit) break
    if (IGNORED_DIRS.has(entry.name)) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) collectCodeFiles(full, out, limit)
    else if (CODE_EXTS.has(extname(entry.name).toLowerCase())) out.push(full)
  }
}

export function runGraphifyMap(baseDir: string, targetDir = ".", writeOutput = true, maxFiles = 250): string {
  const root = resolve(baseDir, targetDir)
  if (!existsSync(root)) throw new Error(`Directory not found: ${root}`)
  const files: string[] = []
  collectCodeFiles(root, files, Math.max(10, Math.min(600, maxFiles)))

  const edges: Array<{ from: string; to: string }> = []
  const inDegree = new Map<string, number>()
  const outDegree = new Map<string, number>()
  const nodes: Array<{ path: string; lines: number; exports: string[] }> = []

  const importRegex = /(?:import\s+(?:[\s\S]*?from\s+)?|require\s*\(\s*|from\s+)["']([^"']+)["']/g
  const exportRegex = /export\s+(?:async\s+)?(?:function|const|class|type|interface|enum)\s+([A-Za-z0-9_]+)/g

  for (const file of files) {
    const rel = relative(root, file).replace(/\\/g, "/")
    let src = ""
    try {
      src = readFileSync(file, "utf8")
    } catch {
      continue
    }
    const lineCount = src.split(/\r?\n/).length
    const exports: string[] = []
    for (const m of src.matchAll(exportRegex)) {
      if (m[1] && exports.length < 20) exports.push(m[1])
    }
    nodes.push({ path: rel, lines: lineCount, exports })

    const seenTargets = new Set<string>()
    for (const m of src.matchAll(importRegex)) {
      const spec = m[1]
      if (!spec || seenTargets.has(spec)) continue
      seenTargets.add(spec)
      edges.push({ from: rel, to: spec })
      outDegree.set(rel, (outDegree.get(rel) ?? 0) + 1)
      inDegree.set(spec, (inDegree.get(spec) ?? 0) + 1)
    }
  }

  const topImported = [...inDegree.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)
  const topCoupled = [...outDegree.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
  const largest = [...nodes].sort((a, b) => b.lines - a.lines).slice(0, 10)

  const report = [
    `# Graphify Codebase Map`,
    `Root: ${root}`,
    `Files indexed: ${nodes.length} | Import edges: ${edges.length}`,
    "",
    `## Most Imported Targets (High Fan-In)`,
    ...topImported.map(([target, count]) => `- \`${target}\` (${count} importers)`),
    "",
    `## Most Coupled Modules (High Fan-Out)`,
    ...topCoupled.map(([mod, count]) => `- \`${mod}\` (${count} imports)`),
    "",
    `## Largest Source Files`,
    ...largest.map((n) => `- \`${n.path}\` (${n.lines} lines, ${n.exports.length} exports)`),
  ].join("\n")

  if (writeOutput) {
    const outDir = join(root, "graphify-out")
    try {
      mkdirSync(outDir, { recursive: true })
      writeFileSync(join(outDir, "graph.json"), JSON.stringify({ root, generatedAt: Date.now(), nodes, edges }, null, 2), "utf8")
      writeFileSync(join(outDir, "GRAPH_REPORT.md"), report, "utf8")
    } catch {
      // Read-only directory fallback
    }
  }

  return report
}

export function runPonytailAudit(baseDir: string, targetPath?: string): string {
  const root = resolve(baseDir, targetPath || ".")
  const findings: string[] = []

  // Check git diff stats if available
  try {
    const diffStat = execFileSync("git", ["diff", "--stat"], { cwd: root, encoding: "utf8", timeout: 4000 }).trim()
    if (diffStat) {
      findings.push("## Unstaged Git Diff Footprint", diffStat)
    }
  } catch {
    // Not a git repo or git unavailable
  }

  const files: string[] = []
  collectCodeFiles(root, files, 200)
  const tinyWrappers: string[] = []
  const oversized: string[] = []
  const todos: string[] = []

  for (const file of files) {
    const rel = relative(root, file).replace(/\\/g, "/")
    let src = ""
    try {
      src = readFileSync(file, "utf8")
    } catch {
      continue
    }
    const lines = src.split(/\r?\n/)
    const nonEmpty = lines.filter((l) => l.trim().length > 0).length
    if (nonEmpty > 0 && nonEmpty <= 12 && /export\s+/.test(src)) {
      tinyWrappers.push(`- \`${rel}\` (${nonEmpty} non-empty lines — candidate to inline)`)
    }
    if (lines.length >= 450) {
      oversized.push(`- \`${rel}\` (${lines.length} lines — check for dead branches or over-abstraction)`)
    }
    const todoMatches = src.match(/\b(TODO|FIXME|HACK|XXX)\b/g)
    if (todoMatches && todoMatches.length >= 2) {
      todos.push(`- \`${rel}\` (${todoMatches.length} TODO/FIXME markers)`)
    }
  }

  findings.push(
    `# Ponytail YAGNI & Bloat Audit (${files.length} files scanned)`,
    "",
    `## Tiny Wrapper Files (${tinyWrappers.length})`,
    ...(tinyWrappers.length > 0 ? tinyWrappers.slice(0, 15) : ["- None detected."]),
    "",
    `## Large / Heavy Files >= 450 LOC (${oversized.length})`,
    ...(oversized.length > 0 ? oversized.slice(0, 15) : ["- None detected."]),
    "",
    `## Deferred Debt Hotspots (${todos.length})`,
    ...(todos.length > 0 ? todos.slice(0, 15) : ["- None detected."]),
  )

  return findings.join("\n")
}

export function runVercelDeployCheck(baseDir: string, targetDir = "."): string {
  const root = resolve(baseDir, targetDir)
  const lines = [`# Vercel Deployment Preflight: ${root}`]

  const pkgPath = join(root, "package.json")
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: string; scripts?: Record<string, string>; dependencies?: Record<string, string> }
      lines.push(`Package: ${pkg.name ?? "(unnamed)"}`)
      lines.push(`Build script: ${pkg.scripts?.build ?? "(missing)"}`)
      const framework = pkg.dependencies?.next
        ? "Next.js"
        : pkg.dependencies?.vite
          ? "Vite"
          : pkg.dependencies?.astro
            ? "Astro"
            : "Custom / Node"
      lines.push(`Detected framework: ${framework}`)
    } catch {
      lines.push("package.json exists but could not be parsed")
    }
  } else {
    lines.push("No package.json found in target directory")
  }

  const projectJson = join(root, ".vercel", "project.json")
  if (existsSync(projectJson)) {
    lines.push(`Linked Vercel project: ${readFileSync(projectJson, "utf8").trim()}`)
  } else {
    lines.push("Linked Vercel project: Not linked yet (.vercel/project.json missing)")
  }

  const vercelJson = join(root, "vercel.json")
  lines.push(`vercel.json: ${existsSync(vercelJson) ? "present" : "not present"}`)

  try {
    const version = execFileSync("vercel", ["--version"], { cwd: root, encoding: "utf8", timeout: 4000 }).trim()
    lines.push(`Vercel CLI: installed (${version})`)
  } catch {
    lines.push("Vercel CLI: not on PATH (use `npx vercel` or `npx vercel deploy --temporary`)")
  }

  lines.push("", "Recommended next step: run local build verification, then `npx vercel` (preview) or `npx vercel --prod --yes` (production).")
  return lines.join("\n")
}

const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* Tools.Service
    const location = yield* Location.Service

    yield* tools
      .register({
        rae_inspect: Tool.withPermission(
          Tool.make({
            description:
              "RAE (Reverse Engineer Anything) plugin tool. Inspect a binary, APK, Electron ASAR, JS bundle, archive, or directory: identifies magic bytes/format, SHA-256 hash, size, embedded URLs, API routes, and printable strings.",
            input: Schema.Struct({
              path: Schema.String.annotate({ description: "Relative or absolute path to inspect" }),
              extractStrings: Schema.optional(Schema.Boolean).annotate({ description: "Extract URLs, API routes, and printable strings (default true)" }),
              maxStrings: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) =>
              Effect.try({
                try: () => runRaeInspect(location.directory, input.path, input.extractStrings ?? true, input.maxStrings ?? 60),
                catch: (err) => new ToolFailure({ message: err instanceof Error ? err.message : String(err) }),
              }),
          }),
          "read",
        ),

        graphify_map: Tool.withPermission(
          Tool.make({
            description:
              "Graphify plugin tool. Build a compressed AST/import codebase knowledge graph for a directory, identify high fan-in hubs and fan-out modules, and write graphify-out/graph.json and graphify-out/GRAPH_REPORT.md.",
            input: Schema.Struct({
              directory: Schema.optional(Schema.String).annotate({ description: "Subdirectory to graph (default '.')" }),
              writeOutput: Schema.optional(Schema.Boolean).annotate({ description: "Write graphify-out/ artifacts (default true)" }),
              maxFiles: Schema.optional(Schema.Number),
            }),
            output: Schema.String,
            execute: (input) =>
              Effect.try({
                try: () => runGraphifyMap(location.directory, input.directory ?? ".", input.writeOutput ?? true, input.maxFiles ?? 250),
                catch: (err) => new ToolFailure({ message: err instanceof Error ? err.message : String(err) }),
              }),
          }),
          "read",
        ),

        ponytail_audit: Tool.withPermission(
          Tool.make({
            description:
              "Ponytail plugin tool. Run a ruthless YAGNI & anti-bloat audit on the workspace or target directory (git diff footprint, tiny single-use wrapper files, oversized files, and technical debt markers).",
            input: Schema.Struct({
              path: Schema.optional(Schema.String).annotate({ description: "Target directory to audit (default '.')" }),
            }),
            output: Schema.String,
            execute: (input) =>
              Effect.try({
                try: () => runPonytailAudit(location.directory, input.path),
                catch: (err) => new ToolFailure({ message: err instanceof Error ? err.message : String(err) }),
              }),
          }),
          "read",
        ),

        vercel_deploy_check: Tool.withPermission(
          Tool.make({
            description:
              "Deploy-to-Vercel skill tool. Run preflight checks on package.json build scripts, framework, .vercel/project.json linkage, vercel.json, and Vercel CLI availability before deploying.",
            input: Schema.Struct({
              directory: Schema.optional(Schema.String).annotate({ description: "App directory to check (default '.')" }),
            }),
            output: Schema.String,
            execute: (input) =>
              Effect.try({
                try: () => runVercelDeployCheck(location.directory, input.directory ?? "."),
                catch: (err) => new ToolFailure({ message: err instanceof Error ? err.message : String(err) }),
              }),
          }),
          "read",
        ),
      })
      .pipe(Effect.orDie)
  }),
)

export const node = makeLocationNode({
  name: "tool/preinstalled-plugins",
  layer,
  deps: [ToolRegistry.node, Location.node],
})
