/// <reference path="../markdown.d.ts" />

export * as SkillPlugin from "./skill"

import { define } from "./internal"
import { Effect } from "effect"
import { AbsolutePath } from "../schema"
import { SkillV2 } from "../skill"
import customizeSutradharContent from "./skill/customize-sutradhar.md" with { type: "text" }

export const CustomizeSutradharContent = customizeSutradharContent

export const Plugin = define({
  id: "skill",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.skill.transform((draft) => {
      const embedded: Array<{ name: string; description: string; path: string; content: string }> = [
        {
          name: "customize-sutradhar",
          description:
            "Use ONLY when the user is editing or creating Sutradhar's own configuration: sutradhar.json, sutradhar.jsonc, files under .sutradhar/, or files under ~/.config/sutradhar/. Also use when creating or fixing Sutradhar agents, subagents, commands, skills, plugins, MCP servers, or permission rules. Do not use for the user's own application code, or for any project that is not configuring Sutradhar itself.",
          path: "/builtin/customize-sutradhar.md",
          content: CustomizeSutradharContent,
        },
        {
          name: "sutradhar-browser",
          description:
            "Preinstalled Sutradhar Browser Control plugin. Drive the docked right-pane persistent inbuilt browser like a human using browser_open, browser_snapshot, browser_screenshot, browser_click, browser_type, browser_press_key, browser_select, browser_hover, browser_scroll, browser_wait, browser_tabs, and browser_inspect (with synced cookies & Google accounts).",
          path: "/builtin/sutradhar-browser.md",
          content:
            "# Sutradhar Browser Control Plugin\n\nUse `browser_open`, `browser_snapshot`, `browser_screenshot`, `browser_click`, `browser_type`, `browser_press_key`, `browser_select`, `browser_hover`, `browser_scroll`, `browser_wait`, `browser_tabs`, and `browser_inspect` to drive the visible right-pane inbuilt browser with persistent cookies and synced accounts. Always take a fresh `browser_snapshot` before clicking `@eN` refs, and inspect console errors + screenshot after UI changes.",
        },
        {
          name: "sutradhar-computer-use",
          description:
            "Preinstalled Sutradhar Computer Use v3 (AgentOS Edition) plugin. 24 native desktop tools including simultaneous dual-window orchestration (computer_workspace_arrange, computer_dual_observe), atomic cross-window copy/paste (computer_transfer, computer_clipboard_slots), offline WinRT OCR (computer_ocr, computer_find_text), Set-of-Mark annotated screenshots (computer_som_screenshot), speculative batching (computer_batch), verification (computer_verify), and safe handoff (computer_handoff).",
          path: "/builtin/sutradhar-computer-use.md",
          content:
            "# Sutradhar Computer Use v3 (AgentOS Edition)\n\nUse all 24 built-in `computer_*` tools to control Windows apps simultaneously: snap 2-4 windows (`computer_workspace_arrange`), observe two windows side-by-side (`computer_dual_observe` -> `@aN`/`@bN`), transfer data across windows (`computer_transfer`, `computer_clipboard_slots`), ground non-UIA apps with offline WinRT OCR (`computer_ocr`, `computer_find_text`) and Set-of-Mark (`computer_som_screenshot` -> `@mN`), batch steps (`computer_batch`), verify results (`computer_verify`), and pause safely for sensitive steps (`computer_handoff`).",
        },
        {
          name: "sutradhar-memory",
          description:
            "Preinstalled Sutradhar Cross-Chat RAG & Self-Improving Memory plugin. Search user data across all previous chats (chat_rag_search, chat_rag_read) and continuously improve via local user observations (memory_observe_user), mistake-prevention rules (memory_record_mistake), self-upgrades (memory_record_upgrade), and recall (memory_recall).",
          path: "/builtin/sutradhar-memory.md",
          content:
            "# Sutradhar Cross-Chat RAG & Self-Improving Memory\n\nUse `chat_rag_search` and `chat_rag_read` to recall user facts/decisions from any past chat. Use `memory_observe_user` to remember durable user preferences, `memory_record_mistake` whenever corrected or catching an error so you never repeat it, `memory_record_upgrade` to store refined workflows, and `memory_recall` to inspect or prune local memory.",
        },
        {
          name: "rae",
          description:
            "Preinstalled Reverse Engineer Anything (morluto/rea) plugin. Reverse engineer binaries (ELF/PE/Mach-O), mobile apps (APK/AAB), .NET/Java bytecode, Electron/ASAR/minified JS bundles, and network/API protocols using systematic triage and headless decompilation workflows.",
          path: "/builtin/rae.md",
          content:
            "# RAE — Reverse Engineer Anything\n\n1. Identify file format, hashes, headers, and archive layout (`file`, `strings`, `asar`, `apktool`, `jadx`, `objdump`, `readelf`, headless Ghidra/radare2).\n2. Unpack and trace entry points, IPC bridges, API endpoints, and schemas with exact offsets/symbols.\n3. Separate directly observed facts from hypotheses. Only analyze authorized targets.",
        },
        {
          name: "graphify",
          description:
            "Preinstalled Graphify (Graphify-Labs/graphify) plugin. Build and query a compressed AST codebase & documentation knowledge graph (graphify-out/GRAPH_REPORT.md, graph.json) for fast dependency tracing, blast-radius analysis, and low-token repo exploration.",
          path: "/builtin/graphify.md",
          content:
            "# Graphify — Codebase Knowledge Graph\n\n1. Check `graphify-out/GRAPH_REPORT.md` or `graphify-out/graph.json` first.\n2. Run `graphify` (or refresh structural dependency maps) to map modules, symbols, callers/callees, and hotspots.\n3. Traverse graph edges first to identify exact impacted files before opening full sources.",
        },
        {
          name: "ponytail",
          description:
            "Preinstalled Ponytail (DietrichGebert/ponytail) plugin. Enforce ruthless YAGNI and minimal-code senior-engineer discipline: reject speculative abstractions, wrapper classes, unnecessary dependencies, and bloated diffs.",
          path: "/builtin/ponytail.md",
          content:
            "# Ponytail — Ruthless YAGNI & Minimal Code\n\n1. Write the smallest provably correct change.\n2. Never create factories, adapters, or helper abstractions for a single call site.\n3. Avoid adding new dependencies when built-ins or existing packages suffice.\n4. Delete dead code and audit every diff line for necessity before finishing.",
        },
        {
          name: "deploy-to-vercel",
          description:
            "Preinstalled Vercel Deploy skill (vercel-labs/agent-skills). Verify builds and env vars, then ship preview or production deployments to Vercel via git push or Vercel CLI and verify the live deployment URL.",
          path: "/builtin/deploy-to-vercel.md",
          content:
            "# Deploy to Vercel\n\n1. Check `.vercel/project.json`, framework config, and run local build/typecheck first.\n2. Deploy via `npx vercel` (preview) or `npx vercel --prod --yes` (production when requested), or `npx vercel deploy --temporary` if unlinked.\n3. Verify the live URL responds cleanly (and visually inspect with `browser_open` when applicable).",
        },
      ]

      for (const item of embedded) {
        draft.source(
          SkillV2.EmbeddedSource.make({
            type: "embedded",
            skill: SkillV2.Info.make({
              name: item.name,
              description: item.description,
              location: AbsolutePath.make(item.path),
              content: item.content,
            }),
          }),
        )
      }
    })
  }),
})
