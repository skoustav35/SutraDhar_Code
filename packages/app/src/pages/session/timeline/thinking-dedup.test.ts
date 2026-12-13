import { describe, expect, mock, test } from "bun:test"
import type { AssistantMessage, Part, UserMessage } from "@sutradhar/sdk/v2"

mock.module("@sutradhar/session-ui/message-part", () => ({
  renderable: () => true,
  groupParts: (refs: Array<{ messageID: string; part: { id: string } }>) =>
    refs.map((ref) => ({
      type: "part" as const,
      key: ref.part.id,
      ref: { messageID: ref.messageID, partID: ref.part.id },
    })),
}))

const { Timeline } = await import("./rows")

describe("Timeline thinking & deduplication invariants", () => {
  const user: UserMessage = {
    id: "msg_u1",
    sessionID: "ses_1",
    role: "user",
    time: { created: 100 },
    agent: "build",
    model: { providerID: "openai", modelID: "gpt-5" },
  }

  const completedAssistant: AssistantMessage = {
    id: "msg_a1",
    sessionID: "ses_1",
    role: "assistant",
    parentID: "msg_u1",
    time: { created: 101, completed: 250 },
    finish: "stop",
    mode: "build",
    agent: "build",
    modelID: "gpt-5",
    providerID: "openai",
    path: { cwd: "/repo", root: "/repo" },
    cost: 0,
    tokens: { input: 10, output: 20, reasoning: 0, cache: { read: 0, write: 0 } },
  }

  const textPart: Part = {
    id: "prt_1",
    sessionID: "ses_1",
    messageID: "msg_a1",
    type: "text",
    text: "Hello from Sutradhar",
  }

  test("never emits a Thinking row once the latest assistant message has completed terminally", () => {
    const map = new Map<string, UserMessage | AssistantMessage>([
      [user.id, user],
      [completedAssistant.id, completedAssistant],
    ])
    const result = Timeline.constructSessionMessageRows(
      [
        { id: user.id, type: "user", text: "hi", time: { created: 100 } } as never,
        { id: completedAssistant.id, type: "assistant", time: { created: 101 } } as never,
      ],
      (id) => map.get(id),
      (id) => (id === completedAssistant.id ? [textPart] : []),
      false,
      "busy",
      true,
      [user],
    )

    const tags = result.rows.map((r) => r._tag)
    expect(tags).toContain("UserMessage")
    expect(tags).toContain("AssistantPart")
    expect(tags).not.toContain("Thinking")
  })

  test("deduplicates repeated assistant messages and repeated parts so chat output never doubles", () => {
    const map = new Map<string, UserMessage | AssistantMessage>([
      [user.id, user],
      [completedAssistant.id, completedAssistant],
    ])
    const result = Timeline.constructSessionMessageRows(
      [
        { id: user.id, type: "user", text: "hi", time: { created: 100 } } as never,
        { id: completedAssistant.id, type: "assistant", time: { created: 101 } } as never,
        { id: completedAssistant.id, type: "assistant", time: { created: 101 } } as never,
      ],
      (id) => map.get(id),
      (id) => (id === completedAssistant.id ? [textPart, textPart] : []),
      false,
      "idle",
      true,
      [user],
    )

    const assistantRows = result.rows.filter((r) => r._tag === "AssistantPart")
    expect(assistantRows).toHaveLength(1)
  })

  test("emits non-copyable Sponsored row only on completed turns when includeSponsored is true", () => {
    const map = new Map<string, UserMessage | AssistantMessage>([
      [user.id, user],
      [completedAssistant.id, completedAssistant],
    ])
    const freeRes = Timeline.constructSessionMessageRows(
      [
        { id: user.id, type: "user", text: "hi", time: { created: 100 } } as never,
        { id: completedAssistant.id, type: "assistant", time: { created: 101 } } as never,
      ],
      (id) => map.get(id),
      (id) => (id === completedAssistant.id ? [textPart] : []),
      false,
      "idle",
      true,
      [user],
      { includeSponsored: true, sponsoredCooldown: 1 },
    )
    expect(freeRes.rows.map((r) => r._tag)).toEqual(["UserMessage", "AssistantPart", "Sponsored"])

    const proRes = Timeline.constructSessionMessageRows(
      [
        { id: user.id, type: "user", text: "hi", time: { created: 100 } } as never,
        { id: completedAssistant.id, type: "assistant", time: { created: 101 } } as never,
      ],
      (id) => map.get(id),
      (id) => (id === completedAssistant.id ? [textPart] : []),
      false,
      "idle",
      true,
      [user],
      { includeSponsored: false, sponsoredCooldown: 1 },
    )
    expect(proRes.rows.map((r) => r._tag)).toEqual(["UserMessage", "AssistantPart"])
  })
})
