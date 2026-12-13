import { skillInstructions, type SkillCatalogItem } from "./catalog-types"

export const SKILLS_PLUGINS: SkillCatalogItem[] = [
  {
    id: "mcp-browser-use",
    name: "browser-use",
    slash: "browser-use",
    kind: "plugin",
    mcpServer: "browser-use",
    tagline: "Sutradhar Integrated Inbuilt Browser — persistent right-pane automation, snapshots & screenshots",
    description:
      "Drives Sutradhar Code's docked right-pane integrated inbuilt browser (`browser_open`, `browser_snapshot`, `browser_screenshot`, `browser_click`, `browser_type`, `browser_press_key`, `browser_select`, `browser_scroll`, `browser_batch`, `browser_tabs`, `browser_inspect`) with synced cookies and sessions instead of opening an external browser.",
    category: "platform",
    source: "sutradhar/browser-use",
    sourceUrl: "https://github.com/browser-use/browser-use.git",
    license: "MIT",
    triggers: [
      "open localhost or a website in browser-use",
      "automate clicking, form filling, and web workflows in Sutradhar browser",
      "take visual screenshots and audit web apps",
      "use the integrated browser via browser-use",
    ],
    boosts: [
      "Docked right-pane Sutradhar integrated browser (no external browser)",
      "Semantic @eN snapshots + single-turn browser_batch + screenshots",
      "Persistent cookies, DevTools console & JS eval via browser_inspect",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "browser-use",
      "Drive Sutradhar Code's integrated right-pane inbuilt browser (not external Chrome)",
      `
## Sutradhar Integrated Inbuilt Browser Toolset (DEFAULT for \`browser-use\`)

ALWAYS use Sutradhar Code's integrated right-pane inbuilt browser tools (\`browser_*\`) for all web navigation, localhost previews, form filling, screenshots, and QA. Do NOT launch an external OS default browser or call \`browser-use_browser_exec\` / external Chrome unless \`browser_*\` tools are unavailable or remote Browser Use Cloud was explicitly requested:

- \`browser_open\`: Open a URL (or \`http://localhost:...\`) directly inside Sutradhar's right-pane browser and get the initial \`@eN\` snapshot.
- \`browser_snapshot\`: Inspect current URL, title, focused element, visible text, and indexed interactive \`@eN\` elements.
- \`browser_screenshot\`: Capture the active right-pane page as a PNG image attachment for visual verification.
- \`browser_click\`, \`browser_type\`, \`browser_press_key\`, \`browser_select\`, \`browser_hover\`, \`browser_scroll\`, \`browser_batch\`, \`browser_wait\`, \`browser_tabs\`: Interact cleanly via semantic \`@eN\` refs or coordinates.
- \`browser_inspect\`: Check live console errors (\`mode="console"\`), evaluate JS (\`mode="eval"\`), or inspect cookies.

## Precision Workflow

1. Navigate with \`browser_open(url="http://localhost:3000")\` so the page opens inside Sutradhar's right pane.
2. Inspect \`@eN\` elements with \`browser_snapshot\` and visually verify with \`browser_screenshot\`.
3. Interact using \`browser_click\`, \`browser_type\`, or \`browser_batch\`, then verify state via \`browser_snapshot\` / \`browser_screenshot\` / \`browser_inspect(mode="console")\`.
`,
    ),
  },
  {
    id: "mcp-open-computer-use",
    name: "open-computer-use",
    slash: "computer-use",
    kind: "plugin",
    mcpServer: "open-computer-use",
    tagline: "Open Computer Use — Smart visual snapshots + direct human mouse pointer & keyboard control",
    description:
      "Full human-like desktop Computer Use combining Smart Visual Snapshots (`computer_smart_snapshot`, Set-of-Mark `@mN` overlays, 100px coordinate ruler + live cursor crosshair, WinRT OCR), live human Bezier mouse pointer & keyboard control (`computer_smart_action`, `computer_move`, `computer_click`, `computer_drag`, `computer_draw`, `computer_type`, `computer_press_key`, `computer_scroll`), AND the preconfigured iFurySt/open-computer-use MCP server.",
    category: "platform",
    source: "iFurySt/open-computer-use + Sutradhar Native",
    sourceUrl: "https://github.com/iFurySt/open-computer-use.git",
    license: "MIT",
    triggers: [
      "control native desktop apps on my computer like a human",
      "take smart snapshots and move the real mouse pointer & keyboard",
      "click buttons, type, drag, or draw in Paint or native apps",
      "inspect open windows and automate desktop workflows visually",
    ],
    boosts: [
      "Smart visual snapshots (@mN Set-of-Mark + live cursor crosshair + OCR)",
      "Direct human-like OS mouse pointer gliding, clicking, dragging & typing",
      "Preconfigured open-computer-use MCP + 28 native AgentOS desktop tools",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "open-computer-use",
      "See the computer through smart visual snapshots and operate apps directly with the real OS mouse pointer and keyboard like a human",
      `
## Full Human-Like Open Computer Use Toolset (Smart Snapshots + Live Mouse & Keyboard + MCP)

Operate the computer **directly through the visible GUI like a human** — see what's on screen via smart snapshots and physically move the mouse pointer and type on the keyboard instead of trying to fake GUI interactions with background commands!

### 1. See the Screen (Smart Visual Snapshots)
- \`computer_smart_snapshot\`: **Primary eye tool.** Captures a crisp Set-of-Mark (\`@mN\`) annotated PNG + live mouse pointer \`(x, y)\` + active window + clickable target table in one shot. Supports \`mode: "som" | "grid" | "clean"\`, \`window\`, and region zoom (\`x, y, width, height\`).
- \`computer_som_screenshot\`: Set-of-Mark annotated PNG fusing Windows UIA interactive controls + WinRT OCR anchors (\`@mN\`).
- \`computer_screenshot\`: High-res PNG with 100px physical screen coordinate ruler grid and live red cursor crosshair.
- \`computer_observe\`, \`computer_ocr\`, \`computer_find_text\`, \`computer_dual_observe\`: Deep UIA/OCR inspection and side-by-side two-window observation.

### 2. Direct Human Mouse Pointer & Keyboard Control
- \`computer_smart_action\`: Single-round-trip human action — smoothly glides the real OS mouse pointer via Fitts's-law Bezier motion to \`@mN\`/\`@uN\`/\`@oN\`/name/\`(x,y)\`, performs \`click\`, \`double_click\`, \`right_click\`, \`click_and_type\`, \`type\`, \`press_key\`, \`scroll\`, or \`focus\`, waits for UI settle, and verifies postconditions.
- \`computer_move\`: Smoothly glide the real mouse pointer to any target or coordinate (hover menus, tooltips, visual targeting).
- \`computer_click\`: Real Win32 \`SendInput\` mouse click (left/right/middle, single/double) using \`ref\`, \`name\`, or exact screen/image coordinates.
- \`computer_drag\` & \`computer_draw\`: Precision pointer dragging and multi-stroke geometric drawing (Paint, Figma, Excalidraw, sliders, drag-and-drop).
- \`computer_type\` & \`computer_press_key\`: Direct live OS keyboard typing and global shortcuts (\`Enter\`, \`Tab\`, \`Ctrl+C\`, \`Ctrl+V\`, \`Ctrl+S\`, \`Alt+Tab\`, \`Win+R\`).
- \`computer_scroll\`: Native mouse wheel scrolling at pointer or target.

### 3. Windows, Multi-Step Planning & Open Computer Use MCP
- \`computer_plan\`, \`computer_batch\`, \`computer_verify\`, \`computer_windows\`, \`computer_window_manage\`, \`computer_workspace_arrange\`, \`computer_launch_app\`, \`computer_transfer\`, \`computer_clipboard\`, \`computer_clipboard_slots\`, \`computer_wait\`, \`computer_handoff\`.
- Preconfigured MCP tools (\`open-computer-use_list_apps\`, \`open-computer-use_list_windows\`, \`open-computer-use_get_app_state\`, \`open-computer-use_click\`, \`open-computer-use_drag\`, \`open-computer-use_type_text\`, \`open-computer-use_press_key\`, \`open-computer-use_scroll\`, \`open-computer-use_set_value\`, \`open-computer-use_perform_secondary_action\`).

## Human-Like Precision Playbook
1. **Look first**: Call \`computer_smart_snapshot()\` (or \`computer_smart_snapshot(window="...")\`) to see the live screen, cursor position, and clickable \`@mN\` marks.
2. **Act like a human**: Use \`computer_smart_action\`, \`computer_click\`, \`computer_move\`, \`computer_type\`, \`computer_press_key\`, \`computer_drag\`, and \`computer_scroll\` so the real OS pointer and keyboard drive the app visibly.
3. **Verify visually**: Re-capture \`computer_smart_snapshot\` after key steps (or zoom into tiny controls with \`x, y, width, height\`) to confirm the exact visual result.
4. **Safety**: Always call \`computer_handoff(action="pause")\` before passwords, 2FA/OTP codes, payments, or CAPTCHAs.
`,
    ),
  },
  {
    id: "sutradhar-memory",
    name: "sutradhar-memory",
    slash: "memory",
    kind: "plugin",
    tagline: "Cross-chat user data RAG + local self-improving observations, mistakes & upgrades",
    description:
      "Search across all previous Sutradhar chats (Agent, IDE, and Chat sessions) via local RAG tools, record durable observations about the user's preferences and workflows, mark agent mistakes with permanent prevention rules, and log self-upgrades that automatically prime future sessions.",
    category: "platform",
    source: "sutradhar/memory-rag",
    sourceUrl: "https://sutradhar.ai/plugins/memory",
    license: "MIT",
    triggers: [
      "search my previous chats for what we decided",
      "remember my preference or workflow",
      "log this mistake so you never repeat it",
      "review what you learned about me",
    ],
    boosts: [
      "Cross-chat SQLite RAG search & transcript reader",
      "Local user observations persisted across projects",
      "Self-improving mistake journal & upgrade playbooks",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "sutradhar-memory",
      "Search past chats via RAG and continuously self-improve with local user observations, mistake rules, and upgrades",
      `
## Cross-Chat RAG & Self-Improving Memory Toolset (6 Tools)

- \`chat_rag_search\`: Ranked keyword/phrase RAG search across ALL previous Sutradhar chats (titles, user prompts, assistant responses across Agent, IDE, and Chat sessions).
- \`chat_rag_read\`: Read the full clean transcript of a past chat session returned by \`chat_rag_search\`.
- \`memory_observe_user\`: Save or update a durable local observation about the user (\`category\`: \`preference\`, \`workflow\`, \`tech_stack\`, \`design_taste\`, \`project\`, \`communication\`, \`general\`).
- \`memory_record_mistake\`: Log a mistake you made with \`rootCause\`, \`correction\`, \`ruleToFollow\`, and \`severity\` so that prevention rule is automatically primed into all future sessions.
- \`memory_record_upgrade\`: Save a refined engineering playbook, trick, or workflow optimization (\`title\`, \`lesson\`, \`whenToApply\`).
- \`memory_recall\`: Search, list, summarize, or prune stored observations, mistake rules, and upgrades.

## Continuous Self-Improvement Discipline

1. Whenever the user references earlier discussions, decisions, or preferences from another chat, immediately run \`chat_rag_search\` (and \`chat_rag_read\` if needed) before asking them to repeat themselves.
2. When you learn a durable user preference (UI taste, stack, naming conventions, tooling), save it cleanly via \`memory_observe_user\`.
3. Whenever the user corrects you or you catch your own bug/bad assumption, immediately call \`memory_record_mistake\` with a crisp, actionable \`ruleToFollow\`.
4. When you discover a superior workflow or shortcut, call \`memory_record_upgrade\` so your future self operates even faster and smarter.
`,
    ),
  },
  {
    id: "plugin-rae-reverse-engineer",
    name: "rae",
    slash: "rae",
    kind: "plugin",
    tagline: "Reverse Engineer Anything — binaries, APKs, Electron apps, JS & protocols",
    description:
      "Structured reverse-engineering plugin (morluto/rea) for analyzing ELF/PE/Mach-O binaries, Android APKs/AABs, .NET/Java bytecode, minified JS/Electron bundles, and HTTP/WebSocket API protocols with headless tools (strings, objdump, jadx, ghidra, radare2, asar).",
    category: "research",
    source: "morluto/rea",
    sourceUrl: "https://github.com/morluto/rea",
    license: "MIT",
    triggers: [
      "reverse engineer a binary, APK, or Electron app",
      "decompile or unpack an app bundle",
      "trace hidden API endpoints or serialization formats",
      "audit compiled artifacts or minified JS",
    ],
    boosts: [
      "Binary, APK & Electron/ASAR triage",
      "Decompilation & symbol recovery",
      "API & protocol reconstruction",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "rae",
      "Reverse Engineer Anything (binaries, APKs, Electron/JS bundles, APIs)",
      `
## Workflow

1. **Start with \`rae_inspect\`**: Immediately call the built-in \`rae_inspect\` plugin tool on the target binary, APK, ASAR, bundle, or directory to extract magic bytes, SHA-256, size, embedded URLs, API routes, and printable strings.
2. **Identify the Artifact First**: Run \`file\`, check magic bytes, hashes, archive headers (ZIP/APK/ASAR/PE/ELF/Mach-O), and inspect directory structure before decompiling.
2. **Select the Right Toolchain**:
   - **Electron / JS / Web**: Unpack \`app.asar\` (\`npx asar extract\`), format/beautify bundles, map source maps (\`.map\`), grep IPC channels, preload bridges, and API base URLs.
   - **Android (APK / AAB / DEX)**: Unpack with \`apktool\` / \`jadx\` / \`unzip\`, inspect \`AndroidManifest.xml\`, exported activities/services, Retrofit/OkHttp endpoints, and native \`.so\` libraries.
   - **Native Binaries (PE / ELF / Mach-O)**: Inspect headers, imports/exports, strings, sections (\`strings\`, \`objdump\`, \`readelf\`, \`llvm-objdump\`, \`rabin2\`, headless Ghidra/radare2).
   - **.NET / JVM**: Inspect assemblies/JARs via \`ilspycmd\`, \`javap\`, or \`cfr\`.
3. **Reconstruct Evidence-Backed Architecture**:
   - Extract exact endpoints, schemas, IPC contracts, state machines, and feature flags with file offsets or symbol names.
   - Separate verified facts (directly observed in binary/source) from hypotheses.
4. **Stay Ethical & Authorized**: Only reverse engineer software the user owns, has authorization to inspect, or for legitimate interoperability/security research. Never defeat DRM/licensing protections or extract unauthorized third-party secrets.
`,
    ),
  },
  {
    id: "plugin-graphify",
    name: "graphify",
    slash: "graphify",
    kind: "plugin",
    tagline: "AST & codebase knowledge graph for low-token architecture intelligence",
    description:
      "Turn any codebase, documentation tree, or SQL schema into a compressed queryable knowledge graph (Graphify-Labs/graphify) under graphify-out/ for instant dependency tracing, impact analysis, and minimal-token navigation.",
    category: "engineering",
    source: "Graphify-Labs/graphify",
    sourceUrl: "https://github.com/Graphify-Labs/graphify",
    license: "MIT",
    triggers: [
      "build or query a codebase knowledge graph",
      "trace cross-module dependencies and blast radius",
      "map a large unfamiliar repository efficiently",
      "run /graphify on a directory",
    ],
    boosts: [
      "Compressed AST knowledge graph",
      "Dependency & blast-radius tracing",
      "Low-token repo onboarding",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "graphify",
      "Build and query a compressed codebase knowledge graph for architecture & impact tracing",
      `
## Workflow

1. **Run \`graphify_map\` First**: Immediately call the built-in \`graphify_map\` plugin tool on the target workspace directory to generate/refresh \`graphify-out/graph.json\` and \`graphify-out/GRAPH_REPORT.md\` with fan-in hubs, coupling hotspots, and file sizes.
2. **Check for Existing Graph**: Look for \`graphify-out/GRAPH_REPORT.md\` or \`graphify-out/graph.json\` in the workspace first. If present and current, query it before doing expensive full-repo scans.
2. **Build / Refresh Graph**:
   - If the \`graphify\` CLI is available (\`graphify --version\`), run it against the target directory to refresh \`graphify-out/\`.
   - If \`graphify\` CLI is not installed yet, offer or run \`uv tool install graphifyy\` or generate a lightweight structural graph summary directly via fast AST/import inspection (` + "`rg`" + ` / TypeScript / Python imports) and write \`graphify-out/GRAPH_REPORT.md\`.
3. **Graph-First Reasoning**:
   - Answer architecture, ownership, and blast-radius questions by traversing module edges (callers, callees, shared types, schema boundaries, entry points) from the graph first, then open only the exact files that need verification.
   - Surface circular dependencies, high-fan-in hotspots, and cross-package coupling clearly.
4. **Keep Context Lean**: Report concise node/edge paths and exact file links instead of dumping raw files.
`,
    ),
  },
  {
    id: "plugin-ponytail",
    name: "ponytail",
    slash: "ponytail",
    kind: "plugin",
    tagline: "Relentless YAGNI & zero-bloat senior-engineer discipline",
    description:
      "Think like the laziest senior engineer in the room (DietrichGebert/ponytail): ruthlessly enforce YAGNI, cut speculative abstractions and wrapper classes, delete dead code, and ship the smallest provably correct change.",
    category: "engineering",
    source: "DietrichGebert/ponytail",
    sourceUrl: "https://github.com/DietrichGebert/ponytail",
    license: "MIT",
    triggers: [
      "keep code minimal and delete bloat",
      "review a diff for over-engineering",
      "audit unnecessary abstractions or dependencies",
      "apply YAGNI discipline before implementing",
    ],
    boosts: [
      "Strict YAGNI enforcement",
      "Zero speculative wrappers",
      "Diff & complexity audits",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "ponytail",
      "Enforce ruthless YAGNI, minimal code, and zero unnecessary abstractions",
      `
## Core Principles (Ponytail Discipline)

0. **Run \`ponytail_audit\`**: Call the built-in \`ponytail_audit\` plugin tool first to inspect git diff footprint, tiny single-use wrapper files, oversized files, and debt markers before proposing or reviewing changes.
1. **Shortest Path to Correct**: Solve the exact requirement with the fewest lines, fewest files, and zero speculative extension points.
2. **No Premature Abstractions**: Do not introduce factories, service locators, base classes, adapter layers, or generic helpers for a single call site. Inline until the 3rd real repetition.
3. **Zero Unasked Dependencies**: Use the platform, standard library, and existing workspace packages before proposing a new npm/pip dependency.
4. **Delete Before Adding**: When modifying existing code, look for dead branches, duplicate utilities, and obsolete wrappers that can be removed cleanly.
5. **Audit Checklist (for reviews & final pass)**:
   - Can any new file be folded into an existing cohesive module?
   - Can any new interface/type/helper be deleted without losing clarity?
   - Are there silent fallbacks, speculative config flags, or unused options? Cut them.
   - Does every single line directly serve the user's requirement?
`,
    ),
  },
  {
    id: "vercel-deploy-skill",
    name: "deploy-to-vercel",
    slash: "vercel-deploy",
    kind: "skill",
    tagline: "Reliable preview and production deployments to Vercel",
    description:
      "Official Vercel agent workflow (vercel-labs/agent-skills) for verifying builds, checking project links and environment variables, and shipping preview or production deployments with live URLs.",
    category: "platform",
    source: "vercel-labs/agent-skills",
    sourceUrl: "https://github.com/vercel-labs/agent-skills/blob/main/skills/deploy-to-vercel/SKILL.md",
    license: "MIT",
    triggers: [
      "deploy my app to Vercel",
      "push this live and give me the link",
      "create a Vercel preview deployment",
      "debug a failed Vercel deployment",
    ],
    boosts: [
      "Build & env preflight checks",
      "Preview & production Vercel CLI",
      "Claimable & linked deploy flows",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "deploy-to-vercel",
      "Deploy web applications reliably to Vercel with preflight checks",
      `
## Workflow

1. **Preflight Checks**:
   - Immediately call the built-in \`vercel_deploy_check\` tool on the target app directory to verify \`package.json\`, framework, \`.vercel/project.json\`, \`vercel.json\`, and Vercel CLI status.
   - Inspect \`package.json\`, framework config (\`next.config.*\`, \`vite.config.*\`, \`vercel.json\`), and \`.vercel/project.json\` (if already linked).
   - Run the project's local typecheck and production build (\`npm run build\` / \`bun run build\`) to catch compile errors before uploading.
   - Verify required environment variables exist on Vercel (never leak secret values in logs or chat).
2. **Choose the Cleanest Deploy Strategy**:
   - **Linked Git Repo**: If the project auto-deploys from Git and the user wants a Git-backed deploy, verify clean status, push, and check deployment status via \`vercel ls\` / \`vercel inspect\`.
   - **Direct CLI Preview**: Run \`npx vercel\` (or \`vercel deploy\`) for a preview URL.
   - **Direct CLI Production**: Run \`npx vercel --prod --yes\` when the user explicitly asks to deploy to production.
   - **Unauthenticated Quick Preview**: Use \`npx vercel deploy --temporary\` if no Vercel login is configured and a shareable claim URL is acceptable.
3. **Post-Deploy Verification**:
   - Verify the returned deployment URL responds with HTTP 200 (and open it in Sutradhar's right-pane inbuilt browser via \`browser_open\` when inspecting UI!).
   - Report the exact live URL, deployment state, and any missing env vars or build warnings.
`,
    ),
  },
  {
    id: "sutradhar-deep-research",
    name: "sutradhar-deep-research",
    slash: "deep-research",
    kind: "plugin",
    tagline: "Multi-source web, browser, codebase & RAG deep research before implementation",
    description:
      "Exhaustive research plugin orchestrating websearch, webfetch, live browser_open/browser_snapshot inspection, graphify_map codebase graphs, and chat_rag_search/chat_rag_read prior-session retrieval before any code change.",
    category: "research",
    source: "sutradhar/deep-research",
    sourceUrl: "https://sutradhar.ai/plugins/deep-research",
    license: "MIT",
    triggers: [
      "deeply research this architecture and websites before implementing",
      "compare complex infrastructures and official docs",
      "investigate everything in the repo and past chats first",
      "run deep research mode",
    ],
    boosts: [
      "Web + live browser + codebase + RAG synthesis",
      "Evidence-backed architectural trade-off matrices",
      "Zero-guesswork discovery before implementation",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "sutradhar-deep-research",
      "Conduct exhaustive multi-source web, browser, codebase, and RAG research before implementing",
      `
## Deep Research & Discovery Protocol

1. **Recover Context via RAG First**: Run \`chat_rag_search\`, \`chat_rag_read\`, and \`memory_recall\` to gather prior decisions, constraints, and historical context from this and previous sessions.
2. **Map the Local System Thoroughly**: Call \`graphify_map\` to trace module hubs, dependency graphs, and blast radius; inspect exact entrypoints, configs, schemas, and tests via \`glob\`, \`grep\`, \`read\`, and \`lsp\`.
3. **Investigate External Documentation & Complex Infrastructures**: Run targeted \`websearch\` queries, fetch primary specs via \`webfetch\`, and open JS-rendered docs, dashboards, or interactive sandboxes in \`browser_open\` + \`browser_snapshot\` + \`browser_inspect\`.
4. **Synthesize Before Editing**: Present verified architectural findings, alternative designs, failure modes, security/performance trade-offs, and a concrete step-by-step plan before modifying files.
`,
    ),
  },
  {
    id: "sutradhar-infra-architect",
    name: "sutradhar-infra-architect",
    slash: "infra-architect",
    kind: "plugin",
    tagline: "Complex distributed systems, cloud topology & deployment architecture planner",
    description:
      "End-to-end infrastructure design & verification plugin for distributed services, edge/CDN caching, databases, queues, CI/CD, Docker/Kubernetes, Terraform, and Vercel deployments with zero single points of failure.",
    category: "engineering",
    source: "sutradhar/infra-architect",
    sourceUrl: "https://sutradhar.ai/plugins/infra-architect",
    license: "MIT",
    triggers: [
      "design a complex distributed infrastructure",
      "architect cloud scaling, caching, queues, and failover",
      "audit CI/CD, Docker, Kubernetes, or Vercel topology",
      "plan database migrations and observability",
    ],
    boosts: [
      "Distributed systems & failover blueprinting",
      "Live web spec verification + Vercel/Docker preflight",
      "Blast-radius & bottleneck dependency mapping",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "sutradhar-infra-architect",
      "Research and design resilient complex cloud and distributed system architectures",
      `
## Complex Infrastructure Architecture Playbook

1. **Topology & Dependency Discovery**: Run \`graphify_map\` and inspect deployment manifests (\`vercel.json\`, \`Dockerfile\`, \`docker-compose.*\`, \`.github/workflows/*\`, \`terraform/\`, database schemas, env contracts). Run \`vercel_deploy_check\` where applicable.
2. **Verify Current Cloud/Platform Specs**: Use \`websearch\` and \`webfetch\` to verify up-to-date limits, pricing, cold-start constraints, rate limits, and best practices for every external service involved.
3. **Design Across All Operational Pillars**:
   - **Data & Consistency**: Schema evolution, indexing, connection pooling, idempotency keys, and retry/dead-letter queues.
   - **Resilience & Scaling**: Backpressure, circuit breakers, caching layers (L1/L2/CDN), graceful shutdown, and zero-downtime rollouts.
   - **Security & Observability**: Least-privilege IAM, CORS/CSP, secret rotation, structured logging, traces, and actionable alerts.
4. **Audit Complexity**: Run \`ponytail_audit\` so infrastructure stays operationally lean and free of fragile accidental complexity.
`,
    ),
  },
  {
    id: "sutradhar-browser-qa",
    name: "sutradhar-browser-qa",
    slash: "browser-qa",
    kind: "plugin",
    mcpServer: "browser-use",
    tagline: "Autonomous visual QA, E2E flow verification & console auditing in Sutradhar's integrated browser",
    description:
      "Full-stack visual and interactive QA plugin using Sutradhar Code's integrated right-pane inbuilt browser (`browser_open`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_inspect`, `browser_screenshot`) to verify user flows, console errors, and UI layout.",
    category: "platform",
    source: "sutradhar/browser-qa",
    sourceUrl: "https://github.com/browser-use/browser-use.git",
    license: "MIT",
    triggers: [
      "run visual QA and E2E checks in integrated browser",
      "verify zero console errors and test every button",
      "audit responsive layout, auth flows, and forms",
      "capture screenshots of the live web app",
    ],
    boosts: [
      "End-to-end interactive flow verification in right-pane browser",
      "Live DOM & console auditing via browser_inspect",
      "Visual screenshot proof via browser_screenshot",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "sutradhar-browser-qa",
      "Run exhaustive visual, interactive, and error-clean E2E QA in Sutradhar's integrated browser",
      `
## Autonomous Browser QA Playbook (Sutradhar Integrated Browser)

ALWAYS run QA inside Sutradhar's docked right-pane inbuilt browser (\`browser_*\`) rather than launching an external browser:

1. **Open & Baseline**: Call \`browser_open\` to open the target URL, inspect \`@eN\` elements with \`browser_snapshot\`, and check \`browser_inspect(mode="console")\`.
2. **Exercise Critical Paths**: Navigate, fill forms (\`browser_type\`), click buttons (\`browser_click\`), test dropdowns (\`browser_select\`), and scroll (\`browser_scroll\`) or batch (\`browser_batch\`).
3. **Verify Visually & Console-Clean**: Capture \`browser_screenshot\` after key state transitions and confirm zero console errors via \`browser_inspect(mode="console", level="error")\`.
4. **Report Evidence**: Summarize exact flows tested, observed page state, and any defects with reproducible steps.
`,
    ),
  },
  {
    id: "sutradhar-computer-orchestrator",
    name: "sutradhar-desktop-orchestrator",
    slash: "desktop-orchestrator",
    kind: "plugin",
    mcpServer: "open-computer-use",
    tagline: "Multi-app desktop automation powered by Open Computer Use MCP",
    description:
      "Orchestrate multi-window desktop workflows across native apps using the preconfigured open-computer-use MCP server: discover apps and windows, inspect screenshots + accessibility trees, click, drag, set values, and verify every transition.",
    category: "platform",
    source: "iFurySt/open-computer-use",
    sourceUrl: "https://github.com/iFurySt/open-computer-use.git",
    license: "MIT",
    triggers: [
      "orchestrate multiple desktop apps side by side",
      "transfer structured data across windows automatically",
      "run an end-to-end native desktop workflow",
      "automate desktop apps with open-computer-use",
    ],
    boosts: [
      "Native multi-app discovery via list_apps & list_windows",
      "Fresh screenshot + accessibility tree via get_app_state",
      "Accurate element_index clicks, set_value & pixel drags",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "sutradhar-desktop-orchestrator",
      "Orchestrate multi-window native desktop workflows with open-computer-use MCP",
      `
## Multi-App Desktop Orchestration Protocol (\`open-computer-use\` MCP)

1. **Discover Apps & Windows**: Call \`open-computer-use_list_apps\` and \`open-computer-use_list_windows\` to locate running targets.
2. **Observe Before Every Action**: Call \`open-computer-use_get_app_state\` to capture a fresh screenshot and indexed accessibility tree.
3. **Act Precisely**: Use \`open-computer-use_click\`, \`open-computer-use_set_value\`, \`open-computer-use_type_text\`, \`open-computer-use_press_key\`, \`open-computer-use_scroll\`, and \`open-computer-use_drag\` to execute each step cleanly.
4. **Verify**: Re-run \`open-computer-use_get_app_state\` after key steps to visually confirm success.
`,
    ),
  },
  {
    id: "sutradhar-security-sentinel",
    name: "sutradhar-security-sentinel",
    slash: "security-sentinel",
    kind: "skill",
    tagline: "Full-stack security, auth, secrets, IPC & supply-chain threat audit",
    description:
      "Deep security auditing skill covering authentication boundaries, fail-closed access controls, IPC/preload exposure, XSS/SSRF/SQLi, secret hygiene, CORS/CSP headers, and compiled artifact inspection via rae_inspect.",
    category: "engineering",
    source: "sutradhar/security-sentinel",
    sourceUrl: "https://sutradhar.ai/skills/security-sentinel",
    license: "MIT",
    triggers: [
      "audit security, auth boundaries, and secret hygiene",
      "check Electron IPC, CORS, CSP, and injection risks",
      "threat model this feature before shipping",
      "inspect compiled artifacts for leaked URLs or tokens",
    ],
    boosts: [
      "Auth & fail-closed entitlement verification",
      "Electron preload/IPC & web header audits",
      "Compiled artifact scanning via rae_inspect",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "sutradhar-security-sentinel",
      "Audit authentication, IPC boundaries, web headers, secrets, and artifacts",
      `
## Security Sentinel Audit Checklist

1. **Map Trust Boundaries**: Run \`graphify_map\` to find all external entrypoints (API routes, IPC handlers, preload bridges, webhooks, shell/exec sinks).
2. **Verify Fail-Closed Auth & Entitlements**: Confirm every privileged route verifies cryptographically signed tokens server-side and fails closed when unauthenticated or expired.
3. **Inspect Web & Electron Surfaces**: Check CORS/CSP/cookie flags (use \`browser_inspect\` when live), verify \`shell.openExternal\` validates \`https:\` protocols, and scan for XSS, command injection, path traversal, and SSRF.
4. **Artifact & Secret Hygiene**: Run \`grep\` and \`rae_inspect\` on build artifacts to verify zero hardcoded secrets, private keys, or unintended internal endpoints leak into client bundles.
`,
    ),
  },
  {
    id: "sutradhar-perf-profiler",
    name: "sutradhar-perf-profiler",
    slash: "perf-profiler",
    kind: "skill",
    tagline: "60fps UI, bundle size, memory, SQL & streaming latency profiler",
    description:
      "Performance engineering skill for eliminating main-thread jank, excessive re-renders, CSS paint thrashing, oversized bundles, N+1 queries, and slow streaming paths using live browser_inspect profiling and ponytail_audit.",
    category: "engineering",
    source: "sutradhar/perf-profiler",
    sourceUrl: "https://sutradhar.ai/skills/perf-profiler",
    license: "MIT",
    triggers: [
      "profile and speed up UI rendering and scroll smoothness",
      "reduce bundle size, memory leaks, or CPU spikes",
      "diagnose slow queries or laggy streaming",
      "audit CSS repaints and layout thrashing",
    ],
    boosts: [
      "60fps scroll & animation paint profiling",
      "Live Performance API checks via browser_inspect",
      "Bundle bloat & complexity audits via ponytail_audit",
    ],
    preinstalled: true,
    instructions: skillInstructions(
      "sutradhar-perf-profiler",
      "Profile and optimize rendering, memory, bundle size, queries, and streaming performance",
      `
## Performance Profiling Playbook

1. **Measure Before Optimizing**: Use \`browser_inspect(mode="eval")\` (PerformanceObserver, long tasks, DOM node counts, memory) or local benchmark scripts to locate the real bottleneck.
2. **Eliminate Rendering & Scroll Jank**: Remove expensive per-frame \`backdrop-filter\` repaints inside scrolling containers, avoid layout thrashing (interleaved DOM reads/writes), prefer compositor-only \`transform\`/\`opacity\`, and virtualize long lists.
3. **Cut Bloat & Hot-Path Allocations**: Run \`ponytail_audit\` and \`graphify_map\` to spot heavy imports, redundant reactive loops, unindexed SQL lookups, and unthrottled timers.
4. **Prove the Win**: Re-measure after changes and report concrete before/after timings, memory, or bundle-size numbers.
`,
    ),
  },
]
