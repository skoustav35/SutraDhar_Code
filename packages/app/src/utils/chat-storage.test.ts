import { describe, expect, test } from "bun:test"
import {
  getChatStorageDirectory,
  isChatModeSession,
  isChatStorageDirectory,
  trackChatSession,
  untrackChatSession,
} from "./chat-storage"
import { FEATURED_PREMADE_AGENTS, formatAgentLabel, getAgentMeta } from "./premade-agents"

describe("chat storage isolation", () => {
  test("derives a dedicated user-system chat directory separate from workspace directories", () => {
    const dir = getChatStorageDirectory({ state: "C:\\Users\\skous\\.sutradhar\\state" })
    expect(dir).toBe("C:/Users/skous/.sutradhar/state/chats")
    expect(isChatStorageDirectory(dir, dir)).toBe(true)
    expect(isChatStorageDirectory("C:\\Users\\skous\\.sutradhar\\state\\chats", dir)).toBe(true)
    expect(isChatStorageDirectory("C:\\Users\\skous\\Downloads\\sutradhar-code", dir)).toBe(false)
  })

  test("strictly separates chat-mode sessions from unified Agent/IDE workspace sessions", () => {
    const chatDir = "C:/Users/skous/.sutradhar/state/chats"

    expect(
      isChatModeSession({ id: "ses_chat_1", directory: chatDir, agent: "architect" }, chatDir, {}),
    ).toBe(true)
    expect(
      isChatModeSession({ id: "ses_chat_2", directory: "C:/Users/skous/Downloads/repo", agent: "chat" }, chatDir, {}),
    ).toBe(true)
    expect(
      isChatModeSession({ id: "ses_agent_1", directory: "C:/Users/skous/Downloads/repo", agent: "build" }, chatDir, {}),
    ).toBe(false)
    expect(
      isChatModeSession({ id: "ses_ide_1", directory: "C:/Users/skous/Downloads/repo", agent: "architect" }, chatDir, {}),
    ).toBe(false)

    trackChatSession("ses_tracked")
    expect(
      isChatModeSession({ id: "ses_tracked", directory: "C:/Users/skous/Downloads/repo", agent: "build" }, chatDir),
    ).toBe(true)
    untrackChatSession("ses_tracked")
    expect(
      isChatModeSession({ id: "ses_tracked", directory: "C:/Users/skous/Downloads/repo", agent: "build" }, chatDir),
    ).toBe(false)
  })
})

describe("premade specialist agents", () => {
  test("ships at least 5 polished premade specialist agents with metadata", () => {
    expect(FEATURED_PREMADE_AGENTS.length).toBeGreaterThanOrEqual(5)
    for (const agent of FEATURED_PREMADE_AGENTS) {
      expect(agent.name.length).toBeGreaterThan(0)
      expect(agent.label.length).toBeGreaterThan(0)
      expect(agent.tagline.length).toBeGreaterThan(0)
      expect(agent.description.length).toBeGreaterThan(10)
      expect(agent.starterPrompt.length).toBeGreaterThan(20)
      expect(getAgentMeta(agent.name)).toBeDefined()
      expect(formatAgentLabel(agent.name)).toBe(agent.label)
    }
  })
})
