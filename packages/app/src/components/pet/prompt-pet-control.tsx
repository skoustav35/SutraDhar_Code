import { type Component } from "solid-js"
import { TooltipV2 } from "@sutradhar/ui/v2/tooltip-v2"
import { useSutradharPet } from "@/context/pet"
import { SiriAuroraOrb } from "./pet-widget"

export const PromptPetControl: Component = () => {
  const pet = useSutradharPet()
  const isLive = () => Boolean(pet.config().liveMode)

  const launchLiveDock = async () => {
    pet.updateConfig({ liveMode: !isLive(), expanded: true, anchor: "top-center" })
    if (!pet.isOpen()) {
      await pet.openPet()
    }
  }

  return (
    <div
      class="inline-flex shrink-0 items-center rounded-full border transition-all"
      data-component="prompt-pet-control"
      style={{
        height: "28px",
        background: isLive()
          ? "linear-gradient(135deg, rgba(56, 189, 248, 0.18), rgba(129, 140, 248, 0.22))"
          : pet.isOpen()
            ? "rgba(99, 102, 241, 0.1)"
            : "var(--v2-background-bg-layer-01, rgba(248, 250, 252, 0.85))",
        "border-color": isLive()
          ? "rgba(129, 140, 248, 0.55)"
          : pet.isOpen()
            ? "rgba(99, 102, 241, 0.36)"
            : "var(--v2-border-border-base, rgba(15, 23, 42, 0.12))",
      }}
    >
      <TooltipV2
        placement="top"
        gutter={6}
        value={
          pet.isOpen()
            ? "Hide Top Siri Dock (Always-on-top over all apps)"
            : "Show Top Siri Dock — Always-on-top compact orb & Gemini 4 Live Mode"
        }
      >
        <button
          type="button"
          data-action="prompt-pet-toggle"
          onClick={() => void pet.togglePet()}
          onContextMenu={(e) => {
            e.preventDefault()
            pet.openStudio()
          }}
          class="inline-flex h-full items-center gap-1.5 pl-1.5 pr-2 text-[11.5px] font-semibold cursor-pointer"
          style={{ color: isLive() || pet.isOpen() ? "#4f46e5" : "var(--v2-text-text-base, var(--text-strong))" }}
        >
          <SiriAuroraOrb size={18} active={isLive() || pet.isOpen()} />
          <span class="prompt-pet-label whitespace-nowrap">{isLive() ? "Live" : "Dock"}</span>
        </button>
      </TooltipV2>

      <TooltipV2 placement="top" gutter={6} value={isLive() ? "Stop Gemini 4 Live Mode" : "Launch Gemini 4 Live Mode (Voice + Screen)"}>
        <button
          type="button"
          data-action="prompt-live-toggle"
          aria-label="Toggle Gemini 4 Live Mode"
          onClick={() => void launchLiveDock()}
          class="inline-flex h-full items-center justify-center border-l px-1.5 text-[10px] font-bold tracking-wide cursor-pointer transition-opacity hover:opacity-100"
          style={{
            "border-color": "var(--v2-border-border-muted, rgba(15, 23, 42, 0.1))",
            color: isLive() ? "#ef4444" : "#6366f1",
          }}
        >
          {isLive() ? "●" : "LIVE"}
        </button>
      </TooltipV2>
    </div>
  )
}
