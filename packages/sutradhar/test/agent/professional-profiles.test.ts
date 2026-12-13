import { describe, expect, test } from "bun:test"
import { PROFESSIONAL_AGENT_PROFILES, professionalProfile } from "../../src/agent/professional-profiles"

describe("professional agent profiles", () => {
  test("profiles are unique and cover the professional workflow", () => {
    const names = PROFESSIONAL_AGENT_PROFILES.map((profile) => profile.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names).toEqual(
      expect.arrayContaining(["code", "debug", "verify", "review", "security", "computer", "browser", "desktop"]),
    )
  })

  test("all professional profiles allow fundamental read and edit tools", () => {
    for (const profile of PROFESSIONAL_AGENT_PROFILES) {
      expect(profile.permission.edit).toBe("allow")
      expect(profile.permission.glob).toBe("allow")
      expect(profile.permission.grep).toBe("allow")
      expect(profile.permission.read).toEqual({
        "*": "allow",
        "*.env": "ask",
        "*.env.*": "ask",
        "*.env.example": "allow",
      })
      expect(profile.prompt).toContain("read")
      expect(profile.prompt).toContain("write")
      expect(profile.prompt).toContain("edit")
    }
  })

  test("computer use keeps credential guardrails while enabling fundamental tools", () => {
    const profile = professionalProfile("computer")
    expect(profile?.permission["computer_*"]).toBe("allow")
    expect(profile?.permission["browser_*"]).toBe("allow")
    expect(profile?.permission.bash).toBeUndefined()
    expect(profile?.permission.edit).toBe("allow")
    expect(profile?.prompt).toContain("Never enter passwords, tokens, or one-time codes")

    expect(professionalProfile("browser")?.permission["browser_*"]).toBe("allow")
    expect(professionalProfile("desktop")?.permission["desktop_*"]).toBe("allow")
  })
})
