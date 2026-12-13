import { describe, expect, test } from "bun:test"
import { formatReleaseDate, parseInlineSpans, parseReleaseNotes } from "./whats-new-parser"

describe("whats-new-api helpers", () => {
  test("parseInlineSpans extracts bold and inline code tokens safely", () => {
    expect(parseInlineSpans("Added **Integrated Browser** via `browser_open` tool")).toEqual([
      { kind: "text", text: "Added " },
      { kind: "bold", text: "Integrated Browser" },
      { kind: "text", text: " via " },
      { kind: "code", text: "browser_open" },
      { kind: "text", text: " tool" },
    ])
  })

  test("parseReleaseNotes parses headings, bullets, numbered items, and paragraphs", () => {
    const blocks = parseReleaseNotes(
      [
        "## Highlights",
        "- Faster **Model Sync** with silent background checks",
        "1. Fixed `sutradhar.md` `/init` creation",
        "Enjoy the update!",
      ].join("\n"),
    )
    expect(blocks).toHaveLength(4)
    expect(blocks[0]).toMatchObject({ kind: "heading", level: 2 })
    expect(blocks[1]).toMatchObject({ kind: "bullet", marker: undefined })
    expect(blocks[2]).toMatchObject({ kind: "bullet", marker: "1." })
    expect(blocks[3]).toMatchObject({ kind: "paragraph" })
  })

  test("formatReleaseDate handles missing and recent timestamps", () => {
    expect(formatReleaseDate(0)).toBe("Recently published")
    expect(formatReleaseDate(Date.now() - 10_000)).toBe("Just now")
    expect(formatReleaseDate(Date.now() - 300_000)).toBe("5 mins ago")
  })
})
