import { Component, For, Match, Show, Switch, createMemo, onMount } from "solid-js"
import { Button } from "@sutradhar/ui/button"
import { Dialog } from "@sutradhar/ui/dialog"
import { Icon } from "@sutradhar/ui/icon"
import { usePlatform } from "@/context/platform"
import { isAppUpdateRequired } from "@/updater"
import {
  formatReleaseDate,
  parseReleaseNotes,
  useWhatsNew,
  type InlineSpan,
  type ReleaseBlock,
  type WhatsNewEntry,
} from "@/utils/whats-new-api"

const SpanList: Component<{ spans: readonly InlineSpan[] }> = (props) => (
  <For each={props.spans}>
    {(span) => (
      <Switch fallback={<>{span.text}</>}>
        <Match when={span.kind === "bold"}>
          <strong class="font-semibold text-text-strong">{span.text}</strong>
        </Match>
        <Match when={span.kind === "code"}>
          <code class="rounded bg-surface-base/90 border border-border-weak-base px-1.5 py-0.5 font-mono text-[11px] text-text-strong">
            {span.text}
          </code>
        </Match>
      </Switch>
    )}
  </For>
)

const RenderedNotes: Component<{ notes: string }> = (props) => {
  const blocks = createMemo<ReleaseBlock[]>(() => parseReleaseNotes(props.notes))
  return (
    <Show
      when={blocks().length > 0}
      fallback={<p class="text-[13px] italic text-text-weak">No detailed release notes published for this version yet.</p>}
    >
      <div class="flex flex-col gap-2">
        <For each={blocks()}>
          {(block) => (
            <Switch>
              <Match when={block.kind === "heading"}>
                <div
                  class="mt-1.5 first:mt-0 font-semibold text-text-strong tracking-[-0.01em]"
                  classList={{
                    "text-[15px]": block.kind === "heading" && block.level === 1,
                    "text-[13.5px]": block.kind === "heading" && block.level === 2,
                    "text-[12.5px] uppercase tracking-[0.06em] text-text-weak": block.kind === "heading" && block.level === 3,
                  }}
                >
                  <SpanList spans={block.spans} />
                </div>
              </Match>
              <Match when={block.kind === "bullet"}>
                <div class="flex items-start gap-2.5 text-[13px] leading-[1.55] text-text-base">
                  <Show
                    when={block.kind === "bullet" && block.marker}
                    fallback={
                      <span class="mt-[7px] size-1.5 shrink-0 rounded-full bg-emerald-500/85" aria-hidden="true" />
                    }
                  >
                    <span class="min-w-[18px] shrink-0 font-mono text-[11px] font-semibold text-text-weak">
                      {block.kind === "bullet" ? block.marker : ""}
                    </span>
                  </Show>
                  <div class="min-w-0 flex-1">
                    <SpanList spans={block.spans} />
                  </div>
                </div>
              </Match>
              <Match when={block.kind === "paragraph"}>
                <p class="text-[13px] leading-[1.6] text-text-base">
                  <SpanList spans={block.spans} />
                </p>
              </Match>
            </Switch>
          )}
        </For>
      </div>
    </Show>
  )
}

export const WhatsNewContent: Component<{ compact?: boolean }> = (props) => {
  const whatsNew = useWhatsNew()
  const platform = usePlatform()

  onMount(() => {
    void whatsNew.refresh()
    whatsNew.markSeen()
  })

  const payload = () => whatsNew.data()
  const updaterState = () => platform.updater?.state()
  const updateLocked = () => isAppUpdateRequired(updaterState())
  const currentVersion = () => payload()?.currentVersion || platform.version || "1.0.1"
  const latestVersion = () => payload()?.latestVersion || currentVersion()
  const hasUpdate = () => Boolean(payload()?.hasUpdate || updateLocked())

  const historyEntries = createMemo<WhatsNewEntry[]>(() => {
    const p = payload()
    if (!p) return []
    if (p.entries.length > 0) return [...p.entries]
    if (p.latestNotes.trim()) {
      return [
        {
          version: p.latestVersion,
          title: p.latestTitle || undefined,
          notes: p.latestNotes,
          publishedAt: p.updatedAt,
          mandatory: p.mandatory,
        },
      ]
    }
    return []
  })

  const featuredEntry = createMemo<WhatsNewEntry | undefined>(() => historyEntries()[0])
  const olderEntries = createMemo<WhatsNewEntry[]>(() => historyEntries().slice(1))

  const handleInstall = () => {
    void platform.updater?.install()
  }

  return (
    <div
      class="flex flex-col gap-5 w-full overflow-y-auto no-scrollbar"
      classList={{
        "p-1": props.compact,
        "p-6": !props.compact,
      }}
    >
      {/* Header Banner */}
      <div class="relative overflow-hidden rounded-xl border border-border-base bg-surface-raised-base/90 p-5 shadow-xs">
        <div
          class="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
          style={{
            background: hasUpdate()
              ? "linear-gradient(90deg, #10b981 0%, #0ea5e9 55%, #f59e0b 100%)"
              : "linear-gradient(90deg, #0ea5e9 0%, #6366f1 55%, #10b981 100%)",
          }}
        />
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div class="flex items-start gap-3.5 min-w-0">
            <div class="flex size-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-500">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12 3l1.9 4.7L18.6 9.6l-4.7 1.9L12 16.2l-1.9-4.7L5.4 9.6l4.7-1.9L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
            </div>
            <div class="flex flex-col gap-1 min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <h2 class="text-[16px] font-semibold tracking-[-0.015em] text-text-strong">What&apos;s New in Sutradhar Code</h2>
                <span class="inline-flex items-center rounded-full border border-border-base bg-surface-base px-2.5 py-0.5 font-mono text-[11px] font-medium text-text-weak">
                  Installed v{currentVersion()}
                </span>
                <Show
                  when={hasUpdate()}
                  fallback={
                    <span class="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      <span class="size-1.5 rounded-full bg-emerald-500" />
                      Up to date
                    </span>
                  }
                >
                  <span class="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    <span class="size-1.5 rounded-full bg-amber-500 animate-pulse" />
                    Update v{latestVersion()} available
                  </span>
                </Show>
              </div>
              <p class="text-[12.5px] text-text-weak">
                Official release notes, feature highlights, and stability fixes published for your desktop app.
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <Show when={updaterState()?.status === "ready" || updaterState()?.status === "downloading"}>
              <Button size="small" variant="primary" onClick={handleInstall}>
                <Icon name="circle-check" size="small" />
                <span>
                  {updaterState()?.status === "ready" ? `Install v${latestVersion()}` : "Installing…"}
                </span>
              </Button>
            </Show>
            <Button
              size="small"
              variant="secondary"
              disabled={whatsNew.loading() || updateLocked()}
              onClick={() => void whatsNew.refresh({ force: true })}
            >
              <span>{whatsNew.loading() ? "Refreshing…" : "Refresh"}</span>
            </Button>
          </div>
        </div>
      </div>

      {/* Loading / Error / Empty States */}
      <Show when={whatsNew.loading() && !payload()}>
        <div class="flex flex-col gap-3 rounded-xl border border-border-base bg-surface-raised-base/60 p-5 animate-pulse">
          <div class="h-4 w-44 rounded bg-surface-base" />
          <div class="h-3 w-full rounded bg-surface-base" />
          <div class="h-3 w-5/6 rounded bg-surface-base" />
          <div class="h-3 w-2/3 rounded bg-surface-base" />
        </div>
      </Show>

      <Show when={whatsNew.error() && !payload()}>
        <div class="flex items-center justify-between gap-4 rounded-xl border border-border-critical-base/40 bg-surface-critical-weak/30 px-4 py-3 text-[13px] text-text-base">
          <span>{whatsNew.error()}</span>
          <Show when={!updateLocked()}>
            <Button size="small" variant="secondary" onClick={() => void whatsNew.refresh({ force: true })}>
              Retry
            </Button>
          </Show>
        </div>
      </Show>

      {/* Featured Latest Release */}
      <Show when={featuredEntry()}>
        {(entry) => (
          <div class="rounded-xl border border-border-base bg-surface-base/75 p-5 shadow-2xs">
            <div class="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3.5 border-b border-border-weak-base">
              <div class="flex flex-wrap items-center gap-2">
                <span class="inline-flex items-center rounded-md bg-emerald-500/12 border border-emerald-500/30 px-2 py-0.5 font-mono text-[12px] font-bold text-emerald-600 dark:text-emerald-400">
                  v{entry().version}
                </span>
                <span class="inline-flex items-center rounded-full bg-surface-raised-base border border-border-base px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-text-weak">
                  Latest Release
                </span>
                <Show when={entry().version === currentVersion()}>
                  <span class="inline-flex items-center rounded-full bg-sky-500/10 border border-sky-500/25 px-2 py-0.5 text-[10.5px] font-semibold text-sky-600 dark:text-sky-400">
                    Installed
                  </span>
                </Show>
                <Show when={entry().title}>
                  <span class="text-[14px] font-semibold text-text-strong">· {entry().title}</span>
                </Show>
              </div>
              <span class="text-[11.5px] text-text-weak">{formatReleaseDate(entry().publishedAt)}</span>
            </div>
            <RenderedNotes notes={entry().notes} />
          </div>
        )}
      </Show>

      <Show when={!whatsNew.loading() && !featuredEntry() && !whatsNew.error()}>
        <div class="rounded-xl border border-border-base bg-surface-raised-base/50 p-6 text-center">
          <div class="text-[14px] font-medium text-text-strong">You&apos;re all caught up on v{currentVersion()}</div>
          <p class="mt-1 text-[12.5px] text-text-weak">
            New release notes and feature highlights published for Sutradhar Code will appear right here.
          </p>
        </div>
      </Show>

      {/* Previous Release History */}
      <Show when={olderEntries().length > 0}>
        <div class="flex flex-col gap-3">
          <div class="flex items-center justify-between px-0.5">
            <h3 class="text-[12px] font-semibold uppercase tracking-[0.08em] text-text-weak">Previous Releases</h3>
            <span class="text-[11px] text-text-weak">{olderEntries().length} earlier</span>
          </div>
          <div class="flex flex-col gap-3">
            <For each={olderEntries()}>
              {(item) => (
                <div class="rounded-xl border border-border-weak-base bg-surface-raised-base/45 p-4">
                  <div class="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2.5 border-b border-border-weak-base/70">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="inline-flex items-center rounded-md border border-border-base bg-surface-base px-2 py-0.5 font-mono text-[11.5px] font-semibold text-text-strong">
                        v{item.version}
                      </span>
                      <Show when={item.version === currentVersion()}>
                        <span class="inline-flex items-center rounded-full bg-sky-500/10 border border-sky-500/25 px-2 py-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-400">
                          Installed
                        </span>
                      </Show>
                      <Show when={item.title}>
                        <span class="text-[13px] font-semibold text-text-strong">{item.title}</span>
                      </Show>
                    </div>
                    <span class="text-[11px] text-text-weak">{formatReleaseDate(item.publishedAt)}</span>
                  </div>
                  <RenderedNotes notes={item.notes} />
                </div>
              )}
            </For>
          </div>
        </div>
      </Show>
    </div>
  )
}

export const DialogWhatsNew: Component = () => {
  return (
    <Dialog size="large" title="What's New" class="max-h-[82vh] overflow-hidden">
      <WhatsNewContent />
    </Dialog>
  )
}
