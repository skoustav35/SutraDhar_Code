import { describe, expect, test } from "bun:test"
import {
  DEFAULT_PET_CONFIG,
  DEFAULT_PET_FEED,
  PET_DESIGNS,
  derivePetMood,
  getPetDesign,
  resolvePetDisplayName,
} from "./pet-designs"
import { stripMarkdownForSpeech } from "./pet-speech"

describe("Sutradhar Companion Pet Catalog & Speech Sanitizer", () => {
  test("provides 10 distinct aesthetic hand-drawn pet designs with unique IDs and voice profiles", () => {
    expect(PET_DESIGNS.length).toBe(10)
    const ids = new Set(PET_DESIGNS.map((p) => p.id))
    const names = new Set(PET_DESIGNS.map((p) => p.defaultName))
    expect(ids.size).toBe(10)
    expect(names.size).toBe(10)

    for (const pet of PET_DESIGNS) {
      expect(pet.species.length).toBeGreaterThan(3)
      expect(pet.styleLabel.length).toBeGreaterThan(3)
      expect(pet.accent.startsWith("#")).toBe(true)
      expect(pet.washPrimary.startsWith("#")).toBe(true)
      expect(pet.defaultPitch).toBeGreaterThan(0.7)
      expect(pet.defaultRate).toBeGreaterThan(0.8)
    }

    expect(getPetDesign("fukuro").defaultName).toBe("Mori")
    expect(resolvePetDisplayName({ ...DEFAULT_PET_CONFIG, designId: "shiba", customName: "" })).toBe("Mochi")
    expect(resolvePetDisplayName({ ...DEFAULT_PET_CONFIG, designId: "shiba", customName: "  Bolt  " })).toBe("Bolt")
  })

  test("derives reactive pet moods cleanly across voice, computer use, thinking, and completion states", () => {
    expect(derivePetMood(DEFAULT_PET_FEED, false, true)).toBe("listening")
    expect(derivePetMood(DEFAULT_PET_FEED, true, false)).toBe("speaking")
    expect(
      derivePetMood(
        { ...DEFAULT_PET_FEED, status: "computer_use", computerUse: { active: true, paused: false } },
        false,
        false,
      ),
    ).toBe("computer_use")
    expect(
      derivePetMood(
        { ...DEFAULT_PET_FEED, status: "paused", computerUse: { active: false, paused: true } },
        false,
        false,
      ),
    ).toBe("paused")
    expect(derivePetMood({ ...DEFAULT_PET_FEED, status: "thinking" }, false, false)).toBe("thinking")
    expect(derivePetMood({ ...DEFAULT_PET_FEED, status: "completed" }, false, false)).toBe("happy")
    expect(derivePetMood(DEFAULT_PET_FEED, false, false)).toBe("idle")
  })

  test("strips code blocks, markdown syntax, and URLs cleanly for natural spoken TTS", () => {
    const raw = [
      "### Summary",
      "I updated `submit.ts` and deployed to [Vercel](https://sutradhar-admin.vercel.app).",
      "```ts",
      "const x = 42;",
      "```",
      "**All checks passed!**",
    ].join("\n")

    const spoken = stripMarkdownForSpeech(raw)
    expect(spoken).not.toContain("```")
    expect(spoken).not.toContain("const x = 42")
    expect(spoken).not.toContain("https://")
    expect(spoken).toContain("I updated submit.ts and deployed to Vercel.")
    expect(spoken).toContain("I've written the code details in the chat.")
    expect(spoken).toContain("All checks passed!")
  })
})
