import { For, createSignal, onCleanup, onMount, type Component } from "solid-js"
import { Dialog } from "@sutradhar/ui/dialog"
import { useDialog } from "@sutradhar/ui/context/dialog"
import { useSutradharPet } from "@/context/pet"
import {
  DEFAULT_GEMINI_LIVE_MODELS,
  GEMINI_ADVANCED_VOICES,
  type GeminiLiveModelOption,
  type PetAnchor,
} from "./pet-designs"
import { fetchGeminiLiveConfig } from "./gemini-live-session"
import { PetSpeechOutputController } from "./pet-speech"
import { SiriAuroraOrb } from "./pet-widget"
import "./pet-widget.css"

const ANCHOR_OPTIONS: readonly { id: PetAnchor; label: string }[] = [
  { id: "top-center", label: "Top Center (Dynamic Island)" },
  { id: "top-right", label: "Top Right" },
  { id: "top-left", label: "Top Left" },
  { id: "bottom-right", label: "Bottom Right" },
  { id: "bottom-left", label: "Bottom Left" },
]

export const DialogPetStudio: Component = () => {
  const dialog = useDialog()
  const pet = useSutradharPet()
  const [models, setModels] = createSignal<GeminiLiveModelOption[]>([...DEFAULT_GEMINI_LIVE_MODELS])
  const [previewing, setPreviewing] = createSignal(false)
  const previewTts = new PetSpeechOutputController(setPreviewing)

  onMount(() => {
    void fetchGeminiLiveConfig()
      .then((cfg) => {
        if (cfg.ok && Array.isArray(cfg.models) && cfg.models.length > 0) setModels(cfg.models)
      })
      .catch(() => undefined)
  })

  onCleanup(() => {
    previewTts.stop()
  })

  const previewGeminiVoice = () => {
    if (previewing()) {
      previewTts.stop()
      return
    }
    const voice = pet.config().liveVoice || "Aoede"
    previewTts.speak(
      `Hello! You are listening to ${voice}, powered by Gemini 3.8 Advanced Neural Voice inside Sutradhar.`,
      { geminiVoice: voice, chime: false },
    )
  }

  return (
    <Dialog title="Sutradhar Top Dock & Gemini 4 Live">
      <div class="flex max-h-[76vh] w-full max-w-[640px] flex-col gap-5 overflow-y-auto px-1 pb-2 text-text-base no-scrollbar">
        {/* Live Orb Hero */}
        <div
          class="flex flex-col items-start justify-between gap-4 rounded-2xl border p-4 sm:flex-row sm:items-center"
          style={{
            background: "linear-gradient(135deg, rgba(15, 23, 42, 0.94) 0%, rgba(30, 27, 75, 0.92) 100%)",
            "border-color": "rgba(129, 140, 248, 0.35)",
            color: "#f8fafc",
          }}
        >
          <div class="flex items-center gap-3.5">
            <SiriAuroraOrb size={54} active={true} />
            <div>
              <div class="text-[15px] font-bold tracking-tight">Siri Dynamic Island Dock</div>
              <p class="mt-0.5 max-w-md text-[12px] text-slate-300">
                Always-on-top compact orb at the top of all apps with real-time Gemini 4 Live voice, live desktop vision, and automatic prompt execution.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={async () => {
              pet.updateConfig({ liveMode: true, expanded: true, anchor: "top-center" })
              if (!pet.isOpen()) await pet.openPet()
              dialog.close()
            }}
            class="island-live-btn shrink-0 !h-9 !px-4"
          >
            <span class="island-live-dot" />
            <span>Launch Live Mode</span>
          </button>
        </div>

        {/* Gemini Live Model & Voice Selection */}
        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label class="flex flex-col gap-1.5 text-[12px]">
            <span class="font-semibold text-text-strong">Gemini Live Model</span>
            <select
              class="rounded-xl border border-border-base bg-surface-base px-3 py-2 text-[12.5px] text-text-strong"
              value={pet.config().liveModel || "models/gemini-4-live"}
              onChange={(e) => pet.updateConfig({ liveModel: e.currentTarget.value })}
            >
              <For each={models()}>
                {(m) => (
                  <option value={m.id}>
                    {m.name} {m.recommended ? "(Recommended)" : ""}
                  </option>
                )}
              </For>
            </select>
          </label>

          <div class="flex flex-col gap-1.5 text-[12px]">
            <div class="flex items-center justify-between">
              <span class="font-semibold text-text-strong">Gemini 3.8 Advanced Voice</span>
              <button
                type="button"
                onClick={previewGeminiVoice}
                class="rounded-full border border-border-base px-2.5 py-0.5 text-[11px] font-semibold text-text-strong hover:bg-surface-base cursor-pointer"
              >
                {previewing() ? "Stop Preview" : "Test Voice"}
              </button>
            </div>
            <select
              class="rounded-xl border border-border-base bg-surface-base px-3 py-2 text-[12.5px] text-text-strong"
              value={pet.config().liveVoice || "Aoede"}
              onChange={(e) => pet.updateConfig({ liveVoice: e.currentTarget.value })}
            >
              <For each={GEMINI_ADVANCED_VOICES}>
                {(v) => <option value={v.id}>{v.label} — {v.vibe}</option>}
              </For>
            </select>
          </div>

          <label class="flex flex-col gap-1.5 text-[12px]">
            <span class="font-semibold text-text-strong">Dock Position</span>
            <select
              class="rounded-xl border border-border-base bg-surface-base px-3 py-2 text-[12.5px] text-text-strong"
              value={pet.config().anchor}
              onChange={(e) => pet.updateConfig({ anchor: e.currentTarget.value as PetAnchor })}
            >
              <For each={ANCHOR_OPTIONS}>{(a) => <option value={a.id}>{a.label}</option>}</For>
            </select>
          </label>

          <label class="flex flex-col gap-1.5 text-[12px]">
            <span class="font-semibold text-text-strong">Glass Appearance</span>
            <select
              class="rounded-xl border border-border-base bg-surface-base px-3 py-2 text-[12.5px] text-text-strong"
              value={pet.config().theme}
              onChange={(e) => pet.updateConfig({ theme: e.currentTarget.value as "ink" | "paper" | "auto" })}
            >
              <option value="ink">Obsidian Glass (iOS Dynamic Island)</option>
              <option value="paper">Frosted Light Glass</option>
              <option value="auto">Follow System</option>
            </select>
          </label>
        </div>

        {/* Toggle Switches */}
        <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label class="flex items-center justify-between rounded-xl border border-border-weak-base bg-surface-raised-base px-3.5 py-2.5 text-[12px] cursor-pointer">
            <span>Auto-speak latest response immediately</span>
            <input
              type="checkbox"
              checked={pet.config().voiceOutputEnabled !== false}
              onChange={(e) => pet.updateConfig({ voiceOutputEnabled: e.currentTarget.checked })}
            />
          </label>

          <label class="flex items-center justify-between rounded-xl border border-border-weak-base bg-surface-raised-base px-3.5 py-2.5 text-[12px] cursor-pointer">
            <span>Live Screen Vision (Gemini sees screen)</span>
            <input
              type="checkbox"
              checked={pet.config().liveScreenVision !== false}
              onChange={(e) => pet.updateConfig({ liveScreenVision: e.currentTarget.checked })}
            />
          </label>

          <label class="flex items-center justify-between rounded-xl border border-border-weak-base bg-surface-raised-base px-3.5 py-2.5 text-[12px] cursor-pointer">
            <span>Auto-open Dock during Computer Use</span>
            <input
              type="checkbox"
              checked={pet.config().autoOpenOnComputerUse}
              onChange={(e) => pet.updateConfig({ autoOpenOnComputerUse: e.currentTarget.checked })}
            />
          </label>

          <label class="flex items-center justify-between rounded-xl border border-border-weak-base bg-surface-raised-base px-3.5 py-2.5 text-[12px] cursor-pointer">
            <span>Always on top of all apps</span>
            <input
              type="checkbox"
              checked={pet.config().alwaysOnTop}
              onChange={(e) => pet.updateConfig({ alwaysOnTop: e.currentTarget.checked })}
            />
          </label>

          <label class="flex items-center justify-between rounded-xl border border-border-weak-base bg-surface-raised-base px-3.5 py-2.5 text-[12px] cursor-pointer">
            <span>Hide Dock from AI screenshots</span>
            <input
              type="checkbox"
              checked={pet.config().hideFromScreenshots}
              onChange={(e) => pet.updateConfig({ hideFromScreenshots: e.currentTarget.checked })}
            />
          </label>
        </div>

        <div class="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => void pet.togglePet()}
            class="rounded-xl border border-border-base px-3.5 py-1.5 text-[12px] font-semibold hover:bg-surface-base cursor-pointer"
          >
            {pet.isOpen() ? "Hide Top Dock" : "Show Top Dock"}
          </button>
          <button
            type="button"
            onClick={() => dialog.close()}
            class="rounded-xl bg-text-strong px-4 py-1.5 text-[12px] font-semibold text-background-base cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </Dialog>
  )
}
