import { Popover } from "@kobalte/core/popover"
import { Button } from "@sutradhar/ui/button"
import { useDialog } from "@sutradhar/ui/context/dialog"
import { Dialog } from "@sutradhar/ui/dialog"
import { Icon } from "@sutradhar/ui/icon"
import { Tooltip } from "@sutradhar/ui/tooltip"
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onMount,
  Show,
  type Component,
  type ComponentProps,
  type JSX,
} from "solid-js"
import { useLanguage } from "@/context/language"
import { useLocal, type ModelKey } from "@/context/local"
import { useSettings } from "@/context/settings"
import { useSutradharEntitlement } from "@/context/entitlement"
import { useSutradharAuth } from "@/context/sutradhar-auth"
import { openSutradharAuthDialog } from "@/components/dialog-sutradhar-auth"
import { openProUpgradeDialog } from "@/components/dialog-pro-upgrade"
import { showToast } from "@/utils/toast"
import { decode64 } from "@/utils/base64"
import { ModelTooltip } from "../model-tooltip"
import {
  buildModelCatalog,
  isReasoningModel,
  modelCatalogKey,
  resolveModelCatalogTier,
  resolveModelCreditMultiplier,
  resolveModelDescription,
  type ModelCatalogItem,
} from "./model-catalog"
import "./model-selector-pane.css"

export type ModelVariantSelection = {
  readonly list: () => readonly string[]
  readonly current: () => string | undefined
  readonly set: (value: string | undefined) => void
}

export type ModelSelectionState = {
  readonly list: () => readonly ModelCatalogItem[]
  readonly current: () => ModelCatalogItem | undefined
  readonly recent?: () => readonly (ModelCatalogItem | undefined)[]
  readonly set: (value: ModelKey | undefined, options?: { recent?: boolean }) => void
  readonly visible?: (value: ModelKey) => boolean
  readonly variant?: ModelVariantSelection
}

type ModelSelectorTriggerProps = Omit<ComponentProps<typeof Popover.Trigger>, "as" | "ref">
type ModelSelectorTrigger = (props: ModelSelectorTriggerProps) => JSX.Element
type DismissCause = "escape" | "outside" | "select"

function resolveModelState(explicit?: ModelSelectionState): ModelSelectionState {
  if (explicit) return explicit
  return useLocal().model
}

function useSafeDirectory(hasExplicitModel: boolean) {
  if (hasExplicitModel) return () => ""
  const local = useLocal()
  return () => decode64(local.slug())
}

function formatVariantLabel(value: string): string {
  const clean = value.trim()
  if (!clean || clean.toLowerCase() === "default") return "Auto"
  if (clean.toLowerCase() === "medium") return "Med"
  if (clean.toLowerCase() === "minimal") return "Min"
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

function LockSignIcon() {
  return (
    <svg
      class="sutradhar-model-pane-lock-icon"
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5.25 7V5.25a2.75 2.75 0 1 1 5.5 0V7"
        stroke="currentColor"
        stroke-width="1.45"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <rect
        x="3.5"
        y="7"
        width="9"
        height="6.75"
        rx="2"
        stroke="currentColor"
        stroke-width="1.45"
      />
    </svg>
  )
}

function ThinkingOrbIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 1.9L9.45 5.95L13.5 7.4L9.45 8.85L8 12.9L6.55 8.85L2.5 7.4L6.55 5.95L8 1.9Z"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linejoin="round"
        fill="currentColor"
        fill-opacity="0.14"
      />
      <circle cx="12.6" cy="3.4" r="1" fill="currentColor" />
    </svg>
  )
}

export function ModelSelectorPane(props: {
  provider?: string
  model?: ModelSelectionState
  onSelect?: (item: ModelCatalogItem) => void
  onDismiss?: () => void
  onManage?: () => void
  onConnectProvider?: () => void
  onSync?: () => Promise<void> | void
  maxScrollHeight?: string
  showFooter?: boolean
  autofocusSearch?: boolean
}) {
  const model = resolveModelState(props.model)
  const settings = useSettings()
  const auth = useSutradharAuth()
  const entitlement = useSutradharEntitlement()
  let dialog: ReturnType<typeof useDialog> | undefined
  try {
    dialog = useDialog()
  } catch {
    dialog = undefined
  }
  const [activeIndex, setActiveIndex] = createSignal(0)
  let paneRef: HTMLDivElement | undefined
  const buttonRefs = new Map<number, HTMLButtonElement>()

  const catalog = createMemo(() =>
    buildModelCatalog({
      items: model.list(),
      recent: (model.recent?.() ?? []).filter((item): item is ModelCatalogItem => !!item),
      visible: model.visible,
      providerFilter: props.provider,
      tierFilter: "all",
    }),
  )

  const currentKey = createMemo(() => {
    const active = model.current()
    return active ? modelCatalogKey(active) : ""
  })

  const variantOptions = createMemo(() => {
    const raw = model.variant?.list?.() ?? []
    const cleaned = raw.filter((v) => typeof v === "string" && v.trim().length > 0)
    if (cleaned.length === 0) return []
    return ["default", ...cleaned]
  })

  const activeVariant = createMemo(() => model.variant?.current?.() ?? "default")
  const streamThinking = createMemo(() => settings.general.streamThinking())

  const activeVariantIndex = createMemo(() => {
    const opts = variantOptions()
    const idx = opts.indexOf(activeVariant())
    return idx >= 0 ? idx : 0
  })

  const effortProgressPercent = createMemo(() => {
    const opts = variantOptions()
    if (opts.length <= 1) return 0
    return (activeVariantIndex() / (opts.length - 1)) * 100
  })

  createEffect(
    on(
      () => catalog().unifiedFlat.length,
      (len) => {
        if (len === 0) {
          setActiveIndex(0)
          return
        }
        const selectedIdx = catalog().unifiedFlat.findIndex((entry) => modelCatalogKey(entry.item) === currentKey())
        if (selectedIdx >= 0) {
          setActiveIndex(selectedIdx)
          return
        }
        if (activeIndex() >= len) setActiveIndex(0)
      },
    ),
  )

  onMount(() => {
    if (props.autofocusSearch === false) return
    requestAnimationFrame(() => {
      paneRef?.focus({ preventScroll: true })
    })
  })

  const canUsePro = createMemo(() => entitlement.canUsePro())

  const isProLocked = (item: ModelCatalogItem) =>
    resolveModelCatalogTier(item) === "pro" && !canUsePro()

  const firstFreeModel = createMemo(() =>
    catalog().unifiedFlat.find((entry) => resolveModelCatalogTier(entry.item) === "free")?.item,
  )

  const openUpgradePrompt = (item?: ModelCatalogItem) => {
    props.onDismiss?.()
    if (dialog) {
      const freeFallback = firstFreeModel()
      const multiplier = item ? resolveModelCreditMultiplier(item) : undefined
      openProUpgradeDialog(dialog, {
        modelName: item ? item.name : "Sutradhar Pro",
        reason: item
          ? `${item.name}${multiplier ? ` (${multiplier})` : ""} is a Pro model. Upgrade to Sutradhar Pro to unlock it.`
          : "Upgrade to Sutradhar Pro to unlock all Pro models and remove ads.",
        freeModelName: freeFallback?.name,
        onSwitchToFree: freeFallback
          ? () => model.set({ providerID: freeFallback.provider.id, modelID: freeFallback.id }, { recent: true })
          : undefined,
      })
      return
    }
    showToast({
      title: item ? `${item.name} · Pro Model` : "Sutradhar Pro",
      description: "Upgrade to Sutradhar Pro to unlock Pro models.",
    })
  }

  const selectItem = (item: ModelCatalogItem) => {
    if (isProLocked(item)) {
      openUpgradePrompt(item)
      return
    }
    model.set({ providerID: item.provider.id, modelID: item.id }, { recent: true })
    props.onSelect?.(item)
  }

  const moveHighlight = (delta: number) => {
    const list = catalog().unifiedFlat
    if (list.length === 0) return
    const next = (activeIndex() + delta + list.length) % list.length
    setActiveIndex(next)
    buttonRefs.get(next)?.scrollIntoView({ block: "nearest" })
  }

  const handleKeyDown = (event: KeyboardEvent) => {
    const list = catalog().unifiedFlat
    if (event.key === "ArrowDown") {
      event.preventDefault()
      moveHighlight(1)
      return
    }
    if (event.key === "ArrowUp") {
      event.preventDefault()
      moveHighlight(-1)
      return
    }
    if (event.key === "Home" && list.length > 0) {
      event.preventDefault()
      setActiveIndex(0)
      buttonRefs.get(0)?.scrollIntoView({ block: "nearest" })
      return
    }
    if (event.key === "End" && list.length > 0) {
      event.preventDefault()
      const last = list.length - 1
      setActiveIndex(last)
      buttonRefs.get(last)?.scrollIntoView({ block: "nearest" })
      return
    }
    if (event.key === "Enter") {
      const target = list[activeIndex()]
      if (!target) return
      event.preventDefault()
      selectItem(target.item)
    }
  }

  const indexFor = (groupId: string, item: ModelCatalogItem) =>
    catalog().unifiedFlat.findIndex(
      (entry) => entry.groupId === groupId && modelCatalogKey(entry.item) === modelCatalogKey(item),
    )

  const renderRow = (item: ModelCatalogItem, groupId: string) => {
    const index = () => indexFor(groupId, item)
    const isSelected = () => modelCatalogKey(item) === currentKey()
    const isActive = () => index() === activeIndex()
    const reasoning = isReasoningModel(item)
    const tier = resolveModelCatalogTier(item)
    const isFreeTier = tier === "free"
    const creditMultiplier = resolveModelCreditMultiplier(item)
    const locked = createMemo(() => tier === "pro" && !canUsePro())

    const row = (
      <button
        type="button"
        ref={(el) => {
          const i = index()
          if (i >= 0) buttonRefs.set(i, el)
        }}
        class="sutradhar-model-pane-item"
        data-active={isActive() ? "true" : undefined}
        data-selected={isSelected() ? "true" : undefined}
        data-locked={locked() ? "true" : undefined}
        data-model-id={item.id}
        data-provider-id={item.provider.id}
        data-model-tier={tier}
        onMouseEnter={() => {
          const i = index()
          if (i >= 0) setActiveIndex(i)
        }}
        onClick={() => selectItem(item)}
      >
        <span class="sutradhar-model-pane-item-copy">
          <span class="sutradhar-model-pane-item-name">{item.name}</span>
        </span>

        <span class="sutradhar-model-pane-meta">
          <Show when={creditMultiplier}>
            <span
              class="sutradhar-model-pane-multiplier"
              data-locked={locked() ? "true" : undefined}
              title={`Pro model · ${creditMultiplier} credit multiplier`}
            >
              {creditMultiplier}
            </span>
          </Show>
          <Show when={locked()}>
            <span
              class="sutradhar-model-pane-lock"
              aria-label="Pro model locked — upgrade required"
              title="Upgrade to Pro to unlock"
            >
              <LockSignIcon />
            </span>
          </Show>
          <Show when={isSelected() && !locked()}>
            <span class="sutradhar-model-pane-check" aria-hidden="true">
              <Icon name="check" size="small" />
            </span>
          </Show>
        </span>
      </button>
    )

    if (!item.limit?.context) return row
    return (
      <Tooltip
        class="w-full"
        placement="right-start"
        gutter={10}
        value={
          <ModelTooltip
            v2
            model={{
              id: item.id,
              name: item.name,
              description: resolveModelDescription(item),
              provider: { name: item.provider.name },
              capabilities: {
                reasoning,
                input: item.capabilities?.input ?? { text: true, image: false, audio: false, video: false, pdf: false },
              },
              limit: { context: item.limit.context },
            }}
            latest={item.latest}
            free={isFreeTier}
          />
        }
      >
        {row}
      </Tooltip>
    )
  }

  const multipleProviders = createMemo(() => catalog().groups.length > 1)
  const showUpgradeFooter = createMemo(
    () => props.showFooter !== false && auth.isAuthenticated() && !canUsePro() && catalog().proCount > 0,
  )

  return (
    <div
      ref={paneRef}
      tabIndex={-1}
      class="sutradhar-model-pane"
      data-component="model-selector-pane"
      onKeyDown={handleKeyDown}
    >
      <div
        class="sutradhar-model-pane-scroll"
        style={props.maxScrollHeight ? { "max-height": props.maxScrollHeight } : undefined}
      >
        <Show
          when={auth.isAuthenticated()}
          fallback={
            <div class="sutradhar-model-pane-empty space-y-2.5 py-5">
              <div class="text-[12.5px] font-medium text-text-strong">Sign in to view models</div>
              <div class="text-[11px] leading-relaxed text-text-weak">
                Sign in with your Sutradhar account to access Free and Pro models.
              </div>
              <div class="pt-1 flex justify-center">
                <Button
                  size="small"
                  variant="primary"
                  onClick={() => {
                    props.onDismiss?.()
                    if (dialog) openSutradharAuthDialog(dialog, true)
                    else void auth.startGoogleSignIn()
                  }}
                >
                  Sign In
                </Button>
              </div>
            </div>
          }
        >
          <Show
            when={catalog().totalCount > 0}
            fallback={
              <div class="sutradhar-model-pane-empty">
                <div>No models available</div>
              </div>
            }
          >
            <div class="sutradhar-model-pane-list" role="listbox" aria-label="Models">
              <For each={catalog().groups}>
                {(group) => (
                  <div class="sutradhar-model-pane-group" data-provider-group={group.id}>
                    <Show when={multipleProviders()}>
                      <div class="sutradhar-model-pane-group-label">{group.label}</div>
                    </Show>
                    <For each={group.items}>{(item) => renderRow(item, group.id)}</For>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </Show>
      </div>

      {/* Polished macOS-style Thinking Control Card */}
      <Show when={auth.isAuthenticated() && catalog().totalCount > 0}>
        <div class="sutradhar-model-pane-thinking-wrap" data-slot="model-thinking-selector">
          <div class="sutradhar-model-pane-thinking-card" data-enabled={streamThinking() ? "true" : "false"}>
            <button
              type="button"
              role="switch"
              aria-checked={streamThinking()}
              class="sutradhar-model-pane-thinking-toggle-row"
              onClick={() => settings.general.setStreamThinking(!streamThinking())}
            >
              <span class="sutradhar-model-pane-thinking-orb" data-active={streamThinking() ? "true" : undefined}>
                <ThinkingOrbIcon />
              </span>
              <span class="sutradhar-model-pane-thinking-copy">
                <span class="sutradhar-model-pane-thinking-title">Thinking</span>
                <span class="sutradhar-model-pane-thinking-state">
                  {streamThinking() ? "Live reasoning" : "Standard"}
                </span>
              </span>
              <span class="sutradhar-model-pane-switch" data-checked={streamThinking() ? "true" : undefined} aria-hidden="true">
                <span class="sutradhar-model-pane-switch-thumb" />
              </span>
            </button>

            <Show when={variantOptions().length > 1 && model.variant}>
              <div class="sutradhar-model-pane-effort" role="radiogroup" aria-label="Thinking depth">
                <div class="sutradhar-model-pane-effort-track" aria-hidden="true">
                  <div
                    class="sutradhar-model-pane-effort-fill"
                    style={{ width: `${effortProgressPercent()}%` }}
                  />
                </div>
                <div class="sutradhar-model-pane-effort-stops">
                  <For each={variantOptions()}>
                    {(variant, idx) => {
                      const selected = () => activeVariant() === variant
                      const passed = () => idx() <= activeVariantIndex()
                      return (
                        <button
                          type="button"
                          role="radio"
                          aria-checked={selected()}
                          class="sutradhar-model-pane-effort-stop"
                          data-selected={selected() ? "true" : undefined}
                          data-passed={passed() ? "true" : undefined}
                          onClick={() => model.variant?.set(variant === "default" ? undefined : variant)}
                        >
                          <span class="sutradhar-model-pane-effort-dot" />
                          <span class="sutradhar-model-pane-effort-label">{formatVariantLabel(variant)}</span>
                        </button>
                      )
                    }}
                  </For>
                </div>
              </div>
            </Show>
          </div>
        </div>
      </Show>

      <Show when={showUpgradeFooter()}>
        <div class="sutradhar-model-pane-footer" data-slot="model-pane-footer">
          <button
            type="button"
            class="sutradhar-model-pane-upgrade"
            onClick={() => openUpgradePrompt()}
          >
            <span class="sutradhar-model-pane-upgrade-left">
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M8 1.75L9.65 6.35L14.25 8L9.65 9.65L8 14.25L6.35 9.65L1.75 8L6.35 6.35L8 1.75Z"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linejoin="round"
                />
              </svg>
              <span>Upgrade to Pro</span>
            </span>
            <span class="sutradhar-model-pane-upgrade-hint">Unlock</span>
          </button>
        </div>
      </Show>
    </div>
  )
}

function UnifiedModelPopover(props: {
  provider?: string
  model?: ModelSelectionState
  trigger: ModelSelectorTrigger
  onClose?: (cause?: "escape" | "select") => void
  onSync?: () => Promise<void> | void
}) {
  const [open, setOpen] = createSignal(false)
  const [dismiss, setDismiss] = createSignal<DismissCause | null>(null)
  const language = useLanguage()

  const close = (cause: DismissCause) => {
    setDismiss(cause)
    setOpen(false)
  }

  return (
    <Popover
      open={open()}
      onOpenChange={(next) => {
        if (next) setDismiss(null)
        setOpen(next)
      }}
      modal={false}
      placement="top-start"
      gutter={8}
    >
      <Popover.Trigger as={props.trigger} />
      <Popover.Portal>
        <Popover.Content
          class="sutradhar-model-popover"
          onEscapeKeyDown={(event) => {
            close("escape")
            event.preventDefault()
            event.stopPropagation()
          }}
          onPointerDownOutside={() => close("outside")}
          onFocusOutside={() => close("outside")}
          onCloseAutoFocus={(event) => {
            const cause = dismiss()
            if (cause === "outside") event.preventDefault()
            if (cause === "escape" || cause === "select") {
              event.preventDefault()
              props.onClose?.(cause)
            }
            setDismiss(null)
          }}
        >
          <Popover.Title class="sr-only">{language.t("dialog.model.select.title")}</Popover.Title>
          <Show when={open()}>
            <ModelSelectorPane
              provider={props.provider}
              model={props.model}
              onSelect={() => close("select")}
              onDismiss={() => close("outside")}
            />
          </Show>
        </Popover.Content>
      </Popover.Portal>
    </Popover>
  )
}

export function ModelSelectorPopover(props: {
  provider?: string
  model?: ModelSelectionState
  trigger: ModelSelectorTrigger
  onClose?: (cause?: "escape" | "select") => void
  onSync?: () => Promise<void> | void
}) {
  return (
    <UnifiedModelPopover
      provider={props.provider}
      model={props.model}
      trigger={props.trigger}
      onClose={(cause) => props.onClose?.(cause ?? "escape")}
      onSync={props.onSync}
    />
  )
}

export function ModelSelectorPopoverV2(props: {
  provider?: string
  model?: ModelSelectionState
  trigger: ModelSelectorTrigger
  onClose?: () => void
  onSync?: () => Promise<void> | void
}) {
  return (
    <UnifiedModelPopover
      provider={props.provider}
      model={props.model}
      trigger={props.trigger}
      onClose={() => props.onClose?.()}
      onSync={props.onSync}
    />
  )
}

export const DialogSelectModel: Component<{
  provider?: string
  model?: ModelSelectionState
  onSync?: () => Promise<void> | void
}> = (props) => {
  const dialog = useDialog()
  const language = useLanguage()
  const directory = useSafeDirectory(Boolean(props.model))

  const handleConnectProvider = () => {
    void import("../dialog-connect-provider").then((mod) => {
      void dialog.show(() => <mod.DialogConnectProvider directory={directory} />)
    })
  }

  return (
    <Dialog
      title={language.t("dialog.model.select.title")}
      action={
        <Button class="h-7 -my-1 text-14-medium" icon="plus-small" tabIndex={-1} onClick={handleConnectProvider}>
          {language.t("command.provider.connect")}
        </Button>
      }
    >
      <ModelSelectorPane
        provider={props.provider}
        model={props.model}
        onSelect={() => dialog.close()}
        onDismiss={() => dialog.close()}
        maxScrollHeight="360px"
      />
    </Dialog>
  )
}

export const DialogSelectModelUnpaid: Component<{
  model?: ModelSelectionState
  onSync?: () => Promise<void> | void
}> = (props) => <DialogSelectModel model={props.model} onSync={props.onSync} />

export const DialogSelectModelUnpaidV2: Component<{
  model?: ModelSelectionState
  onSync?: () => Promise<void> | void
}> = (props) => <DialogSelectModel model={props.model} onSync={props.onSync} />
