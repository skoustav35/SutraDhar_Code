// @refresh reload
import "@sutradhar/app/index.css"
import {
  DEFAULT_PET_CONFIG,
  DEFAULT_PET_FEED,
  SutradharPetWidget,
  type PetConfig,
  type PetLiveFeed,
} from "@sutradhar/app/pet"
import { createSignal, onCleanup, onMount } from "solid-js"
import { render } from "solid-js/web"

function shallowEqualConfig(a: PetConfig, b: PetConfig): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof PetConfig>
  for (const k of keys) {
    if (a[k] !== b[k]) return false
  }
  return true
}

function PetOverlayRoot() {
  const [config, setConfig] = createSignal<PetConfig>(DEFAULT_PET_CONFIG)
  const [feed, setFeed] = createSignal<PetLiveFeed>(DEFAULT_PET_FEED)
  let wrapperRef: HTMLDivElement | undefined

  const syncWindowBounds = () => {
    const el = wrapperRef
    if (!el || !window.api?.pet?.syncSize) return
    const rect = el.getBoundingClientRect()
    const w = Math.max(rect.width, el.scrollWidth)
    const h = Math.max(rect.height, el.scrollHeight)
    if (w < 100 || h < 36) return
    // Add generous +12px margin for Windows DPI fractional rounding & outer blur shadows
    window.api.pet.syncSize(Math.ceil(w) + 12, Math.ceil(h) + 12)
  }

  const scheduleWindowBoundsSync = () => {
    requestAnimationFrame(() => syncWindowBounds())
    setTimeout(() => syncWindowBounds(), 80)
    setTimeout(() => syncWindowBounds(), 360)
  }

  onMount(() => {
    void window.api.pet
      .status()
      .then((s) => {
        if (s.config) {
          setConfig((prev) => {
            const next = { ...prev, ...(s.config as Partial<PetConfig>) }
            return shallowEqualConfig(prev, next) ? prev : next
          })
        }
        if (s.feed) setFeed((prev) => ({ ...prev, ...(s.feed as Partial<PetLiveFeed>) }))
        scheduleWindowBoundsSync()
      })
      .catch(() => undefined)

    const offState = window.api.pet.onStateChanged((payload) => {
      if (payload.config) {
        setConfig((prev) => {
          const next = { ...prev, ...(payload.config as Partial<PetConfig>) }
          return shallowEqualConfig(prev, next) ? prev : next
        })
      }
      if (payload.feed) {
        setFeed((prev) => ({ ...prev, ...(payload.feed as Partial<PetLiveFeed>) }))
      }
      scheduleWindowBoundsSync()
    })

    const offFeed = window.api.pet.onFeedUpdated((nextFeed) => {
      setFeed((prev) => ({ ...prev, ...(nextFeed as Partial<PetLiveFeed>) }))
      scheduleWindowBoundsSync()
    })

    let ro: ResizeObserver | undefined
    if (wrapperRef && typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        syncWindowBounds()
      })
      ro.observe(wrapperRef)
    }

    onCleanup(() => {
      ro?.disconnect()
      offState()
      offFeed()
    })
  })

  const updateConfig = (patch: Partial<PetConfig>) => {
    const next = { ...config(), ...patch }
    if (!shallowEqualConfig(config(), next)) {
      setConfig(next)
      void window.api.pet.setConfig(next as unknown as Record<string, unknown>)
      scheduleWindowBoundsSync()
    }
  }

    return (
    <div ref={wrapperRef} class="inline-flex w-max shrink-0 items-start justify-center">
      <SutradharPetWidget
        config={config()}
        feed={feed()}
        standaloneWindow={true}
        enableSpeechOutput={true}
        onUpdateConfig={updateConfig}
        onSendPrompt={(text, source) => {
          setFeed((prev) => ({
            ...prev,
            status: "thinking",
            lastUserPrompt: text,
            errorText: undefined,
            thinkingText: source === "voice" ? "Executing your spoken prompt…" : "Sending to Sutradhar…",
            updatedAt: Date.now(),
          }))
          window.api.pet.sendPrompt(text, source)
        }}
        onStopGeneration={() => window.api.pet.sendAction("stop_generation")}
        onPauseResumeComputerUse={(pauseNext) =>
          window.api.pet.sendAction(pauseNext ? "pause_cu" : "resume_cu")
        }
        onFocusMainApp={() => window.api.pet.sendAction("focus_main")}
        onOpenStudio={() => window.api.pet.sendAction("open_studio")}
        onClosePet={() => void window.api.pet.close()}
      />
    </div>
  )
}

const mount = document.getElementById("pet-root")
if (mount) {
  render(() => <PetOverlayRoot />, mount)
}
