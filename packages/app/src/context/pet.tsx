import {
  Show,
  createContext,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  useContext,
  type Accessor,
  type ParentProps,
} from "solid-js"
import { Portal } from "solid-js/web"
import { useDialog } from "@sutradhar/ui/context/dialog"
import { usePlatform } from "@/context/platform"
import { showToast } from "@/utils/toast"
import {
  DEFAULT_PET_CONFIG,
  DEFAULT_PET_FEED,
  resolvePetDisplayName,
  type PetConfig,
  type PetLiveFeed,
} from "@/components/pet/pet-designs"
import { SutradharPetWidget } from "@/components/pet/pet-widget"

const PET_CONFIG_STORAGE_KEY = "sutradhar.pet.config.v1"

function readStoredPetConfig(): PetConfig {
  try {
    const raw = globalThis.localStorage?.getItem(PET_CONFIG_STORAGE_KEY)
    if (!raw) return DEFAULT_PET_CONFIG
    const parsed = JSON.parse(raw) as Partial<PetConfig>
    if (!parsed || typeof parsed !== "object") return DEFAULT_PET_CONFIG
    return { ...DEFAULT_PET_CONFIG, ...parsed }
  } catch {
    return DEFAULT_PET_CONFIG
  }
}

function saveStoredPetConfig(config: PetConfig) {
  try {
    globalThis.localStorage?.setItem(PET_CONFIG_STORAGE_KEY, JSON.stringify(config))
  } catch {}
}

type PetDesktopBridge = {
  open: (config?: PetConfig) => Promise<{ open: boolean; config?: PetConfig }>
  close: () => Promise<{ open: boolean }>
  toggle: (config?: PetConfig) => Promise<{ open: boolean; config?: PetConfig }>
  status: () => Promise<{ open: boolean; config?: PetConfig; feed?: PetLiveFeed }>
  setConfig: (config: PetConfig) => Promise<unknown>
  publishFeed: (feed: PetLiveFeed) => void
  onStateChanged?: (cb: (payload: { open: boolean; config?: PetConfig }) => void) => () => void
  onPromptFromPet?: (cb: (payload: { text: string; source: "text" | "voice" }) => void) => () => void
  onActionFromPet?: (
    cb: (payload: { action: "stop_generation" | "open_studio" | "focus_main" | "pause_cu" | "resume_cu" }) => void,
  ) => () => void
}

function getDesktopPetBridge(): PetDesktopBridge | undefined {
  if (typeof window === "undefined") return undefined
  const api = (window as unknown as { api?: { pet?: PetDesktopBridge } }).api
  return api?.pet
}

export interface PromptResponder {
  submitPrompt: (text: string, source: "text" | "voice") => Promise<void> | void
  stopGeneration?: () => Promise<void> | void
}

export interface SutradharPetContextValue {
  readonly config: Accessor<PetConfig>
  readonly isOpen: Accessor<boolean>
  readonly hasNativeWindow: Accessor<boolean>
  readonly feed: Accessor<PetLiveFeed>
  readonly updateConfig: (patch: Partial<PetConfig>) => void
  readonly openPet: () => Promise<void>
  readonly closePet: () => Promise<void>
  readonly togglePet: () => Promise<void>
  readonly openStudio: () => void
  readonly publishSessionFeed: (patch: Partial<PetLiveFeed>) => void
  readonly registerPromptResponder: (responder: PromptResponder) => () => void
  readonly sendPromptFromPet: (text: string, source: "text" | "voice") => void
  readonly stopActiveGeneration: () => void
}

// Module-level shared reactive store so dialogs rendered inside DialogProvider portals
// (which sit ABOVE SharedProviders in the tree) ALWAYS share the exact live Pet state!
const [sharedConfig, setSharedConfig] = createSignal<PetConfig>(readStoredPetConfig())
const [sharedIsOpen, setSharedIsOpen] = createSignal(false)
const [sharedFeed, setSharedFeed] = createSignal<PetLiveFeed>(DEFAULT_PET_FEED)
const sharedResponders: PromptResponder[] = []
let sharedOpenStudioFn: (() => void) | undefined

function updatePetConfigShared(patch: Partial<PetConfig>) {
  const next: PetConfig = { ...sharedConfig(), ...patch }
  setSharedConfig(next)
  saveStoredPetConfig(next)
  const bridge = getDesktopPetBridge()
  if (bridge) {
    void bridge.setConfig(next).catch(() => undefined)
  }
}

async function openPetShared() {
  const bridge = getDesktopPetBridge()
  if (bridge) {
    const res = await bridge.open(sharedConfig()).catch(() => ({ open: true }))
    setSharedIsOpen(res.open)
    bridge.publishFeed(sharedFeed())
    return
  }
  setSharedIsOpen(true)
}

async function closePetShared() {
  const bridge = getDesktopPetBridge()
  if (bridge) {
    await bridge.close().catch(() => undefined)
  }
  setSharedIsOpen(false)
}

async function togglePetShared() {
  if (sharedIsOpen()) {
    await closePetShared()
  } else {
    await openPetShared()
    showToast({
      title: "Sutradhar Top Dock active",
      description: "Floating Siri orb & Gemini 4 Live Mode ready at the top of your screen.",
    })
  }
}

function publishSessionFeedShared(patch: Partial<PetLiveFeed>) {
  const merged: PetLiveFeed = {
    ...sharedFeed(),
    ...patch,
    updatedAt: Date.now(),
  }
  setSharedFeed(merged)
  const bridge = getDesktopPetBridge()
  if (bridge) {
    bridge.publishFeed(merged)
  }
  if (
    sharedConfig().autoOpenOnComputerUse &&
    !sharedIsOpen() &&
    (merged.status === "computer_use" || merged.computerUse?.active)
  ) {
    void openPetShared()
  }
}

function registerPromptResponderShared(responder: PromptResponder) {
  sharedResponders.push(responder)
  return () => {
    const idx = sharedResponders.indexOf(responder)
    if (idx >= 0) sharedResponders.splice(idx, 1)
  }
}

function sendPromptFromPetShared(text: string, source: "text" | "voice") {
  const clean = text.trim()
  if (!clean) return
  const activeResponder = sharedResponders[sharedResponders.length - 1]
  if (!activeResponder) {
    publishSessionFeedShared({
      status: "error",
      lastUserPrompt: clean,
      errorText: "Open a workspace or chat tab in Sutradhar first so I know where to send your message.",
    })
    return
  }
  publishSessionFeedShared({
    status: "thinking",
    lastUserPrompt: clean,
    errorText: undefined,
    thinkingText: source === "voice" ? "Heard you — thinking…" : "Working on your request…",
  })
  void Promise.resolve(activeResponder.submitPrompt(clean, source)).catch((err) => {
    publishSessionFeedShared({
      status: "error",
      errorText: err instanceof Error ? err.message : String(err),
    })
  })
}

function stopActiveGenerationShared() {
  const activeResponder = sharedResponders[sharedResponders.length - 1]
  void activeResponder?.stopGeneration?.()
}

function createSharedPetContextValue(): SutradharPetContextValue {
  return {
    config: sharedConfig,
    isOpen: sharedIsOpen,
    hasNativeWindow: () => Boolean(getDesktopPetBridge()),
    feed: sharedFeed,
    updateConfig: updatePetConfigShared,
    openPet: openPetShared,
    closePet: closePetShared,
    togglePet: togglePetShared,
    openStudio: () => sharedOpenStudioFn?.(),
    publishSessionFeed: publishSessionFeedShared,
    registerPromptResponder: registerPromptResponderShared,
    sendPromptFromPet: sendPromptFromPetShared,
    stopActiveGeneration: stopActiveGenerationShared,
  }
}

const SutradharPetContext = createContext<SutradharPetContextValue>()

export function SutradharPetProvider(props: ParentProps) {
  const platform = usePlatform()
  let dialog: ReturnType<typeof useDialog> | undefined
  try {
    dialog = useDialog()
  } catch {
    dialog = undefined
  }

  const hasNativeWindow = createMemo(() => Boolean(getDesktopPetBridge()))

  const openStudio = () => {
    if (!dialog) return
    void import("@/components/pet/dialog-pet-studio").then((mod) => {
      dialog?.show(() => <mod.DialogPetStudio />)
    })
  }
  sharedOpenStudioFn = openStudio

  const handlePauseResumeCu = (pauseNext: boolean) => {
    if (pauseNext) {
      void platform.computerUse?.pause?.("Paused from Companion Pet")?.then(() => {
        publishSessionFeedShared({
          status: "paused",
          computerUse: {
            ...(sharedFeed().computerUse ?? { active: false }),
            paused: true,
            pauseReason: "Paused from Companion Pet",
          },
        })
      })
    } else {
      void platform.computerUse?.resume?.()?.then(() => {
        publishSessionFeedShared({
          status: "idle",
          computerUse: {
            ...(sharedFeed().computerUse ?? { active: false }),
            paused: false,
            pauseReason: undefined,
          },
        })
      })
    }
  }

  onMount(() => {
    const bridge = getDesktopPetBridge()
    if (!bridge) return

    void bridge
      .status()
      .then((s) => {
        setSharedIsOpen(Boolean(s.open))
        if (s.config) {
          const merged = { ...sharedConfig(), ...s.config }
          setSharedConfig(merged)
          saveStoredPetConfig(merged)
        }
      })
      .catch(() => undefined)

    const cleanups: Array<() => void> = []
    if (bridge.onStateChanged) {
      cleanups.push(
        bridge.onStateChanged((payload) => {
          setSharedIsOpen(Boolean(payload.open))
          if (payload.config) {
            setSharedConfig((prev) => {
              const merged = { ...prev, ...payload.config }
              saveStoredPetConfig(merged)
              return merged
            })
          }
        }),
      )
    }
    if (bridge.onPromptFromPet) {
      cleanups.push(
        bridge.onPromptFromPet((payload) => {
          sendPromptFromPetShared(payload.text, payload.source)
        }),
      )
    }
    if (bridge.onActionFromPet) {
      cleanups.push(
        bridge.onActionFromPet((payload) => {
          if (payload.action === "stop_generation") stopActiveGenerationShared()
          else if (payload.action === "open_studio") openStudio()
          else if (payload.action === "pause_cu") handlePauseResumeCu(true)
          else if (payload.action === "resume_cu") handlePauseResumeCu(false)
        }),
      )
    }
    onCleanup(() => cleanups.forEach((fn) => fn()))
  })

  const webAnchorStyle = createMemo(() => {
    const a = sharedConfig().anchor
    const isLive = Boolean(sharedConfig().liveMode)
    const width = sharedConfig().expanded ? (isLive ? "472px" : "436px") : isLive ? "392px" : "264px"
    if (a === "top-center") {
      return {
        position: "fixed" as const,
        "z-index": "9990",
        top: "10px",
        left: "50%",
        transform: "translateX(-50%)",
        width,
        "max-width": "calc(100vw - 24px)",
      }
    }
    return {
      position: "fixed" as const,
      "z-index": "9990",
      width,
      "max-width": "calc(100vw - 24px)",
      ...(a.includes("bottom") ? { bottom: "20px" } : { top: "56px" }),
      ...(a.includes("right") ? { right: "20px" } : { left: "20px" }),
    }
  })

  const value: SutradharPetContextValue = {
    ...createSharedPetContextValue(),
    hasNativeWindow,
    openStudio,
  }

  return (
    <SutradharPetContext.Provider value={value}>
      {props.children}
      <Show when={sharedIsOpen() && !hasNativeWindow()}>
        <Portal>
          <div style={webAnchorStyle()} data-component="pet-web-floating-portal">
            <SutradharPetWidget
              config={sharedConfig()}
              feed={sharedFeed()}
              enableSpeechOutput={true}
              onUpdateConfig={updatePetConfigShared}
              onSendPrompt={sendPromptFromPetShared}
              onStopGeneration={stopActiveGenerationShared}
              onPauseResumeComputerUse={handlePauseResumeCu}
              onOpenStudio={openStudio}
              onClosePet={() => void closePetShared()}
            />
          </div>
        </Portal>
      </Show>
    </SutradharPetContext.Provider>
  )
}

export function useSutradharPet(): SutradharPetContextValue {
  const ctx = useContext(SutradharPetContext)
  if (ctx) return ctx
  // Always return live shared reactive signals even when rendered inside a Portal
  // mounted above SutradharPetProvider (such as DialogProvider -> DialogPetStudio)!
  return createSharedPetContextValue()
}
