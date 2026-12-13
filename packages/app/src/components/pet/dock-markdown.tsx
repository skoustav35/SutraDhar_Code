import { For, Match, Show, Switch, createMemo, createSignal, type Component, type JSX } from "solid-js"

type DockBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "code"; lang: string; code: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "quote"; text: string }
  | { type: "hr" }
  | { type: "p"; text: string }

function parseMarkdownBlocks(raw: string): DockBlock[] {
  const text = (raw || "").replace(/\r\n/g, "\n").trim()
  if (!text) return []

  const lines = text.split("\n")
  const blocks: DockBlock[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]!
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    // Fenced code block ```lang ... ```
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_+#.-]*)\s*$/)
    if (fenceMatch) {
      const lang = (fenceMatch[1] || "code").toLowerCase()
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) {
        codeLines.push(lines[i]!)
        i++
      }
      if (i < lines.length && lines[i]!.trim().startsWith("```")) i++
      blocks.push({ type: "code", lang, code: codeLines.join("\n") })
      continue
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" })
      i++
      continue
    }

    // Headings
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/)
    if (headingMatch) {
      const level = Math.min(3, headingMatch[1]!.length) as 1 | 2 | 3
      blocks.push({ type: "heading", level, text: headingMatch[2]!.trim() })
      i++
      continue
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i]!.trim().startsWith(">")) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ""))
        i++
      }
      blocks.push({ type: "quote", text: quoteLines.join(" ") })
      continue
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*•]\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^[-*•]\s+/, ""))
        i++
      }
      blocks.push({ type: "ul", items })
      continue
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^\d+[.)]\s+/, ""))
        i++
      }
      blocks.push({ type: "ol", items })
      continue
    }

    // Paragraph (coalesce contiguous plain lines)
    const paraLines: string[] = [trimmed]
    i++
    while (i < lines.length) {
      const next = lines[i]!.trim()
      if (
        !next ||
        next.startsWith("```") ||
        /^#{1,3}\s+/.test(next) ||
        next.startsWith(">") ||
        /^[-*•]\s+/.test(next) ||
        /^\d+[.)]\s+/.test(next) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(next)
      ) {
        break
      }
      paraLines.push(next)
      i++
    }
    blocks.push({ type: "p", text: paraLines.join(" ") })
  }

  return blocks
}

function renderInlineMarkdown(text: string): JSX.Element[] {
  const nodes: JSX.Element[] = []
  // Match inline code, markdown links, bold, italic, strikethrough, or bare URLs
  const tokenRe =
    /(`[^`\n]+`|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|~~([^~\n]+)~~|\*([^*\n]+)\*|(https?:\/\/[^\s<)]+))/g

  let lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<>{text.slice(lastIndex, match.index)}</>)
    }
    const full = match[0]
    if (full.startsWith("`") && full.endsWith("`")) {
      nodes.push(<code class="dock-md-inline-code">{full.slice(1, -1)}</code>)
    } else if (match[2] && match[3]) {
      const href = match[3]
      nodes.push(
        <a class="dock-md-link" href={href} target="_blank" rel="noreferrer">
          {match[2]}
        </a>,
      )
    } else if (match[4] || match[5]) {
      nodes.push(<strong class="dock-md-strong">{match[4] || match[5]}</strong>)
    } else if (match[6]) {
      nodes.push(<del class="opacity-65">{match[6]}</del>)
    } else if (match[7]) {
      nodes.push(<em class="italic opacity-95">{match[7]}</em>)
    } else if (match[8]) {
      const href = match[8]
      nodes.push(
        <a class="dock-md-link" href={href} target="_blank" rel="noreferrer">
          {href}
        </a>,
      )
    } else {
      nodes.push(<>{full}</>)
    }
    lastIndex = tokenRe.lastIndex
  }

  if (lastIndex < text.length) {
    nodes.push(<>{text.slice(lastIndex)}</>)
  }
  return nodes
}

const DockCodeBlock: Component<{ lang: string; code: string }> = (props) => {
  const [copied, setCopied] = createSignal(false)
  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(props.code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1300)
    } catch {}
  }

  return (
    <div class="dock-md-code-wrap">
      <div class="dock-md-code-header">
        <span class="dock-md-code-lang">{props.lang || "code"}</span>
        <button type="button" class="dock-md-code-copy" onClick={() => void copyCode()}>
          {copied() ? "Copied" : "Copy"}
        </button>
      </div>
      <pre class="dock-md-pre">
        <code>{props.code}</code>
      </pre>
    </div>
  )
}

export const DockFormattedResponse: Component<{
  text: string
  streaming?: boolean
}> = (props) => {
  const blocks = createMemo(() => parseMarkdownBlocks(props.text))

  return (
    <div class="dock-md-root">
      <For each={blocks()}>
        {(block) => (
          <Switch>
            <Match when={block.type === "heading" && block}>
              {(h) => (
                <div class={`dock-md-h dock-md-h${h().level}`}>
                  {renderInlineMarkdown(h().text)}
                </div>
              )}
            </Match>
            <Match when={block.type === "code" && block}>
              {(c) => <DockCodeBlock lang={c().lang} code={c().code} />}
            </Match>
            <Match when={block.type === "quote" && block}>
              {(q) => <blockquote class="dock-md-quote">{renderInlineMarkdown(q().text)}</blockquote>}
            </Match>
            <Match when={block.type === "ul" && block}>
              {(list) => (
                <ul class="dock-md-ul">
                  <For each={list().items}>
                    {(item) => <li>{renderInlineMarkdown(item)}</li>}
                  </For>
                </ul>
              )}
            </Match>
            <Match when={block.type === "ol" && block}>
              {(list) => (
                <ol class="dock-md-ol">
                  <For each={list().items}>
                    {(item) => <li>{renderInlineMarkdown(item)}</li>}
                  </For>
                </ol>
              )}
            </Match>
            <Match when={block.type === "hr"}>
              <hr class="dock-md-hr" />
            </Match>
            <Match when={block.type === "p" && block}>
              {(p) => <p class="dock-md-p">{renderInlineMarkdown(p().text)}</p>}
            </Match>
          </Switch>
        )}
      </For>
      <Show when={props.streaming}>
        <span class="dock-stream-caret" aria-hidden="true" />
      </Show>
    </div>
  )
}
