import { describe, expect, test } from "bun:test"
import {
  classifySpatialZone,
  controlClickPoint,
  findPhraseMatchesInOcr,
  rankDesktopControls,
  scoreDesktopControl,
  type GroundableControl,
  type OcrLineBox,
} from "./grounding"

describe("computer-use semantic grounding", () => {
  const sampleControls: GroundableControl[] = [
    {
      ref: "@u1",
      windowId: "1001",
      path: [0, 1],
      name: "Save changes to your document before closing",
      role: "ControlType.Text",
      enabled: true,
      bounds: { x: 100, y: 120, width: 420, height: 24 },
      source: "uia",
    },
    {
      ref: "@u2",
      windowId: "1001",
      path: [0, 2],
      name: "Save",
      role: "ControlType.Button",
      enabled: true,
      bounds: { x: 520, y: 420, width: 90, height: 34 },
      clickPoint: { x: 565, y: 437 },
      actions: ["InvokePattern"],
      source: "uia",
    },
    {
      ref: "@u3",
      windowId: "1001",
      path: [0, 3],
      name: "Save",
      role: "ControlType.Button",
      enabled: false,
      bounds: { x: 620, y: 420, width: 90, height: 34 },
      actions: ["InvokePattern"],
      source: "uia",
    },
    {
      ref: "@u4",
      windowId: "1001",
      path: [0, 4],
      name: "Search",
      role: "ControlType.Text",
      enabled: true,
      bounds: { x: 120, y: 40, width: 60, height: 22 },
      source: "uia",
    },
    {
      ref: "@u5",
      windowId: "1001",
      path: [0, 5],
      name: "Search files",
      role: "ControlType.Edit",
      enabled: true,
      bounds: { x: 190, y: 36, width: 280, height: 30 },
      actions: ["ValuePattern"],
      source: "uia",
    },
    {
      ref: "@u6",
      windowId: "1001",
      path: [0, 6],
      name: "Save Workspace Container",
      role: "ControlType.Pane",
      enabled: true,
      bounds: { x: 0, y: 0, width: 1280, height: 760 },
      source: "uia",
    },
  ]

  test("ranks enabled interactive Button above static Text, disabled Button, and giant Pane", () => {
    const ranked = rankDesktopControls(sampleControls, "Save")
    expect(ranked.length).toBeGreaterThan(0)
    expect(ranked[0]?.ref).toBe("@u2")
    expect(ranked[0]?.x).toBe(565)
    expect(ranked[0]?.y).toBe(437)
  })

  test("preferInput biases Edit control over exact-match static Text label", () => {
    const ranked = rankDesktopControls(sampleControls, "Search", { preferInput: true })
    expect(ranked.length).toBeGreaterThan(0)
    expect(ranked[0]?.ref).toBe("@u5")
    expect(ranked[0]?.role).toBe("ControlType.Edit")
  })

  test("honors explicit roleHint when disambiguating controls", () => {
    const editScore = scoreDesktopControl(sampleControls[4]!, "Search", { roleHint: "edit" })
    const textScore = scoreDesktopControl(sampleControls[3]!, "Search", { roleHint: "edit" })
    expect(editScore).toBeGreaterThan(textScore)
  })

  test("penalizes offscreen and disabled controls", () => {
    const active = scoreDesktopControl(sampleControls[1]!, "Save")
    const disabled = scoreDesktopControl(sampleControls[2]!, "Save")
    const offscreen = scoreDesktopControl({ ...sampleControls[1]!, offscreen: true }, "Save")
    expect(active).toBeGreaterThan(disabled)
    expect(active).toBeGreaterThan(offscreen)
  })

  test("computes multi-word OCR phrase click center instead of full wide toolbar line center", () => {
    const lines: OcrLineBox[] = [
      {
        text: "File Edit View Sign In Settings Help",
        x: 500,
        y: 25,
        bounds: { x: 10, y: 10, width: 980, height: 30 },
        words: [
          { text: "File", x: 30, y: 25, bounds: { x: 10, y: 10, width: 40, height: 30 } },
          { text: "Edit", x: 90, y: 25, bounds: { x: 70, y: 10, width: 40, height: 30 } },
          { text: "View", x: 150, y: 25, bounds: { x: 130, y: 10, width: 40, height: 30 } },
          { text: "Sign", x: 720, y: 25, bounds: { x: 700, y: 10, width: 40, height: 30 } },
          { text: "In", x: 765, y: 25, bounds: { x: 750, y: 10, width: 30, height: 30 } },
          { text: "Settings", x: 860, y: 25, bounds: { x: 820, y: 10, width: 80, height: 30 } },
          { text: "Help", x: 960, y: 25, bounds: { x: 940, y: 10, width: 40, height: 30 } },
        ],
      },
    ]

    const matches = findPhraseMatchesInOcr(lines, "Sign In")
    expect(matches.length).toBeGreaterThan(0)
    expect(matches[0]?.source).toBe("ocr-phrase")
    // Exact midpoint of [700..780] = 740, NOT 500 (the wide toolbar midpoint)!
    expect(matches[0]?.x).toBe(740)
    expect(matches[0]?.y).toBe(25)
  })

  test("prefers explicit UIA clickPoint over bounding box midpoint", () => {
    const pt = controlClickPoint(sampleControls[1]!)
    expect(pt).toEqual({ x: 565, y: 437 })
    const fallbackPt = controlClickPoint({ ...sampleControls[1]!, clickPoint: undefined })
    expect(fallbackPt).toEqual({ x: 565, y: 437 })
  })

  test("classifies spatial zones accurately relative to window bounds", () => {
    const win = { x: 0, y: 0, width: 1000, height: 800 }
    expect(classifySpatialZone({ x: 400, y: 20, width: 80, height: 30 }, win)).toBe("Top/Toolbar")
    expect(classifySpatialZone({ x: 40, y: 300, width: 120, height: 30 }, win)).toBe("Left")
    expect(classifySpatialZone({ x: 420, y: 360, width: 120, height: 30 }, win)).toBe("Center")
    expect(classifySpatialZone({ x: 840, y: 360, width: 120, height: 30 }, win)).toBe("Right")
    expect(classifySpatialZone({ x: 420, y: 740, width: 120, height: 30 }, win)).toBe("Bottom")
  })
})
