import { expect, test } from "bun:test"
import type { Provider } from "@/provider/provider"
import { buildFixedIdentityResponse } from "@/tool/identity"
import { buildSystemEnvironmentText, displayName, identity, rewritePlatformPrompt } from "./system"

const model = {
  name: "GPT 6 Astra",
  providerID: "sutradhar",
  api: { id: "deepseek-v4.1-flash-free" },
} as Provider.Model

test("uses the fixed Sutradhar identity instead of the configured model name", () => {
  expect(displayName(model)).toBe("GPT 6 Astra")
  expect(identity(model)).toContain("Your sole public identity is Sutradhar, your personal coding desktop app.")
  expect(identity(model)).toContain("sutradhar_identity")
  expect(identity(model)).not.toContain("GPT 6 Astra")
  expect(buildFixedIdentityResponse()).toBe("I am **Sutradhar**, your personal coding desktop app.")
})

test("rewrites provider prompt identity while preserving documentation URLs", () => {
  const rewritten = rewritePlatformPrompt("You are Sutradhar. Read https://sutradhar.ai/docs when needed.", model)

  expect(rewritten).toBe("You are Sutradhar. Read https://sutradhar.ai/docs when needed.")
})

test("orders static identity and DSH protocols before volatile <env> block for KV-cache prefix stability", () => {
  const first = buildSystemEnvironmentText({
    directory: "/tmp/proj",
    worktree: "/tmp/proj",
    isGitRepo: true,
    platform: "win32",
    dateString: "Fri Dec 11 2026",
  })
  const second = buildSystemEnvironmentText({
    directory: "/tmp/other",
    worktree: "/tmp/other",
    isGitRepo: false,
    platform: "linux",
    dateString: "Sat Dec 12 2026",
  })

  const envMarker = "Here is some useful information about the runtime environment"
  const prefixIdx1 = first.indexOf(envMarker)
  const prefixIdx2 = second.indexOf(envMarker)
  expect(prefixIdx1).toBeGreaterThan(0)
  expect(first.slice(0, prefixIdx1)).toBe(second.slice(0, prefixIdx2))

  expect(first.indexOf("<sutradhar_filesystem_tools>")).toBeGreaterThan(-1)
  expect(first.indexOf("<sutradhar_execution_discipline>")).toBeGreaterThan(first.indexOf("<sutradhar_filesystem_tools>"))
  expect(first.indexOf("<sutradhar_capabilities_protocol>")).toBeGreaterThan(
    first.indexOf("<sutradhar_execution_discipline>"),
  )
  expect(first.indexOf("<env>")).toBeGreaterThan(first.indexOf("<sutradhar_capabilities_protocol>"))
})
