import { For, Show, createMemo, createSignal, type Component } from "solid-js"
import type { AssistantMessage } from "@sutradhar/sdk/v2"
import { Dialog } from "@sutradhar/ui/dialog"
import { Button } from "@sutradhar/ui/button"
import { ButtonV2 } from "@sutradhar/ui/v2/button-v2"
import { DialogFooter, DialogHeader, DialogTitleGroup, DialogV2 } from "@sutradhar/ui/v2/dialog-v2"
import { Icon } from "@sutradhar/ui/icon"
import { useDialog } from "@sutradhar/ui/context/dialog"
import { useLanguage } from "@/context/language"
import { useSDK } from "@/context/sdk"
import { useSettings } from "@/context/settings"
import { useSync } from "@/context/sync"
import { useProviders } from "@/hooks/use-providers"
import { getSessionContext } from "@/components/session/session-context-metrics"
import { sessionTitle } from "@/utils/session-title"

type TurnRow = {
  index: number
  id: string
  model: string
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
  total: number
}

export const DialogSessionTokens: Component<{ sessionID: string }> = (props) => {
  const sync = useSync()
  const dialog = useDialog()
  const language = useLanguage()
  const settings = useSettings()
  const sdk = useSDK()
  const providers = useProviders(() => sdk().directory)
  const [copied, setCopied] = createSignal(false)

  const info = createMemo(() => sync().session.get(props.sessionID))
  const messages = createMemo(() => sync().data.message[props.sessionID] ?? [])
  const title = createMemo(() => sessionTitle(info()?.title) ?? "Current Chat")
  const context = createMemo(() => getSessionContext(messages(), [...providers.all().values()]))

  const stats = createMemo(() => {
    const assistantMessages = messages().filter((m): m is AssistantMessage => m.role === "assistant")
    let input = 0
    let output = 0
    let reasoning = 0
    let cacheRead = 0
    let cacheWrite = 0
    let cost = 0

    const turns: TurnRow[] = []
    assistantMessages.forEach((msg, idx) => {
      const t = msg.tokens
      const rowInput = t?.input ?? 0
      const rowOutput = t?.output ?? 0
      const rowReasoning = t?.reasoning ?? 0
      const rowCacheRead = t?.cache?.read ?? 0
      const rowCacheWrite = t?.cache?.write ?? 0
      const rowTotal = rowInput + rowOutput + rowReasoning + rowCacheRead + rowCacheWrite
      input += rowInput
      output += rowOutput
      reasoning += rowReasoning
      cacheRead += rowCacheRead
      cacheWrite += rowCacheWrite
      cost += msg.cost ?? 0
      if (rowTotal > 0) {
        turns.push({
          index: idx + 1,
          id: msg.id,
          model: msg.modelID,
          input: rowInput,
          output: rowOutput,
          reasoning: rowReasoning,
          cacheRead: rowCacheRead,
          cacheWrite: rowCacheWrite,
          total: rowTotal,
        })
      }
    })

    const sessionCost = info()?.cost ?? cost
    const total = input + output + reasoning + cacheRead + cacheWrite
    const ioTotal = input + output
    const inputPct = ioTotal > 0 ? Math.round((input / ioTotal) * 100) : 50
    const outputPct = ioTotal > 0 ? 100 - inputPct : 50
    const cacheTotal = input + cacheRead
    const cacheHitPct = cacheTotal > 0 ? Math.round((cacheRead / cacheTotal) * 100) : 0

    return {
      input,
      output,
      reasoning,
      cacheRead,
      cacheWrite,
      total,
      ioTotal,
      inputPct,
      outputPct,
      cacheHitPct,
      cost: sessionCost,
      turns: turns.reverse(),
    }
  })

  const fmt = (n: number) => n.toLocaleString(language.intl())
  const fmtUsd = (n: number) =>
    new Intl.NumberFormat(language.intl(), {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: n > 0 && n < 0.01 ? 4 : 2,
      maximumFractionDigits: 4,
    }).format(n)

  const copySummary = async () => {
    const s = stats()
    const summary = [
      `Chat: ${title()}`,
      `Total Input Tokens: ${fmt(s.input)}`,
      `Total Output Tokens: ${fmt(s.output)}`,
      `Reasoning Tokens: ${fmt(s.reasoning)}`,
      `Cache Read / Write: ${fmt(s.cacheRead)} / ${fmt(s.cacheWrite)}`,
      `Grand Total Tokens: ${fmt(s.total)}`,
      `Estimated Cost: ${fmtUsd(s.cost)}`,
      `Turns: ${s.turns.length}`,
    ].join("\n")
    try {
      await navigator.clipboard.writeText(summary)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      // Ignore clipboard restrictions
    }
  }

  const body = () => {
    const s = stats()
    const ctx = context()
    return (
      <div class="flex flex-col gap-4 px-5 pb-4 pt-1 text-[#0f294a]">
        {/* Primary Input / Output Hero Cards */}
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div class="rounded-2xl border border-[#bae6fd] bg-gradient-to-b from-[#f0f9ff] to-[#e0f2fe]/60 p-3.5">
            <div class="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[#0369a1]">Total Input</div>
            <div class="mt-1 font-mono text-[22px] font-bold tracking-tight tabular-nums text-[#0f294a]">
              {fmt(s.input)}
            </div>
            <div class="mt-0.5 text-[11px] text-[#476785]">Prompt & context tokens</div>
          </div>

          <div class="rounded-2xl border border-[#c7d2fe] bg-gradient-to-b from-[#eef2ff] to-[#e0e7ff]/60 p-3.5">
            <div class="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[#4338ca]">Total Output</div>
            <div class="mt-1 font-mono text-[22px] font-bold tracking-tight tabular-nums text-[#0f294a]">
              {fmt(s.output)}
            </div>
            <div class="mt-0.5 text-[11px] text-[#476785]">Generated response tokens</div>
          </div>

          <div class="col-span-2 rounded-2xl border border-[#cbd5e1]/80 bg-[#f8fbff] p-3.5 sm:col-span-1">
            <div class="text-[10.5px] font-bold uppercase tracking-[0.09em] text-[#475569]">All Tokens</div>
            <div class="mt-1 font-mono text-[22px] font-bold tracking-tight tabular-nums text-[#0f294a]">
              {fmt(s.total)}
            </div>
            <div class="mt-0.5 text-[11px] text-[#476785]">
              {s.cost > 0 ? `Est. ${fmtUsd(s.cost)}` : `${s.turns.length} assistant turns`}
            </div>
          </div>
        </div>

        {/* Visual Input vs Output Ratio Bar */}
        <div class="rounded-2xl border border-[#e2e8f0] bg-[#f8fbff] p-3.5">
          <div class="flex items-center justify-between text-[11.5px] font-medium text-[#334155]">
            <span>Input vs Output Split</span>
            <span class="font-mono tabular-nums text-[#64748b]">
              {s.inputPct}% in · {s.outputPct}% out
            </span>
          </div>
          <div class="mt-2 flex h-2.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
            <div
              class="h-full bg-gradient-to-r from-[#0284c7] to-[#38bdf8]"
              style={{ width: `${s.inputPct}%` }}
            />
            <div
              class="h-full bg-gradient-to-r from-[#6366f1] to-[#4f46e5]"
              style={{ width: `${s.outputPct}%` }}
            />
          </div>
          <div class="mt-2.5 grid grid-cols-2 gap-2 text-[11.5px] text-[#475569] sm:grid-cols-4">
            <div class="rounded-lg bg-white px-2.5 py-1.5 border border-[#e2e8f0]/80">
              <div class="text-[10px] uppercase tracking-wider text-[#64748b]">Cache Read</div>
              <div class="font-mono font-semibold text-[#0f294a]">{fmt(s.cacheRead)}</div>
            </div>
            <div class="rounded-lg bg-white px-2.5 py-1.5 border border-[#e2e8f0]/80">
              <div class="text-[10px] uppercase tracking-wider text-[#64748b]">Cache Write</div>
              <div class="font-mono font-semibold text-[#0f294a]">{fmt(s.cacheWrite)}</div>
            </div>
            <div class="rounded-lg bg-white px-2.5 py-1.5 border border-[#e2e8f0]/80">
              <div class="text-[10px] uppercase tracking-wider text-[#64748b]">Reasoning</div>
              <div class="font-mono font-semibold text-[#0f294a]">{fmt(s.reasoning)}</div>
            </div>
            <div class="rounded-lg bg-white px-2.5 py-1.5 border border-[#e2e8f0]/80">
              <div class="text-[10px] uppercase tracking-wider text-[#64748b]">Context Used</div>
              <div class="font-mono font-semibold text-[#0f294a]">
                {ctx?.usage !== null && ctx?.usage !== undefined ? `${ctx.usage}%` : `${s.cacheHitPct}% cache`}
              </div>
            </div>
          </div>
        </div>

        {/* Per-Turn Breakdown */}
        <Show
          when={s.turns.length > 0}
          fallback={
            <div class="rounded-2xl border border-dashed border-[#cbd5e1] px-4 py-6 text-center text-[12.5px] text-[#64748b]">
              No token usage recorded for this chat yet. Send a message to see live input & output counts.
            </div>
          }
        >
          <div class="overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white">
            <div class="flex items-center justify-between border-b border-[#e2e8f0] bg-[#f8fbff] px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#475569]">
              <span>Per-Turn Breakdown ({s.turns.length})</span>
              <span>Input / Output</span>
            </div>
            <div class="max-h-52 divide-y divide-[#f1f5f9] overflow-y-auto">
              <For each={s.turns}>
                {(row) => (
                  <div class="flex items-center justify-between gap-3 px-3.5 py-2 text-[12px]">
                    <div class="flex min-w-0 items-center gap-2">
                      <span class="inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-[#eff6ff] font-mono text-[10.5px] font-semibold text-[#0369a1]">
                        #{row.index}
                      </span>
                      <span class="truncate font-medium text-[#0f294a]">{row.model}</span>
                    </div>
                    <div class="flex shrink-0 items-center gap-3 font-mono text-[11.5px] tabular-nums">
                      <span class="text-[#0369a1]" title="Input tokens">
                        {fmt(row.input)} in
                      </span>
                      <span class="text-[#4338ca]" title="Output tokens">
                        {fmt(row.output)} out
                      </span>
                      <Show when={row.cacheRead > 0}>
                        <span class="hidden text-[#64748b] sm:inline" title="Cache read">
                          ({fmt(row.cacheRead)} cached)
                        </span>
                      </Show>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </div>
        </Show>
      </div>
    )
  }

  if (settings.general.newLayoutDesigns()) {
    return (
      <DialogV2 class="w-full max-w-[580px]">
        <DialogHeader>
          <DialogTitleGroup
            title="Chat Token Usage"
            description={`${title()}${context()?.modelLabel ? ` · ${context()!.modelLabel}` : ""}`}
          />
        </DialogHeader>
        {body()}
        <DialogFooter>
          <ButtonV2
            variant="ghost"
            onClick={() => {
              void import("@/components/dialog-settings").then(({ DialogSettings }) => {
                void dialog.show(() => <DialogSettings defaultValue="analytics" />)
              })
            }}
          >
            <Icon name="sliders" class="size-3.5" />
            <span>Global Analytics</span>
          </ButtonV2>
          <ButtonV2 variant="ghost" onClick={() => void copySummary()}>
            <Icon name={copied() ? "check" : "copy"} class="size-3.5" />
            <span>{copied() ? "Copied" : "Copy summary"}</span>
          </ButtonV2>
          <ButtonV2 variant="contrast" onClick={() => dialog.close()}>
            Done
          </ButtonV2>
        </DialogFooter>
      </DialogV2>
    )
  }

  return (
    <Dialog title="Chat Token Usage" fit>
      <div class="w-[min(560px,92vw)]">
        {body()}
        <div class="flex justify-end gap-2 px-5 pb-4">
          <Button variant="ghost" onClick={() => void copySummary()}>
            {copied() ? "Copied" : "Copy summary"}
          </Button>
          <Button variant="primary" onClick={() => dialog.close()}>
            Done
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
