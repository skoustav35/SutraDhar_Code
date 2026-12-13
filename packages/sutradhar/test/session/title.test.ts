import { describe, expect, test } from "bun:test"
import { deriveFallbackTitle, sanitizeGeneratedTitle } from "@/session/prompt"
import type { SessionV1 } from "@sutradhar/core/v1/session"

function makeUserMessage(parts: SessionV1.Part[]): SessionV1.WithParts {
  return {
    info: {
      id: "msg_user_1" as never,
      sessionID: "ses_1" as never,
      role: "user",
      time: { created: 1 },
      agent: "build",
      model: { providerID: "sutradhar" as never, modelID: "gpt-free" as never },
    },
    parts,
  }
}

describe("session automatic title helpers", () => {
  test("sanitizeGeneratedTitle strips think blocks, prefixes, and quotes", () => {
    expect(sanitizeGeneratedTitle('<think>reasoning here</think>\n"Fix login button alignment"')).toBe(
      "Fix login button alignment",
    )
    expect(sanitizeGeneratedTitle("Title: Debug updater polling loop")).toBe("Debug updater polling loop")
    expect(sanitizeGeneratedTitle("New session - 2026-12-13T00:00:00.000Z")).toBeUndefined()
    expect(sanitizeGeneratedTitle("   <think>incomplete reasoning")).toBeUndefined()
  })

  test("deriveFallbackTitle produces clean titles from first prompt text or attachments", () => {
    const first = makeUserMessage([
      {
        id: "prt_1" as never,
        sessionID: "ses_1" as never,
        messageID: "msg_user_1" as never,
        type: "text",
        text: "  Why is chat auto naming failing on the first prompt? Check prompt.ts  ",
      },
    ])
    expect(deriveFallbackTitle(first)).toBe("Why is chat auto naming failing on the first prompt?")

    const fileOnly = makeUserMessage([
      {
        id: "prt_2" as never,
        sessionID: "ses_1" as never,
        messageID: "msg_user_1" as never,
        type: "file",
        mime: "image/png",
        url: "file:///tmp/screenshot-login.png",
        filename: "screenshot-login.png",
      },
    ])
    expect(deriveFallbackTitle(fileOnly)).toBe("Review screenshot-login.png")

    const empty = makeUserMessage([])
    expect(deriveFallbackTitle(empty)).toBe("Quick chat")
  })
})
