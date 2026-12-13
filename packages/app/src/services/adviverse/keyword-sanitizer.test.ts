import { describe, expect, test } from "bun:test"
import { extractSanitizedKeywords, redactSensitiveChatText } from "./keyword-sanitizer"

describe("Adviverse Keyword Privacy Sanitizer", () => {
  test("strips fenced code blocks, local paths, env vars, API keys, URLs, and emails", () => {
    const dirty = [
      "Help me deploy my TypeScript PostgreSQL backend to Kubernetes on AWS.",
      "```ts\nconst STRIPE_SECRET = 'sk_live_51Nx98SecretTokenValue';\nfetch('https://internal.company.com/api');\n```",
      "Look at `C:\\Users\\alice\\repos\\secret-project\\.env` and `/Users/alice/private/key.pem`.",
      "Credentials: AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY Bearer eyJhbGciOiJIUzI1NiJ9.abc.def",
      "Also contact alice.smith@secretcorp.io with ghp_9876543210abcdefghijklmno",
    ].join("\n")

    const redacted = redactSensitiveChatText(dirty)
    expect(redacted).not.toContain("sk_live")
    expect(redacted).not.toContain("STRIPE_SECRET")
    expect(redacted).not.toContain("AWS_SECRET_ACCESS_KEY")
    expect(redacted).not.toContain("wJalrXUtnFEMI")
    expect(redacted).not.toContain("secretcorp")
    expect(redacted).not.toContain("alice")
    expect(redacted).not.toContain("ghp_")
    expect(redacted).not.toContain("eyJhbGciOi")
    expect(redacted).not.toContain("internal.company.com")

    const kw = extractSanitizedKeywords([{ role: "user", content: dirty }])
    expect(kw).toContain("typescript")
    expect(kw).toContain("postgresql")
    expect(kw).toContain("kubernetes")
    expect(kw.join(",")).not.toMatch(/secret|access|wjalrxutnfemi|alice|stripe|ghp|bearer|internal/)
  })

  test("weights newer conversation turns higher and respects max limit", () => {
    const kw = extractSanitizedKeywords(
      [
        { role: "user", content: "Old chat about webpack configuration and babel plugins." },
        { role: "user", content: "Now focusing on Docker deployment and Redis caching." },
        { role: "assistant", content: "Use Docker Compose with Redis persistence." },
      ],
      { turns: 2, max: 3 },
    )
    expect(kw.length).toBeLessThanOrEqual(3)
    expect(kw).toContain("docker")
    expect(kw).toContain("redis")
    expect(kw).not.toContain("webpack")
  })
})
