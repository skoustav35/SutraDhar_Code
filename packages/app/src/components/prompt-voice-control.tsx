import { Show, createSignal, onCleanup, type Component } from "solid-js"
import { TooltipV2 } from "@sutradhar/ui/v2/tooltip-v2"
import { SutradharHandDrawnLogo } from "@/components/sutradhar-logo"
import { PetVoiceInputController } from "@/components/pet/pet-speech"
import { showToast } from "@/utils/toast"

export interface PromptVoiceControlProps {
  onTranscript: (text: string) => void
  onFocusRestore?: () => void
}

/**
 * One-click macOS-style live voice dictation control for the Sutradhar composer pill.
 * Uses 100% local offline Windows Speech Recognition in the desktop app (via PetVoiceInputController)
 * and falls back gracefully to browser SpeechRecognition on web, with live acoustic bars.
 */
export const PromptVoiceControl: Component<PromptVoiceControlProps> = (props) => {
  const [listening, setListening] = createSignal(false)
  const [interim, setInterim] = createSignal("")
  const [level, setLevel] = createSignal(0)
  const voice = new PetVoiceInputController()

  const stopListening = () => {
    voice.stop()
    setListening(false)
    setInterim("")
    setLevel(0)
    props.onFocusRestore?.()
  }

  const startListening = () => {
    const started = voice.start({
      onListeningChange: (active) => {
        setListening(active)
        if (!active) {
          setInterim("")
          setLevel(0)
          props.onFocusRestore?.()
        }
      },
      onInterim: (text) => {
        setInterim(text.trim())
      },
      onFinal: (text) => {
        const clean = text.trim()
        if (clean) {
          props.onTranscript(clean)
          setInterim("")
        }
      },
      onAudioLevel: (lvl) => {
        setLevel(lvl)
      },
      onError: (message) => {
        showToast({
          variant: "error",
          title: "Voice dictation stopped",
          description: message,
        })
        setListening(false)
        setInterim("")
        setLevel(0)
      },
    })

    if (!started) {
      showToast({
        title: "Voice Dictation Unavailable",
        description:
          "No local microphone speech engine is available in this runtime. On Windows you can also press Win+H.",
      })
    }
  }

  const toggle = () => {
    if (listening()) stopListening()
    else startListening()
  }

  onCleanup(() => {
    voice.stop()
  })

  const barScale = (multiplier: number) => Math.max(0.28, Math.min(1.15, 0.28 + (level() / 100) * multiplier))

  return (
    <div class="prompt-voice-wrap">
      <Show when={listening() && interim()}>
        <span class="prompt-voice-interim" title={interim()}>
          {interim()}
        </span>
      </Show>
      <TooltipV2
        placement="top"
        gutter={6}
        value={listening() ? "Stop voice dictation" : "Local voice dictation (speak to prompt)"}
      >
        <button
          type="button"
          class="prompt-voice-btn"
          data-listening={listening() ? "true" : "false"}
          aria-label={listening() ? "Stop voice dictation" : "Start voice dictation"}
          aria-pressed={listening()}
          onClick={toggle}
        >
          <Show
            when={listening()}
            fallback={
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.9"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <rect x="9" y="3" width="6" height="11" rx="3" />
                <path d="M5 11a7 7 0 0 0 14 0" />
                <line x1="12" y1="18" x2="12" y2="21" />
                <line x1="8.5" y1="21" x2="15.5" y2="21" />
              </svg>
            }
          >
            <SutradharHandDrawnLogo size={17} animated tone="cobalt" />
            <span class="prompt-voice-bars" aria-hidden="true">
              <i style={{ transform: `scaleY(${barScale(0.75)})` }} />
              <i style={{ transform: `scaleY(${barScale(1.05)})` }} />
              <i style={{ transform: `scaleY(${barScale(0.85)})` }} />
            </span>
            <span class="prompt-voice-label">Listening</span>
          </Show>
        </button>
      </TooltipV2>
    </div>
  )
}
