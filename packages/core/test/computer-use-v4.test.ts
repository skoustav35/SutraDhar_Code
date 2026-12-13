import { describe, expect, test } from "bun:test"
import { formatSmartActionResult } from "@sutradhar/core/tool/computer-use"
import { searchToolRag } from "@sutradhar/core/tool/tool-rag"

describe("Computer Use v4 Forward-Thinking & Smart Action", () => {
  test("indexes computer_plan and computer_smart_action in Tool-RAG for forward-thinking workflows", () => {
    const planHits = searchToolRag("multi-step forward-thinking lookahead plan", "sutradhar-computer-use", 5)
    expect(planHits.some((h) => h.name === "computer_plan")).toBe(true)

    const smartHits = searchToolRag("single-round-trip self-healing smart click type", "sutradhar-computer-use", 5)
    expect(smartHits.some((h) => h.name === "computer_smart_action")).toBe(true)
  })

  test("formats smart_action delta observation and forward plan progress cleanly", () => {
    const formatted = formatSmartActionResult({
      ok: true,
      intent: "Click Search box and enter query",
      executedAction: "click_and_type",
      healedVia: "uia-live",
      x: 512,
      y: 184,
      postconditionPassed: true,
      planProgress: {
        goal: "Export monthly report from browser to Excel",
        currentStepIndex: 1,
        totalSteps: 4,
        nextStep: {
          step: 2,
          intent: "Click Download CSV",
          expectedOutcome: "Save As dialog opens",
        },
      },
      window: {
        id: "hwnd_101",
        title: "Analytics Dashboard",
        processName: "chrome",
        bounds: { x: 0, y: 0, width: 1280, height: 800 },
      },
      elements: [
        {
          ref: "@u1",
          role: "ControlType.Button",
          name: "Download CSV",
          bounds: { x: 920, y: 180, width: 120, height: 34 },
        },
      ],
    })

    expect(formatted).toContain("Smart Action: click_and_type")
    expect(formatted).toContain("grounding=uia-live @ 512,184")
    expect(formatted).toContain("Postcondition: PASSED")
    expect(formatted).toContain("Forward Plan [1/4 completed]: Export monthly report from browser to Excel")
    expect(formatted).toContain("NEXT -> Step 2: Click Download CSV (expect: Save As dialog opens)")
    expect(formatted).toContain('@u1 [Button] "Download CSV"')
  })
})
