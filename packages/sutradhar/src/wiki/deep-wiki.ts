import fs from "node:fs"
import path from "node:path"

export interface DeepWikiFileEntry {
  path: string
  language: string
  lines: number
  bytes: number
  isTest: boolean
  exports: string[]
  imports: string[]
}

export interface DeepWikiTodoItem {
  file: string
  line: number
  tag: "TODO" | "FIXME" | "HACK"
  text: string
}

export interface DeepWikiSurfaceItem {
  kind: "route" | "tool" | "context"
  name: string
  file: string
  detail: string
}

export interface DeepWikiGraphNode {
  id: string
  label: string
  slug: string
  category: "app" | "package" | "core" | "ui" | "service" | "config" | "module"
  fileCount: number
  lineCount: number
  exportCount: number
  description: string
}

export interface DeepWikiGraphEdge {
  source: string
  target: string
  weight: number
}

export interface DeepWikiPage {
  id: string
  slug: string
  title: string
  category: "overview" | "architecture" | "module" | "surface" | "health"
  summary: string
  fileCount: number
  lineCount: number
  markdown: string
  mermaid?: string
  keyExports: string[]
  dependsOn: string[]
  usedBy: string[]
  files: Array<{ path: string; language: string; lines: number; exports: string[] }>
}

export interface DeepWikiLanguageStat {
  language: string
  files: number
  lines: number
  percent: number
  color: string
}

export interface DeepWikiHealth {
  totalFiles: number
  totalLines: number
  testFiles: number
  testRatioPercent: number
  languages: DeepWikiLanguageStat[]
  hotspots: Array<{ path: string; language: string; lines: number; exportCount: number }>
  todos: DeepWikiTodoItem[]
  techStack: string[]
  entryPoints: string[]
  scripts: Record<string, string>
}

export interface DeepWikiDocument {
  projectName: string
  rootDirectory: string
  generatedAt: number
  scanDurationMs: number
  totalFiles: number
  totalLines: number
  pages: DeepWikiPage[]
  graph: {
    nodes: DeepWikiGraphNode[]
    edges: DeepWikiGraphEdge[]
  }
  surfaces: DeepWikiSurfaceItem[]
  health: DeepWikiHealth
}

export interface DeepWikiSearchHit {
  pageId: string
  pageTitle: string
  category: DeepWikiPage["category"]
  matchType: "page" | "symbol" | "file" | "surface" | "todo"
  title: string
  snippet: string
  filePath?: string
  score: number
}

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  ".output",
  ".vercel",
  ".sutradhar",
  "coverage",
  "out",
  "target",
  "__pycache__",
  ".venv",
  "venv",
  "vendor",
  "tmp",
  ".tmp",
  "storybook-static",
])

const IGNORED_FILES = new Set([
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "Cargo.lock",
  "poetry.lock",
])

const EXT_LANG: Record<string, { lang: string; color: string }> = {
  ".ts": { lang: "TypeScript", color: "#2563eb" },
  ".tsx": { lang: "TSX", color: "#0284c7" },
  ".js": { lang: "JavaScript", color: "#eab308" },
  ".jsx": { lang: "JSX", color: "#f59e0b" },
  ".mjs": { lang: "JavaScript", color: "#eab308" },
  ".cjs": { lang: "JavaScript", color: "#eab308" },
  ".css": { lang: "CSS", color: "#8b5cf6" },
  ".scss": { lang: "SCSS", color: "#ec4899" },
  ".html": { lang: "HTML", color: "#f97316" },
  ".json": { lang: "JSON", color: "#64748b" },
  ".md": { lang: "Markdown", color: "#0ea5e9" },
  ".mdx": { lang: "MDX", color: "#0ea5e9" },
  ".py": { lang: "Python", color: "#16a34a" },
  ".rs": { lang: "Rust", color: "#ea580c" },
  ".go": { lang: "Go", color: "#06b6d4" },
  ".sh": { lang: "Shell", color: "#475569" },
  ".ps1": { lang: "PowerShell", color: "#1d4ed8" },
  ".sql": { lang: "SQL", color: "#7c3aed" },
  ".yaml": { lang: "YAML", color: "#6366f1" },
  ".yml": { lang: "YAML", color: "#6366f1" },
  ".toml": { lang: "TOML", color: "#94a3b8" },
}

const MAX_SCAN_FILES = 1800
const MAX_FILE_BYTES = 360 * 1024
const CACHE_TTL_MS = 60_000

const wikiCache = new Map<string, DeepWikiDocument>()

function toPosix(p: string): string {
  return p.replace(/\\/g, "/")
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "module"
}

function safeMermaidId(input: string): string {
  return "m_" + input.replace(/[^a-zA-Z0-9_]/g, "_")
}

function safeMermaidLabel(input: string): string {
  return input.replace(/["`<>]/g, "'")
}

function isTestFile(relPath: string): boolean {
  return (
    /(?:^|\/)(?:__tests__|tests?|spec)\//i.test(relPath) ||
    /\.(?:test|spec)\.[a-z0-9]+$/i.test(relPath)
  )
}

function readJsonSafe(filePath: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>
  } catch {
    return undefined
  }
}

function readFirstParagraph(mdPath: string): string | undefined {
  try {
    const raw = fs.readFileSync(mdPath, "utf8")
    const lines = raw.split(/\r?\n/)
    const collected: string[] = []
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) {
        if (collected.length > 0) break
        continue
      }
      if (trimmed.startsWith("#") || trimmed.startsWith("![") || trimmed.startsWith("[![")) continue
      collected.push(trimmed)
      if (collected.join(" ").length >= 220) break
    }
    return collected.join(" ").slice(0, 260) || undefined
  } catch {
    return undefined
  }
}

function inferModuleGroup(relPath: string): string {
  const parts = relPath.split("/")
  if (parts.length === 1) return "root"
  const top = parts[0]!
  // Monorepo containers: group by second-level package/app name
  if (
    ["packages", "apps", "services", "libs", "crates", "modules", "opencode-dev"].includes(top) &&
    parts.length >= 3
  ) {
    if (top === "opencode-dev" && parts[1] === "packages" && parts.length >= 4) {
      return `packages/${parts[2]}`
    }
    return `${top}/${parts[1]}`
  }
  if (top === "src" && parts.length >= 3) {
    return `src/${parts[1]}`
  }
  return top
}

function inferCategory(groupKey: string): DeepWikiGraphNode["category"] {
  const lower = groupKey.toLowerCase()
  if (lower === "root" || lower.includes("config") || lower.includes("script")) return "config"
  if (lower.includes("ui") || lower.includes("component") || lower.includes("style") || lower.includes("theme")) {
    return "ui"
  }
  if (lower.includes("app") || lower.includes("desktop") || lower.includes("portal") || lower.includes("web")) {
    return "app"
  }
  if (lower.includes("core") || lower.includes("sdk") || lower.includes("protocol") || lower.includes("util")) {
    return "core"
  }
  if (lower.includes("server") || lower.includes("api") || lower.includes("service") || lower.includes("session")) {
    return "service"
  }
  if (lower.startsWith("packages/")) return "package"
  return "module"
}

function parseSourceFile(
  relPath: string,
  content: string,
  language: string,
  todos: DeepWikiTodoItem[],
  surfaces: DeepWikiSurfaceItem[],
): { exports: string[]; imports: string[]; lines: number } {
  const linesArr = content.split(/\r?\n/)
  const exportsSet = new Set<string>()
  const importsSet = new Set<string>()

  const exportRegex =
    /^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|type|interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/
  const pyExportRegex = /^(?:async\s+)?(?:def|class)\s+([A-Za-z_][A-Za-z0-9_]*)/
  const rustExportRegex = /^\s*pub\s+(?:async\s+)?(?:fn|struct|enum|trait|type)\s+([A-Za-z_][A-Za-z0-9_]*)/
  const goExportRegex = /^func\s+(?:\([^)]+\)\s*)?([A-Z][A-Za-z0-9_]*)/
  const importRegex = /(?:from\s+["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\))/g
  const todoRegex = /\b(TODO|FIXME|HACK)\b[:\s-]*(.{0,120})/
  const toolDefineRegex = /Tool\.define\(\s*["']([^"']+)["']/
  const httpEndpointRegex = /HttpApiEndpoint\.(get|post|put|patch|delete)\(\s*["']([^"']+)["']\s*,\s*([^,\s)]+)/
  const expressRouteRegex = /(?:router|app)\.(get|post|put|patch|delete)\(\s*["']([^"']+)["']/
  const contextRegex = /createSimpleContext\(\s*\{\s*name:\s*["']([^"']+)["']/

  for (let i = 0; i < linesArr.length; i++) {
    const line = linesArr[i]!

    if (exportsSet.size < 24) {
      let match: RegExpMatchArray | null = null
      if (language === "Python") match = line.match(pyExportRegex)
      else if (language === "Rust") match = line.match(rustExportRegex)
      else if (language === "Go") match = line.match(goExportRegex)
      else match = line.match(exportRegex)
      if (match?.[1]) exportsSet.add(match[1])
    }

    if (line.includes("import") || line.includes("from ") || line.includes("require(")) {
      importRegex.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = importRegex.exec(line)) !== null) {
        const spec = m[1] || m[2] || m[3]
        if (spec) importsSet.add(spec)
      }
    }

    if (todos.length < 60 && (line.includes("TODO") || line.includes("FIXME") || line.includes("HACK"))) {
      const tm = line.match(todoRegex)
      if (tm?.[1] && !line.includes("todoRegex")) {
        const text = (tm[2] ?? "").replace(/\*\/\s*$/, "").trim()
        if (text.length >= 3) {
          todos.push({
            file: relPath,
            line: i + 1,
            tag: tm[1] as DeepWikiTodoItem["tag"],
            text,
          })
        }
      }
    }

    if (surfaces.length < 160) {
      const toolM = line.match(toolDefineRegex)
      if (toolM?.[1]) {
        surfaces.push({ kind: "tool", name: toolM[1], file: relPath, detail: `Agent tool (${relPath}:${i + 1})` })
      }
      const httpM = line.match(httpEndpointRegex)
      if (httpM?.[1] && httpM?.[2]) {
        surfaces.push({
          kind: "route",
          name: `${httpM[1].toUpperCase()} ${httpM[2]}`,
          file: relPath,
          detail: `HTTP endpoint (${httpM[3] ?? relPath})`,
        })
      } else {
        const expM = line.match(expressRouteRegex)
        if (expM?.[1] && expM?.[2]) {
          surfaces.push({
            kind: "route",
            name: `${expM[1].toUpperCase()} ${expM[2]}`,
            file: relPath,
            detail: `Route handler (${relPath}:${i + 1})`,
          })
        }
      }
      const ctxM = line.match(contextRegex)
      if (ctxM?.[1]) {
        surfaces.push({ kind: "context", name: ctxM[1], file: relPath, detail: `UI state context (${relPath})` })
      }
    }
  }

  return {
    exports: [...exportsSet],
    imports: [...importsSet],
    lines: linesArr.length,
  }
}

function detectTechStack(rootDir: string, pkg: Record<string, unknown> | undefined, languages: Set<string>): string[] {
  const stack = new Set<string>()
  const deps = {
    ...(typeof pkg?.dependencies === "object" && pkg.dependencies ? (pkg.dependencies as Record<string, unknown>) : {}),
    ...(typeof pkg?.devDependencies === "object" && pkg.devDependencies
      ? (pkg.devDependencies as Record<string, unknown>)
      : {}),
  }
  const hasDep = (needle: string) => Object.keys(deps).some((k) => k === needle || k.startsWith(`${needle}/`))

  if (languages.has("TypeScript") || languages.has("TSX")) stack.add("TypeScript")
  if (hasDep("solid-js")) stack.add("SolidJS")
  if (hasDep("react")) stack.add("React")
  if (hasDep("next")) stack.add("Next.js")
  if (hasDep("effect")) stack.add("Effect-TS")
  if (hasDep("electron") || hasDep("electron-vite")) stack.add("Electron")
  if (hasDep("vite")) stack.add("Vite")
  if (hasDep("tailwindcss")) stack.add("Tailwind CSS")
  if (hasDep("ai")) stack.add("Vercel AI SDK")
  if (hasDep("three")) stack.add("Three.js")
  if (fs.existsSync(path.join(rootDir, "bun.lock")) || fs.existsSync(path.join(rootDir, "bunfig.toml"))) {
    stack.add("Bun")
  }
  if (languages.has("Python")) stack.add("Python")
  if (languages.has("Rust")) stack.add("Rust")
  if (languages.has("Go")) stack.add("Go")

  return [...stack].slice(0, 12)
}

function walkWorkspaceFiles(rootDir: string): string[] {
  const results: string[] = []
  const queue: string[] = [rootDir]

  while (queue.length > 0 && results.length < MAX_SCAN_FILES) {
    const dir = queue.shift()!
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (results.length >= MAX_SCAN_FILES) break
      const name = entry.name
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(name) || (name.startsWith(".") && name !== ".github")) continue
        queue.push(path.join(dir, name))
      } else if (entry.isFile()) {
        if (IGNORED_FILES.has(name)) continue
        const ext = path.extname(name).toLowerCase()
        if (!EXT_LANG[ext]) continue
        results.push(path.join(dir, name))
      }
    }
  }
  return results
}

function resolveImportToModule(
  specifier: string,
  fromRelPath: string,
  allModuleKeys: Set<string>,
  packageNameToModule: Map<string, string>,
): string | undefined {
  // Check workspace scoped package imports e.g. @sutradhar/core/harness -> packages/core
  for (const [pkgName, modKey] of packageNameToModule.entries()) {
    if (specifier === pkgName || specifier.startsWith(`${pkgName}/`)) {
      return modKey
    }
  }

  // Relative import
  if (specifier.startsWith(".")) {
    const resolved = toPosix(path.posix.normalize(path.posix.join(path.posix.dirname(fromRelPath), specifier)))
    const candidate = inferModuleGroup(resolved)
    if (allModuleKeys.has(candidate)) return candidate
  }

  // Alias like @/foo/... within the same package root
  if (specifier.startsWith("@/")) {
    const parts = fromRelPath.split("/")
    const srcIdx = parts.indexOf("src")
    if (srcIdx !== -1) {
      const prefix = parts.slice(0, srcIdx + 1).join("/")
      const candidate = inferModuleGroup(`${prefix}/${specifier.slice(2)}`)
      if (allModuleKeys.has(candidate)) return candidate
    }
  }

  return undefined
}

export function buildDeepWiki(rootDirectory: string, options?: { forceRefresh?: boolean }): DeepWikiDocument {
  const absRoot = path.resolve(rootDirectory)
  const cached = wikiCache.get(absRoot)
  if (cached && !options?.forceRefresh && Date.now() - cached.generatedAt < CACHE_TTL_MS) {
    return cached
  }

  const startedAt = performance.now()
  const rootPkg = readJsonSafe(path.join(absRoot, "package.json"))
  const projectName =
    (typeof rootPkg?.name === "string" && rootPkg.name.trim()) || path.basename(absRoot) || "Workspace"

  const rawFiles = walkWorkspaceFiles(absRoot)
  const todos: DeepWikiTodoItem[] = []
  const surfaces: DeepWikiSurfaceItem[] = []
  const entries: DeepWikiFileEntry[] = []
  const langStats = new Map<string, { files: number; lines: number; color: string }>()
  const packageNameToModule = new Map<string, string>()
  const moduleDescriptions = new Map<string, string>()

  for (const absFile of rawFiles) {
    let stat: fs.Stats
    try {
      stat = fs.statSync(absFile)
    } catch {
      continue
    }
    if (stat.size > MAX_FILE_BYTES) continue
    const relPath = toPosix(path.relative(absRoot, absFile))
    const ext = path.extname(relPath).toLowerCase()
    const meta = EXT_LANG[ext] ?? { lang: "Text", color: "#64748b" }

    let content = ""
    try {
      content = fs.readFileSync(absFile, "utf8")
    } catch {
      continue
    }

    const modKey = inferModuleGroup(relPath)
    if (path.basename(relPath) === "package.json") {
      try {
        const pkg = JSON.parse(content) as Record<string, unknown>
        if (typeof pkg.name === "string" && pkg.name.trim()) {
          packageNameToModule.set(pkg.name.trim(), modKey)
        }
        if (typeof pkg.description === "string" && pkg.description.trim() && !moduleDescriptions.has(modKey)) {
          moduleDescriptions.set(modKey, pkg.description.trim())
        }
      } catch {
        // ignore invalid json
      }
    } else if (/^readme\.md$/i.test(path.basename(relPath)) && !moduleDescriptions.has(modKey)) {
      const summary = readFirstParagraph(absFile)
      if (summary) moduleDescriptions.set(modKey, summary)
    }

    const parsed = parseSourceFile(relPath, content, meta.lang, todos, surfaces)
    entries.push({
      path: relPath,
      language: meta.lang,
      lines: parsed.lines,
      bytes: stat.size,
      isTest: isTestFile(relPath),
      exports: parsed.exports,
      imports: parsed.imports,
    })

    const existing = langStats.get(meta.lang) ?? { files: 0, lines: 0, color: meta.color }
    existing.files += 1
    existing.lines += parsed.lines
    langStats.set(meta.lang, existing)
  }

  // Group into modules
  const moduleFiles = new Map<string, DeepWikiFileEntry[]>()
  for (const entry of entries) {
    const group = inferModuleGroup(entry.path)
    const list = moduleFiles.get(group) ?? []
    list.push(entry)
    moduleFiles.set(group, list)
  }

  // Keep top 24 most substantial modules so the wiki stays crisp & navigable
  const rankedModules = [...moduleFiles.entries()]
    .sort((a, b) => {
      const linesA = a[1].reduce((sum, f) => sum + f.lines, 0)
      const linesB = b[1].reduce((sum, f) => sum + f.lines, 0)
      return linesB - linesA
    })
    .slice(0, 24)

  const activeModuleKeys = new Set(rankedModules.map(([k]) => k))
  const edgeWeights = new Map<string, number>()

  for (const [modKey, files] of rankedModules) {
    for (const file of files) {
      for (const spec of file.imports) {
        const target = resolveImportToModule(spec, file.path, activeModuleKeys, packageNameToModule)
        if (!target || target === modKey) continue
        const edgeKey = `${modKey}-->${target}`
        edgeWeights.set(edgeKey, (edgeWeights.get(edgeKey) ?? 0) + 1)
      }
    }
  }

  const graphNodes: DeepWikiGraphNode[] = rankedModules.map(([modKey, files]) => {
    const lineCount = files.reduce((sum, f) => sum + f.lines, 0)
    const exportCount = files.reduce((sum, f) => sum + f.exports.length, 0)
    const fallbackDesc = `${files.length} source files (${lineCount.toLocaleString()} LOC) across ${[
      ...new Set(files.map((f) => f.language)),
    ]
      .slice(0, 3)
      .join(", ")}.`
    return {
      id: modKey,
      label: modKey === "root" ? `${projectName} (root)` : modKey,
      slug: `mod-${slugify(modKey)}`,
      category: inferCategory(modKey),
      fileCount: files.length,
      lineCount,
      exportCount,
      description: moduleDescriptions.get(modKey) ?? fallbackDesc,
    }
  })

  const graphEdges: DeepWikiGraphEdge[] = [...edgeWeights.entries()]
    .map(([key, weight]) => {
      const [source, target] = key.split("-->") as [string, string]
      return { source, target, weight }
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 64)

  const totalFiles = entries.length
  const totalLines = entries.reduce((sum, f) => sum + f.lines, 0)
  const testFiles = entries.filter((f) => f.isTest).length
  const nonTestFiles = Math.max(1, totalFiles - testFiles)
  const testRatioPercent = Number(((testFiles / nonTestFiles) * 100).toFixed(1))

  const languages: DeepWikiLanguageStat[] = [...langStats.entries()]
    .map(([language, stat]) => ({
      language,
      files: stat.files,
      lines: stat.lines,
      percent: totalLines > 0 ? Number(((stat.lines / totalLines) * 100).toFixed(1)) : 0,
      color: stat.color,
    }))
    .sort((a, b) => b.lines - a.lines)

  const hotspots = [...entries]
    .filter((f) => !f.isTest && f.language !== "JSON" && f.language !== "Markdown")
    .sort((a, b) => b.lines - a.lines)
    .slice(0, 15)
    .map((f) => ({ path: f.path, language: f.language, lines: f.lines, exportCount: f.exports.length }))

  const entryPoints = entries
    .filter((f) =>
      /(?:^|\/)(?:index|main|app|server|cli|page|layout)\.(?:ts|tsx|js|jsx|py|rs|go)$/i.test(f.path),
    )
    .slice(0, 14)
    .map((f) => f.path)

  const scripts: Record<string, string> = {}
  if (typeof rootPkg?.scripts === "object" && rootPkg.scripts) {
    for (const [k, v] of Object.entries(rootPkg.scripts as Record<string, unknown>)) {
      if (typeof v === "string") scripts[k] = v
    }
  }

  const techStack = detectTechStack(absRoot, rootPkg, new Set(languages.map((l) => l.language)))

  // Build Overview Mermaid diagram
  const overviewMermaidLines = ["flowchart LR"]
  const topNodes = graphNodes.slice(0, 12)
  const topNodeSet = new Set(topNodes.map((n) => n.id))
  for (const node of topNodes) {
    overviewMermaidLines.push(
      `  ${safeMermaidId(node.id)}["${safeMermaidLabel(node.label)} (${node.fileCount} files)"]`,
    )
  }
  const visibleEdges = graphEdges.filter((e) => topNodeSet.has(e.source) && topNodeSet.has(e.target)).slice(0, 24)
  for (const edge of visibleEdges) {
    overviewMermaidLines.push(
      `  ${safeMermaidId(edge.source)} -->|${edge.weight}| ${safeMermaidId(edge.target)}`,
    )
  }
  const overviewMermaid = overviewMermaidLines.join("\n")

  const rootReadmeIntro = readFirstParagraph(path.join(absRoot, "README.md"))

  // 1. Overview Page
  const overviewPage: DeepWikiPage = {
    id: "overview",
    slug: "overview",
    title: `${projectName} — Architecture Overview`,
    category: "overview",
    summary:
      rootReadmeIntro ??
      `Automated Deep Wiki index of ${projectName}: ${totalFiles.toLocaleString()} source files, ${totalLines.toLocaleString()} lines of code across ${graphNodes.length} architectural modules.`,
    fileCount: totalFiles,
    lineCount: totalLines,
    mermaid: overviewMermaid,
    keyExports: entries.flatMap((e) => e.exports).slice(0, 20),
    dependsOn: [],
    usedBy: [],
    files: entryPoints.map((ep) => {
      const found = entries.find((e) => e.path === ep)
      return {
        path: ep,
        language: found?.language ?? "TypeScript",
        lines: found?.lines ?? 0,
        exports: found?.exports.slice(0, 8) ?? [],
      }
    }),
    markdown: [
      `# ${projectName} — Deep Wiki Overview`,
      "",
      rootReadmeIntro ??
        `Live architectural documentation synthesized directly from \`${absRoot}\`. Covers **${graphNodes.length} subsystems**, **${totalFiles.toLocaleString()} indexed files**, and **${totalLines.toLocaleString()} lines of code**.`,
      "",
      "## Technology Stack",
      techStack.length > 0 ? techStack.map((t) => `- **${t}**`).join("\n") : "- Multi-language codebase",
      "",
      "## Architectural Subsystems",
      ...graphNodes
        .slice(0, 14)
        .map(
          (n) =>
            `- **${n.label}** (\`${n.category}\`) — ${n.fileCount} files · ${n.lineCount.toLocaleString()} LOC — ${n.description}`,
        ),
      "",
      ...(entryPoints.length > 0
        ? ["## Primary Entry Points", ...entryPoints.map((ep) => `- \`${ep}\``), ""]
        : []),
      ...(Object.keys(scripts).length > 0
        ? [
            "## Workspace Scripts",
            ...Object.entries(scripts)
              .slice(0, 12)
              .map(([k, v]) => `- \`${k}\`: \`${v}\``),
          ]
        : []),
    ].join("\n"),
  }

  // 2. API Surface, Tools & Data Flow Page
  const routes = surfaces.filter((s) => s.kind === "route")
  const tools = surfaces.filter((s) => s.kind === "tool")
  const contexts = surfaces.filter((s) => s.kind === "context")
  const surfacePage: DeepWikiPage = {
    id: "api-and-flow",
    slug: "api-and-flow",
    title: "API Surface, Agent Tools & State Flows",
    category: "surface",
    summary: `Catalog of ${routes.length} discovered HTTP/RPC routes, ${tools.length} registered agent tools, and ${contexts.length} reactive UI state contexts.`,
    fileCount: new Set(surfaces.map((s) => s.file)).size,
    lineCount: 0,
    keyExports: surfaces.map((s) => s.name).slice(0, 24),
    dependsOn: [],
    usedBy: [],
    files: [...new Set(surfaces.map((s) => s.file))].slice(0, 25).map((fp) => {
      const found = entries.find((e) => e.path === fp)
      return {
        path: fp,
        language: found?.language ?? "TypeScript",
        lines: found?.lines ?? 0,
        exports: found?.exports.slice(0, 6) ?? [],
      }
    }),
    mermaid: [
      "flowchart TD",
      '  UI["Desktop & Web UI Contexts"] -->|HTTP / SSE / WebSocket| API["Server HTTP API Routes"]',
      '  API -->|SessionPrompt + Virtual Pouch 25-30 TPS| LLM["LLM Runtime & Streaming Middleman"]',
      '  LLM -->|Tool Calls| TOOLS["Registered Agent & Studio Tools"]',
      '  TOOLS -->|Workspace FS / Deep Wiki / Browser| FS["Project Codebase & Environment"]',
    ].join("\n"),
    markdown: [
      "# API Surface, Agent Tools & State Flows",
      "",
      `Automatically extracted **${routes.length} endpoints**, **${tools.length} agent tools**, and **${contexts.length} reactive state providers**.`,
      "",
      ...(routes.length > 0
        ? ["## Discovered HTTP / RPC Endpoints", ...routes.slice(0, 35).map((r) => `- **\`${r.name}\`** — \`${r.file}\``), ""]
        : []),
      ...(tools.length > 0
        ? ["## Registered Agent Tools", ...tools.slice(0, 45).map((t) => `- **\`${t.name}\`** — \`${t.file}\``), ""]
        : []),
      ...(contexts.length > 0
        ? ["## Reactive UI Contexts & Stores", ...contexts.slice(0, 35).map((c) => `- **${c.name}** — \`${c.file}\``), ""]
        : []),
    ].join("\n"),
  }

  // 3. Codebase Health & Complexity Pulse Page
  const healthPage: DeepWikiPage = {
    id: "health-pulse",
    slug: "health-pulse",
    title: "Codebase Health & Complexity Pulse",
    category: "health",
    summary: `Live health diagnostics: ${languages.length} languages, ${testFiles} test suites (${testRatioPercent}% test-to-source ratio), ${hotspots.length} complexity hotspots, and ${todos.length} tracked TODO/FIXME markers.`,
    fileCount: totalFiles,
    lineCount: totalLines,
    keyExports: [],
    dependsOn: [],
    usedBy: [],
    files: hotspots.map((h) => ({
      path: h.path,
      language: h.language,
      lines: h.lines,
      exports: entries.find((e) => e.path === h.path)?.exports.slice(0, 6) ?? [],
    })),
    markdown: [
      "# Codebase Health & Complexity Pulse",
      "",
      "## Language Distribution",
      ...languages.slice(0, 10).map((l) => `- **${l.language}**: ${l.percent}% (${l.files} files · ${l.lines.toLocaleString()} LOC)`),
      "",
      "## Largest Complexity Hotspots",
      ...hotspots.map((h) => `- \`${h.path}\` — **${h.lines.toLocaleString()} lines** (${h.language}, ${h.exportCount} exports)`),
      "",
      ...(todos.length > 0
        ? [
            "## Active TODO / FIXME Radar",
            ...todos.slice(0, 25).map((t) => `- **${t.tag}** \`${t.file}:${t.line}\` — ${t.text}`),
          ]
        : ["## Active TODO / FIXME Radar", "- No TODO/FIXME markers detected in scanned source files."]),
    ].join("\n"),
  }

  // 4. Individual Subsystem / Module Deep-Dive Pages
  const modulePages: DeepWikiPage[] = rankedModules.map(([modKey, files]) => {
    const node = graphNodes.find((n) => n.id === modKey)!
    const dependsOn = graphEdges.filter((e) => e.source === modKey).map((e) => e.target)
    const usedBy = graphEdges.filter((e) => e.target === modKey).map((e) => e.source)
    const keyExports = [...new Set(files.flatMap((f) => f.exports))].slice(0, 28)
    const sortedFiles = [...files].sort((a, b) => b.lines - a.lines)

    const modMermaidLines = ["flowchart LR"]
    modMermaidLines.push(`  ${safeMermaidId(modKey)}["${safeMermaidLabel(node.label)}"]`)
    for (const dep of dependsOn.slice(0, 8)) {
      modMermaidLines.push(`  ${safeMermaidId(modKey)} --> ${safeMermaidId(dep)}["${safeMermaidLabel(dep)}"]`)
    }
    for (const caller of usedBy.slice(0, 8)) {
      modMermaidLines.push(`  ${safeMermaidId(caller)}["${safeMermaidLabel(caller)}"] --> ${safeMermaidId(modKey)}`)
    }

    return {
      id: node.slug,
      slug: node.slug,
      title: node.label,
      category: "module",
      summary: node.description,
      fileCount: node.fileCount,
      lineCount: node.lineCount,
      mermaid: dependsOn.length > 0 || usedBy.length > 0 ? modMermaidLines.join("\n") : undefined,
      keyExports,
      dependsOn,
      usedBy,
      files: sortedFiles.slice(0, 40).map((f) => ({
        path: f.path,
        language: f.language,
        lines: f.lines,
        exports: f.exports.slice(0, 8),
      })),
      markdown: [
        `# ${node.label}`,
        "",
        node.description,
        "",
        `- **Category**: \`${node.category}\``,
        `- **Files**: ${node.fileCount}`,
        `- **Lines of Code**: ${node.lineCount.toLocaleString()}`,
        `- **Exported Symbols**: ${node.exportCount}`,
        "",
        ...(dependsOn.length > 0 ? ["## Depends On", ...dependsOn.map((d) => `- \`${d}\``), ""] : []),
        ...(usedBy.length > 0 ? ["## Used By", ...usedBy.map((u) => `- \`${u}\``), ""] : []),
        ...(keyExports.length > 0
          ? ["## Key Exported Symbols", keyExports.map((sym) => `\`${sym}\``).join(" · "), ""]
          : []),
        "## Primary Source Files",
        ...sortedFiles
          .slice(0, 20)
          .map((f) => `- \`${f.path}\` (${f.language}, ${f.lines} LOC${f.exports.length ? `, exports: ${f.exports.slice(0, 4).join(", ")}` : ""})`),
      ].join("\n"),
    }
  })

  const doc: DeepWikiDocument = {
    projectName,
    rootDirectory: absRoot,
    generatedAt: Date.now(),
    scanDurationMs: Math.round(performance.now() - startedAt),
    totalFiles,
    totalLines,
    pages: [overviewPage, surfacePage, healthPage, ...modulePages],
    graph: {
      nodes: graphNodes,
      edges: graphEdges,
    },
    surfaces,
    health: {
      totalFiles,
      totalLines,
      testFiles,
      testRatioPercent,
      languages,
      hotspots,
      todos,
      techStack,
      entryPoints,
      scripts,
    },
  }

  wikiCache.set(absRoot, doc)
  return doc
}

export function searchDeepWiki(doc: DeepWikiDocument, rawQuery: string, limit = 30): DeepWikiSearchHit[] {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return []
  const tokens = q.split(/\s+/).filter(Boolean)
  const hits: DeepWikiSearchHit[] = []

  const scoreText = (text: string, weight: number): number => {
    const lower = text.toLowerCase()
    if (lower === q) return weight * 3
    if (lower.includes(q)) return weight * 2
    let matched = 0
    for (const t of tokens) {
      if (lower.includes(t)) matched += 1
    }
    return matched > 0 ? (matched / tokens.length) * weight : 0
  }

  for (const page of doc.pages) {
    const titleScore = scoreText(page.title, 30)
    const summaryScore = scoreText(page.summary, 14)
    if (titleScore + summaryScore > 0) {
      hits.push({
        pageId: page.id,
        pageTitle: page.title,
        category: page.category,
        matchType: "page",
        title: page.title,
        snippet: page.summary,
        score: titleScore + summaryScore,
      })
    }

    for (const sym of page.keyExports) {
      const s = scoreText(sym, 24)
      if (s > 0) {
        hits.push({
          pageId: page.id,
          pageTitle: page.title,
          category: page.category,
          matchType: "symbol",
          title: sym,
          snippet: `Exported symbol in ${page.title}`,
          score: s,
        })
      }
    }

    for (const file of page.files) {
      const s = scoreText(file.path, 20)
      if (s > 0) {
        hits.push({
          pageId: page.id,
          pageTitle: page.title,
          category: page.category,
          matchType: "file",
          title: file.path,
          snippet: `${file.language} · ${file.lines} LOC`,
          filePath: file.path,
          score: s,
        })
      }
    }
  }

  for (const surf of doc.surfaces) {
    const s = scoreText(`${surf.name} ${surf.detail}`, 22)
    if (s > 0) {
      hits.push({
        pageId: "api-and-flow",
        pageTitle: "API Surface, Agent Tools & State Flows",
        category: "surface",
        matchType: "surface",
        title: surf.name,
        snippet: surf.detail,
        filePath: surf.file,
        score: s,
      })
    }
  }

  for (const todo of doc.health.todos) {
    const s = scoreText(`${todo.tag} ${todo.text} ${todo.file}`, 12)
    if (s > 0) {
      hits.push({
        pageId: "health-pulse",
        pageTitle: "Codebase Health & Complexity Pulse",
        category: "health",
        matchType: "todo",
        title: `${todo.tag} in ${todo.file}:${todo.line}`,
        snippet: todo.text,
        filePath: todo.file,
        score: s,
      })
    }
  }

  const deduped = new Map<string, DeepWikiSearchHit>()
  for (const hit of hits) {
    const key = `${hit.matchType}:${hit.pageId}:${hit.title}`
    const prev = deduped.get(key)
    if (!prev || hit.score > prev.score) deduped.set(key, hit)
  }

  return [...deduped.values()].sort((a, b) => b.score - a.score).slice(0, limit)
}

export function exportDeepWikiToDisk(doc: DeepWikiDocument): { outputDir: string; files: string[] } {
  const outputDir = path.join(doc.rootDirectory, ".sutradhar", "deep-wiki")
  fs.mkdirSync(outputDir, { recursive: true })
  const written: string[] = []

  const indexLines = [
    `# ${doc.projectName} — Deep Wiki`,
    "",
    `> Generated by Sutradhar Deep Wiki on ${new Date(doc.generatedAt).toISOString()} (${doc.totalFiles} files, ${doc.totalLines.toLocaleString()} LOC).`,
    "",
    "## Table of Contents",
    ...doc.pages.map((p) => `- [${p.title}](./${p.slug}.md) — ${p.summary}`),
    "",
  ]
  const readmePath = path.join(outputDir, "README.md")
  fs.writeFileSync(readmePath, indexLines.join("\n"), "utf8")
  written.push(toPosix(path.relative(doc.rootDirectory, readmePath)))

  for (const page of doc.pages) {
    const parts = [page.markdown]
    if (page.mermaid) {
      parts.push("", "## Architecture Diagram", "", "```mermaid", page.mermaid, "```")
    }
    const target = path.join(outputDir, `${page.slug}.md`)
    fs.writeFileSync(target, parts.join("\n"), "utf8")
    written.push(toPosix(path.relative(doc.rootDirectory, target)))
  }

  return {
    outputDir: toPosix(path.relative(doc.rootDirectory, outputDir)),
    files: written,
  }
}

export function clearDeepWikiCache(rootDirectory?: string): void {
  if (rootDirectory) wikiCache.delete(path.resolve(rootDirectory))
  else wikiCache.clear()
}
