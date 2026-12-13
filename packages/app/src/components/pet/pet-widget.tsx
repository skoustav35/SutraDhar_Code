import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount, type Component } from "solid-js"
import {
  DEFAULT_GEMINI_LIVE_MODELS,
  GEMINI_ADVANCED_VOICES,
  type GeminiLiveModelOption,
  type PetConfig,
  type PetLiveFeed,
} from "./pet-designs"
import { DockFormattedResponse } from "./dock-markdown"
import { PetSpeechOutputController, PetVoiceInputController, stripMarkdownForSpeech } from "./pet-speech"
import {
  GeminiLiveTurnController,
  fetchGeminiLiveConfig,
  type GeminiLivePhase,
} from "./gemini-live-session"
import "./pet-widget.css"

export interface SutradharPetWidgetProps {
  config: PetConfig
  feed: PetLiveFeed
  standaloneWindow?: boolean
  enableSpeechOutput?: boolean
  onUpdateConfig: (patch: Partial<PetConfig>) => void
  onSendPrompt: (text: string, source: "text" | "voice") => void
  onStopGeneration?: () => void
  onPauseResumeComputerUse?: (paused: boolean) => void
  onFocusMainApp?: () => void
  onOpenStudio?: () => void
  onClosePet: () => void
}

export const SiriAuroraOrb: Component<{
  size?: number
  active?: boolean
  scaleBoost?: number
  title?: string
  onClick?: () => void
}> = (props) => {
  const px = () => props.size ?? 34
  const scale = () => 1 + Math.min(0.14, Math.max(0, props.scaleBoost ?? 0))
  return (
    <button
      type="button"
      class="siri-orb-wrap sutradhar-pet-no-drag"
      data-active={props.active ? "true" : undefined}
      title={props.title}
      onClick={() => props.onClick?.()}
      style={{
        width: `${px()}px`,
        height: `${px()}px`,
        transform: `scale(${scale()})`,
      }}
    >
      <span class="siri-orb-halo" />
      <span class="siri-orb-sphere">
        <span class="siri-orb-plasma-a" />
        <span class="siri-orb-plasma-b" />
        <span class="siri-orb-gloss" />
      </span>
    </button>
  )
}

function makeMicroStreamSnippet(raw?: string): string {
  if (!raw) return ""
  const clean = raw
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/[`*_#>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (clean.length <= 92) return clean
  return `…${clean.slice(-90).trim()}`
}

/**
 * Extracts the next complete sentence boundary from streaming cleaned speech text
 * so Gemini 3.8 Advanced Voice begins speaking as soon as the first sentence appears in the app!
 */
function findSpeakableSentenceEnd(unspoken: string, minChars = 24): number {
  if (unspoken.length < minChars) return -1
  // Look for natural sentence termination followed by whitespace
  const re = /[.!?](?:\s+|$)/g
  let lastGood = -1
  let m: RegExpExecArray | null
  while ((m = re.exec(unspoken)) !== null) {
    const endIdx = m.index + m[0].length
    if (endIdx >= minChars) {
      lastGood = endIdx
      if (endIdx <= 210) break // Speak the first 1-2 sentences IMMEDIATELY for lowest latency!
    }
  }
  if (lastGood > 0) return lastGood
  // If a long clause has reached 180+ chars without a period, break cleanly at a comma/semicolon/space
  if (unspoken.length >= 180) {
    const soft = Math.max(unspoken.lastIndexOf(", ", 200), unspoken.lastIndexOf("; ", 200), unspoken.lastIndexOf(" ", 200))
    if (soft >= 60) return soft + 1
  }
  return -1
}

export const SutradharPetWidget: Component<SutradharPetWidgetProps> = (props) => {
  const [draft, setDraft] = createSignal("")
  const [speaking, setSpeaking] = createSignal(false)
  const [listening, setListening] = createSignal(false)
  const [audioLevel, setAudioLevel] = createSignal(0)
  const [interimVoice, setInterimVoice] = createSignal("")
  const [voiceError, setVoiceError] = createSignal("")
  const [copied, setCopied] = createSignal(false)
  const [tallReader, setTallReader] = createSignal(false)

  // Turn-based Hands-Free Gemini Live Mode state
  const [livePhase, setLivePhase] = createSignal<GeminiLivePhase>("idle")
  const [liveModels, setLiveModels] = createSignal<GeminiLiveModelOption[]>([...DEFAULT_GEMINI_LIVE_MODELS])
  const [spectrum, setSpectrum] = createSignal<number[]>(new Array(18).fill(0.1))
  const [liveUserPrompt, setLiveUserPrompt] = createSignal("")
  const [liveAiSpoken, setLiveAiSpoken] = createSignal("")
  const [liveStatusDetail, setLiveStatusDetail] = createSignal("")
  const [liveMuted, setLiveMuted] = createSignal(false)

  // Progressive Instant-Speech tracking (speaks latest output AS SOON AS it appears in the app!)
  let activeSpokenMsgKey = ""
  let spokenCleanOffset = 0
  let completedSpokenMsgKey = ""
  let initialSnapshotMsgKey = ""
  let hasInitializedSnapshot = false
  let streamFlushTimer: number | undefined

  let lastHandledLiveCompletionSig = ""
  let liveDispatchedAt = 0
  let liveDispatchedPrevMsgId = ""
  let liveSawBusyAfterDispatch = false
  let pendingFallbackDone: (() => void) | undefined
  let inputRef: HTMLInputElement | undefined
  let feedBoxRef: HTMLDivElement | undefined

  const tts = new PetSpeechOutputController(
    (isSpeakingNow) => {
      setSpeaking(isSpeakingNow)
      if (!isSpeakingNow && pendingFallbackDone) {
        const done = pendingFallbackDone
        pendingFallbackDone = undefined
        done()
      }
    },
    (bars) => {
      if (!liveActive()) setSpectrum(bars)
    },
  )
  const stt = new PetVoiceInputController()

  const selectedVoice = createMemo(() => props.config.liveVoice || "Aoede")
  const liveActive = createMemo(() => Boolean(props.config.liveMode))
  const selectedLiveModel = createMemo(() => props.config.liveModel || "models/gemini-4-live")

  const liveController = new GeminiLiveTurnController({
    onPhaseChange: (phase) => setLivePhase(phase),
    onSpectrum: (bars) => setSpectrum(bars),
    onUserTranscript: (text) => setLiveUserPrompt(text),
    onAiTranscript: (text) => setLiveAiSpoken(text),
    onStatusDetail: (detail) => setLiveStatusDetail(detail),
    onDispatchPrompt: (prompt) => {
      liveDispatchedAt = Date.now()
      liveDispatchedPrevMsgId = props.feed.messageID || ""
      liveSawBusyAfterDispatch = false
      props.onSendPrompt(prompt, "voice")
    },
    onFallbackSpeak: (text, onDone) => {
      pendingFallbackDone = onDone
      tts.speak(text, {
        designId: props.config.designId,
        geminiVoice: selectedVoice(),
        pitch: 1.0,
        rate: props.config.voiceRate || 1.04,
        voiceURI: props.config.voiceURI || undefined,
        forceOfflineFallback: true,
      })
    },
    onStopFallbackSpeak: () => {
      pendingFallbackDone = undefined
      tts.stop()
    },
    onError: (msg) => {
      setVoiceError(msg)
      props.onUpdateConfig({ liveMode: false })
    },
  })

  onMount(() => {
    void fetchGeminiLiveConfig()
      .then((cfg) => {
        if (cfg.ok && Array.isArray(cfg.models) && cfg.models.length > 0) {
          setLiveModels(cfg.models)
        }
      })
      .catch(() => undefined)
  })

  onCleanup(() => {
    if (streamFlushTimer !== undefined) window.clearTimeout(streamFlushTimer)
    liveController.stop()
    tts.stop()
    stt.abort()
  })

  // Start/stop Live Mode strictly when liveMode boolean flips (never tear down on minor config sync!)
  createEffect(
    on(
      () => Boolean(props.config.liveMode),
      (isLive) => {
        if (isLive) {
          tts.stop()
          stt.abort()
          setListening(false)
          setVoiceError("")
          setLiveMuted(false)
          setLiveUserPrompt("")
          setLiveAiSpoken("")
          void liveController.start({
            model: props.config.liveModel || "models/gemini-4-live",
            voiceName: props.config.liveVoice || "Aoede",
          })
        } else if (liveController.active) {
          liveController.stop()
          setLiveStatusDetail("")
        }
      },
    ),
  )

  // Update model/voice option smoothly without restarting mic mid-sentence
  createEffect(
    on(
      () => [props.config.liveModel, props.config.liveVoice] as const,
      ([model, voice]) => {
        liveController.setOptions({ model, voiceName: voice })
      },
    ),
  )

  // Live Mode Completion Hook:
  // Track when Code chat runs the dispatched prompt; as soon as a new message completes (or errors),
  // speak the final response immediately via Gemini 3.8 Advanced Voice & auto-loop back to listening!
  createEffect(
    on(
      () => [props.feed.status, props.feed.messageID, props.feed.responseText, props.feed.errorText, props.feed.updatedAt] as const,
      ([status, messageID, responseText, errorText, updatedAt]) => {
        if (!liveActive() || !liveController.active) return
        if (liveController.phase !== "executing") return

        if (["thinking", "streaming", "tool", "computer_use"].includes(status)) {
          liveSawBusyAfterDispatch = true
          return
        }

        if (status !== "completed" && status !== "error") return
        const isBrandNewMessage = Boolean(messageID && messageID !== liveDispatchedPrevMsgId)
        if (!liveSawBusyAfterDispatch && !isBrandNewMessage && updatedAt < liveDispatchedAt + 200) return

        const text = status === "error" ? errorText || responseText || "Task encountered an error." : responseText || ""
        const sig = `${status}:${messageID || updatedAt}:${text.slice(0, 80)}`
        if (sig === lastHandledLiveCompletionSig) return
        lastHandledLiveCompletionSig = sig

        void liveController.handleAgentFinished(text, status === "error")
      },
    ),
  )

  // INSTANT PROGRESSIVE GEMINI 3.8 SPEECH PIPELINE (Non-Live Dock Mode):
  // Speaks the latest output AS SOON AS it appears in the app — sentence-by-sentence while streaming,
  // and immediately flushes the remainder on completion so zero output is ever missed or delayed!
  createEffect(
    on(
      () => [props.feed.status, props.feed.messageID, props.feed.responseText, props.feed.updatedAt] as const,
      ([status, messageID, rawText, updatedAt]) => {
        if (liveActive()) return
        if (props.enableSpeechOutput === false) return
        if (!props.config.voiceOutputEnabled) return

        const text = (rawText || "").trim()
        const msgKey = messageID || (text ? `anon:${text.slice(0, 64)}` : "")

        // On first mount, remember any pre-existing old completed snapshot so opening the dock
        // doesn't blurt out an old message from earlier; every new output after that speaks instantly!
        if (!hasInitializedSnapshot) {
          hasInitializedSnapshot = true
          if (status === "completed" || status === "idle") {
            initialSnapshotMsgKey = msgKey
            completedSpokenMsgKey = msgKey
            return
          }
        }

        if (!text || (status !== "streaming" && status !== "completed")) return
        if (msgKey && msgKey === initialSnapshotMsgKey && status === "completed") return

        // Brand-new assistant output appeared! Interrupt any older message and start speaking fresh!
        if (msgKey && msgKey !== activeSpokenMsgKey) {
          if (streamFlushTimer !== undefined) {
            window.clearTimeout(streamFlushTimer)
            streamFlushTimer = undefined
          }
          tts.stop()
          activeSpokenMsgKey = msgKey
          spokenCleanOffset = 0
          completedSpokenMsgKey = ""
        }

        if (status === "completed" && completedSpokenMsgKey === activeSpokenMsgKey) return

        const cleanFull = stripMarkdownForSpeech(text, 920)
        if (!cleanFull) return

        // Cap spoken narration at 920 cleaned chars so huge code dumps stay crisp & pleasant
        const remaining = cleanFull.slice(spokenCleanOffset).trimStart()
        if (!remaining) {
          if (status === "completed") completedSpokenMsgKey = activeSpokenMsgKey
          return
        }

        const voiceOpts = {
          designId: props.config.designId,
          geminiVoice: selectedVoice(),
          rate: props.config.voiceRate || 1.04,
          voiceURI: props.config.voiceURI || undefined,
        }

        if (status === "streaming") {
          const cutIdx = findSpeakableSentenceEnd(remaining, 22)
          if (cutIdx > 0) {
            if (streamFlushTimer !== undefined) {
              window.clearTimeout(streamFlushTimer)
              streamFlushTimer = undefined
            }
            const chunk = remaining.slice(0, cutIdx).trim()
            const leadingSpaces = cleanFull.slice(spokenCleanOffset).length - remaining.length
            spokenCleanOffset += leadingSpaces + cutIdx
            if (chunk) {
              tts.enqueueStreamingChunk(chunk, voiceOpts)
            }
          } else if (spokenCleanOffset === 0 && remaining.length >= 34 && streamFlushTimer === undefined) {
            // If the first line doesn't have a period yet (e.g. a heading or short intro),
            // speak it after a tiny 450ms pause so voice feels instantaneous!
            const capturedKey = activeSpokenMsgKey
            streamFlushTimer = window.setTimeout(() => {
              streamFlushTimer = undefined
              if (capturedKey !== activeSpokenMsgKey || liveActive() || !props.config.voiceOutputEnabled) return
              const latestClean = stripMarkdownForSpeech(props.feed.responseText || "", 920)
              const rem = latestClean.slice(spokenCleanOffset).trimStart()
              if (rem.length >= 24) {
                const spaceBreak = rem.lastIndexOf(" ", 160)
                const endPos = spaceBreak > 24 ? spaceBreak : Math.min(rem.length, 160)
                const lead = latestClean.slice(spokenCleanOffset).length - rem.length
                spokenCleanOffset += lead + endPos
                tts.enqueueStreamingChunk(rem.slice(0, endPos).trim(), voiceOpts)
              }
            }, 450)
          }
          return
        }

        // status === "completed": immediately flush any unspoken remainder!
        if (streamFlushTimer !== undefined) {
          window.clearTimeout(streamFlushTimer)
          streamFlushTimer = undefined
        }
        completedSpokenMsgKey = activeSpokenMsgKey
        const tail = cleanFull.slice(spokenCleanOffset).trim()
        spokenCleanOffset = cleanFull.length
        if (tail) {
          // If nothing was queued yet for this message, use speak() (which also plays a subtle chime & splits chunks);
          // otherwise append tail seamlessly to the already-playing Gemini 3.8 queue!
          if (!speaking()) {
            tts.speak(tail, { ...voiceOpts, chime: false })
          } else {
            tts.enqueueStreamingChunk(tail, voiceOpts)
          }
        }
        void updatedAt
      },
    ),
  )

  const resolvedTheme = createMemo(() => {
    if (props.config.theme === "paper") return "paper"
    if (props.config.theme === "ink") return "ink"
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches) return "paper"
    return "ink"
  })

  // Auto-scroll formatted response box as new tokens arrive
  createEffect(
    on(
      () => [props.feed.responseText, liveAiSpoken()] as const,
      () => {
        if (feedBoxRef) feedBoxRef.scrollTop = feedBoxRef.scrollHeight
      },
    ),
  )

  const isBusy = createMemo(() =>
    ["thinking", "streaming", "tool", "computer_use"].includes(props.feed.status),
  )

  const pipelineStage = createMemo<"idle" | "thinking" | "tools" | "streaming" | "speaking">(() => {
    if (liveActive()) {
      if (livePhase() === "speaking") return "speaking"
      if (livePhase() === "transcribing") return "thinking"
      if (livePhase() === "executing") {
        if (props.feed.status === "computer_use" || props.feed.status === "tool") return "tools"
        if (props.feed.status === "streaming") return "streaming"
        return "thinking"
      }
      return "idle"
    }
    if (speaking()) return "speaking"
    if (props.feed.status === "computer_use" || props.feed.status === "tool") return "tools"
    if (props.feed.status === "streaming") return "streaming"
    if (props.feed.status === "thinking") return "thinking"
    return "idle"
  })

  const liveMicroStreamLine = createMemo(() => {
    const f = props.feed
    if (f.computerUse?.active && f.computerUse?.latestSummary) {
      const plan = f.computerUse.plan
      if (plan && plan.totalSteps > 0) {
        return `Step ${Math.min(plan.currentStepIndex + 1, plan.totalSteps)}/${plan.totalSteps} · ${f.computerUse.latestSummary}`
      }
      return f.computerUse.latestSummary
    }
    if (f.status === "tool" && (f.activeToolTitle || f.activeTool)) {
      return f.activeToolTitle || `Running ${f.activeTool}…`
    }
    if (f.status === "streaming" && f.responseText) {
      return makeMicroStreamSnippet(f.responseText)
    }
    if (f.status === "thinking") {
      return f.thinkingText || "Reasoning in Code chat…"
    }
    return ""
  })

  const orbActive = createMemo(() => {
    if (liveActive()) return livePhase() !== "idle" && livePhase() !== "error"
    return listening() || speaking() || isBusy()
  })

  const orbAmplitude = createMemo(() => {
    if ((liveActive() && (livePhase() === "listening" || livePhase() === "speaking")) || speaking()) {
      const bars = spectrum()
      const avg = bars.reduce((a, b) => a + b, 0) / Math.max(1, bars.length)
      return avg * 0.14
    }
    return audioLevel() * 0.12
  })

  const compactStatusLabel = createMemo(() => {
    if (liveActive()) {
      const ph = livePhase()
      if (ph === "executing") return liveMicroStreamLine() || "Executing in Code chat…"
      if (ph === "transcribing") return "Understanding your prompt…"
      if (ph === "speaking") return liveAiSpoken() || `Gemini 3.8 (${selectedVoice()})…`
      if (ph === "listening") return liveMuted() ? "Live Muted" : liveStatusDetail() || "Listening… speak prompt"
      return liveStatusDetail() || "Sutradhar Live"
    }
    if (listening()) return interimVoice() ? `"${interimVoice()}"` : "Listening…"
    if (speaking()) return `Gemini 3.8 · ${selectedVoice()}`
    const micro = liveMicroStreamLine()
    if (micro) return micro
    if (props.feed.computerUse?.paused || props.feed.status === "paused") return "Computer Use Paused"
    if (props.feed.status === "error") return "Check message"
    return "Sutradhar Dock"
  })

  const displayBody = createMemo(() => {
    if (voiceError()) return voiceError()
    if (liveActive()) {
      const ph = livePhase()
      if (ph === "executing") {
        if (props.feed.responseText?.trim()) return props.feed.responseText.trim()
        const parts: string[] = []
        if (liveUserPrompt()) parts.push(`> **You:** ${liveUserPrompt()}`)
        if (liveMicroStreamLine()) parts.push(liveMicroStreamLine())
        return parts.join("\n\n") || "Executing your spoken prompt in Code chat…"
      }
      if (ph === "speaking") {
        if (props.feed.responseText?.trim()) return props.feed.responseText.trim()
        if (liveAiSpoken()) return liveAiSpoken()
      }
      if (ph === "transcribing") return "Transcribing your voice with **Gemini 3.8**…"
      if (props.feed.responseText?.trim() && liveUserPrompt()) {
        return props.feed.responseText.trim()
      }
      if (liveUserPrompt()) {
        return `**Last prompt:** "${liveUserPrompt()}"\n\nReady — speak your next prompt anytime.`
      }
      return "Speak naturally. I'll stop listening when you finish, run your prompt in Code chat with live micro-updates, speak the answer in **Gemini 3.8 Advanced Voice**, and get ready for the next one."
    }
    const f = props.feed
    if (f.errorText) return f.errorText
    if (f.responseText?.trim()) return f.responseText.trim()
    if (f.thinkingText?.trim()) return f.thinkingText.trim()
    if (f.activeToolTitle) return f.activeToolTitle
    return "Floating at the top of all apps. Tap **Live** to speak hands-free with **Gemini 3.8 Voice**, or type any prompt below."
  })

  const toggleLiveMode = () => {
    setVoiceError("")
    const nextLive = !liveActive()
    props.onUpdateConfig({
      liveMode: nextLive,
    })
  }

  const toggleLiveMute = () => {
    const next = !liveMuted()
    setLiveMuted(next)
    liveController.setMuted(next)
  }

  const toggleAutoVoice = () => {
    const next = !props.config.voiceOutputEnabled
    if (!next) tts.stop()
    props.onUpdateConfig({ voiceOutputEnabled: next })
  }

  const handleOrbClick = () => {
    if (liveActive()) {
      if (livePhase() === "speaking") {
        liveController.bargeInToListen()
        return
      }
      if (livePhase() === "listening") {
        liveController.finishListeningNow()
        return
      }
    } else if (speaking()) {
      tts.stop()
      return
    }
    props.onUpdateConfig({ expanded: !props.config.expanded })
  }

  const submitDraft = (source: "text" | "voice" = "text") => {
    const clean = draft().trim()
    if (!clean) return
    setVoiceError("")
    if (liveActive() && liveController.active) {
      liveController.submitTypedPromptInLiveMode(clean)
      setDraft("")
      return
    }
    tts.stop()
    props.onSendPrompt(clean, source)
    setDraft("")
  }

  const toggleVoiceInput = () => {
    setVoiceError("")
    if (liveActive()) {
      toggleLiveMute()
      return
    }
    if (listening()) {
      stt.stop()
      setListening(false)
      setAudioLevel(0)
      return
    }
    tts.stop()
    stt.start({
      designId: props.config.designId,
      onListeningChange: setListening,
      onAudioLevel: setAudioLevel,
      onInterim: setInterimVoice,
      onFinal: (spoken) => {
        if (props.config.voiceAutoSend) {
          stt.stop()
          setListening(false)
          setAudioLevel(0)
          props.onSendPrompt(spoken, "voice")
          setDraft("")
        } else {
          setDraft((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken))
          inputRef?.focus()
        }
      },
      onError: (msg) => setVoiceError(msg),
    })
  }

  const toggleSpeakCurrent = () => {
    if (speaking()) {
      tts.stop()
      return
    }
    const text = displayBody()
    if (!text) return
    tts.speak(text, {
      designId: props.config.designId,
      geminiVoice: selectedVoice(),
      pitch: 1.0,
      rate: props.config.voiceRate || 1.04,
      voiceURI: props.config.voiceURI || undefined,
    })
  }

  const copyReply = async () => {
    const text = liveActive()
      ? props.feed.responseText?.trim() || liveAiSpoken() || displayBody()
      : props.feed.responseText?.trim() || displayBody()
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch {}
  }

  const surfaceMode = createMemo(() => {
    if (props.config.expanded) return "dock"
    return liveActive() ? "live-pill" : "pill"
  })

  const showWaveformInPill = createMemo(
    () => (liveActive() && (livePhase() === "listening" || livePhase() === "speaking")) || speaking(),
  )

  return (
    <div
      class="sutradhar-island-shell"
      data-pet-theme={resolvedTheme()}
      style={{
        opacity: Math.max(0.75, Math.min(1, props.config.opacity ?? 0.98)),
      }}
    >
      <div
        class="sutradhar-island-surface sutradhar-pet-drag"
        data-mode={surfaceMode()}
        data-live={liveActive() ? "true" : undefined}
        data-busy={isBusy() || speaking() ? "true" : undefined}
      >
        <Show
          when={props.config.expanded}
          fallback={
            /* ULTRA-COMPACT TOP-CENTER SIRI DYNAMIC ISLAND PILL */
            <div class="flex flex-col">
              <div class="flex items-center justify-between gap-2">
                <div class="flex min-w-0 flex-1 items-center gap-2.5">
                  <SiriAuroraOrb
                    size={liveActive() ? 36 : 32}
                    active={orbActive()}
                    scaleBoost={orbAmplitude()}
                    title={
                      liveActive() && livePhase() === "speaking"
                        ? "Tap to interrupt and speak next prompt"
                        : liveActive() && livePhase() === "listening"
                          ? "Tap to send spoken prompt now"
                          : speaking()
                            ? "Tap to stop Gemini 3.8 Voice"
                            : "Expand Sutradhar Dock"
                    }
                    onClick={handleOrbClick}
                  />

                  <Show
                    when={showWaveformInPill()}
                    fallback={
                      <button
                        type="button"
                        class="sutradhar-pet-no-drag flex min-w-0 flex-1 flex-col text-left cursor-pointer"
                        onClick={() => props.onUpdateConfig({ expanded: true })}
                      >
                        <span class="truncate text-[11.5px] font-semibold leading-tight">
                          {compactStatusLabel()}
                        </span>
                        <span class="truncate text-[10px] opacity-60 leading-tight">
                          {liveActive()
                            ? liveUserPrompt()
                              ? `“${liveUserPrompt()}”`
                              : "Gemini 3.8 Live loop active"
                            : props.feed.responseText?.trim()
                              ? makeMicroStreamSnippet(props.feed.responseText)
                              : "Tap to expand · Gemini 3.8 Voice ready"}
                        </span>
                      </button>
                    }
                  >
                    <button
                      type="button"
                      class="sutradhar-pet-no-drag flex min-w-0 flex-1 flex-col gap-0.5 text-left cursor-pointer"
                      onClick={() => props.onUpdateConfig({ expanded: true })}
                    >
                      <div class="flex items-center gap-2">
                        <div class="siri-waveform !h-4" aria-hidden="true">
                          <For each={spectrum().slice(0, 12)}>
                            {(val) => (
                              <span
                                class="siri-waveform-bar"
                                style={{ height: `${Math.max(3, Math.round(val * 16))}px` }}
                              />
                            )}
                          </For>
                        </div>
                        <span class="truncate text-[11px] font-semibold text-sky-200">
                          {speaking() || livePhase() === "speaking"
                            ? `Gemini 3.8 · ${selectedVoice()}`
                            : liveMuted()
                              ? "Muted"
                              : "Listening…"}
                        </span>
                      </div>
                      <span class="truncate text-[10px] opacity-70">{compactStatusLabel()}</span>
                    </button>
                  </Show>
                </div>

                <div class="flex shrink-0 items-center gap-1 sutradhar-pet-no-drag">
                  <button
                    type="button"
                    class="island-live-btn"
                    data-active={liveActive() ? "true" : undefined}
                    title={liveActive() ? "End Live Mode" : "Start Hands-Free Live Mode"}
                    onClick={toggleLiveMode}
                  >
                    <span class="island-live-dot" />
                    <span>{liveActive() ? "End" : "Live"}</span>
                  </button>

                  <Show when={liveActive() && livePhase() === "listening"}>
                    <button
                      type="button"
                      class="island-icon-btn"
                      data-danger={liveMuted() ? "true" : undefined}
                      title={liveMuted() ? "Unmute mic" : "Mute mic"}
                      onClick={toggleLiveMute}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                        <rect x="9" y="3" width="6" height="11" rx="3" />
                        <path d="M5 11a7 7 0 0 0 14 0" />
                        <Show when={liveMuted()}>
                          <line x1="3" y1="3" x2="21" y2="21" />
                        </Show>
                      </svg>
                    </button>
                  </Show>

                  <Show when={!liveActive()}>
                    <button
                      type="button"
                      class="island-icon-btn"
                      data-active={listening() ? "true" : undefined}
                      title="Quick voice prompt"
                      onClick={toggleVoiceInput}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                        <rect x="9" y="3" width="6" height="11" rx="3" />
                        <path d="M5 11a7 7 0 0 0 14 0" />
                      </svg>
                    </button>
                  </Show>

                  <button
                    type="button"
                    class="island-icon-btn"
                    title="Expand Dock"
                    onClick={() => props.onUpdateConfig({ expanded: true })}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Compact Micro-Stream Ticker when executing */}
              <Show when={(liveActive() && livePhase() === "executing" && liveMicroStreamLine()) || (!liveActive() && isBusy() && liveMicroStreamLine())}>
                <div class="island-microstream sutradhar-pet-no-drag">
                  <span class="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400 animate-pulse" />
                  <span class="min-w-0 flex-1 truncate">{liveMicroStreamLine()}</span>
                  <Show when={props.onStopGeneration && isBusy()}>
                    <button
                      type="button"
                      class="rounded-full bg-rose-500/30 px-2 py-0.5 text-[9.5px] font-bold text-rose-200 hover:bg-rose-500/45 cursor-pointer"
                      onClick={() => props.onStopGeneration?.()}
                    >
                      Stop
                    </button>
                  </Show>
                </div>
              </Show>
            </div>
          }
        >
          {/* EXPANDED COMPACT DYNAMIC ISLAND DOCK */}
          <div class="flex flex-col">
            {/* Top Header Row */}
            <div class="flex items-center justify-between gap-2">
              <div class="flex min-w-0 items-center gap-2.5">
                <SiriAuroraOrb
                  size={36}
                  active={orbActive()}
                  scaleBoost={orbAmplitude()}
                  title="Tap orb to interrupt / send / collapse"
                  onClick={handleOrbClick}
                />
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5">
                    <span class="truncate text-[12.5px] font-semibold tracking-tight">
                      {liveActive() ? "Sutradhar Live" : "Sutradhar Dock"}
                    </span>
                    <span class="dock-voice-pill">
                      {liveActive() ? livePhase() : `Gemini 3.8 · ${selectedVoice()}`}
                    </span>
                  </div>
                  <div class="truncate text-[10.5px] opacity-70">{compactStatusLabel()}</div>
                </div>
              </div>

              <div class="flex shrink-0 items-center gap-1 sutradhar-pet-no-drag">
                <button
                  type="button"
                  class="island-live-btn"
                  data-active={liveActive() ? "true" : undefined}
                  title={liveActive() ? "End Live Mode" : "Start Hands-Free Live Mode"}
                  onClick={toggleLiveMode}
                >
                  <span class="island-live-dot" />
                  <span>{liveActive() ? "End Live" : "Live"}</span>
                </button>

                <Show when={!liveActive()}>
                  <button
                    type="button"
                    class="island-icon-btn"
                    data-active={props.config.voiceOutputEnabled ? "true" : undefined}
                    title={props.config.voiceOutputEnabled ? "Auto-speak ON (Gemini 3.8 Voice)" : "Auto-speak OFF"}
                    onClick={toggleAutoVoice}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                      <Show
                        when={props.config.voiceOutputEnabled}
                        fallback={
                          <>
                            <line x1="22" y1="9" x2="16" y2="15" />
                            <line x1="16" y1="9" x2="22" y2="15" />
                          </>
                        }
                      >
                        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                        <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                      </Show>
                    </svg>
                  </button>
                </Show>

                <Show when={props.onFocusMainApp}>
                  <button
                    type="button"
                    class="island-icon-btn"
                    title="Focus Sutradhar IDE"
                    onClick={() => props.onFocusMainApp?.()}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <rect x="3" y="4" width="18" height="16" rx="3" />
                      <line x1="3" y1="9" x2="21" y2="9" />
                    </svg>
                  </button>
                </Show>

                <button
                  type="button"
                  class="island-icon-btn"
                  title="Collapse to Top Pill"
                  onClick={() => props.onUpdateConfig({ expanded: false })}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                    <polyline points="18 15 12 9 6 15" />
                  </svg>
                </button>

                <button
                  type="button"
                  class="island-icon-btn"
                  title="Hide Dock"
                  onClick={() => {
                    liveController.stop()
                    tts.stop()
                    props.onClosePet()
                  }}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>
            </div>

            {/* Live Pipeline Stepper + Recent Tool Chips */}
            <Show when={pipelineStage() !== "idle" || (props.feed.recentTools && props.feed.recentTools.length > 0)}>
              <div class="dock-pipeline-bar sutradhar-pet-no-drag">
                <div class="dock-pipeline-steps">
                  <span class="dock-pipe-step" data-active={pipelineStage() === "thinking" ? "true" : undefined}>
                    Think
                  </span>
                  <span class="dock-pipe-sep">›</span>
                  <span class="dock-pipe-step" data-active={pipelineStage() === "tools" ? "true" : undefined}>
                    Tools
                  </span>
                  <span class="dock-pipe-sep">›</span>
                  <span class="dock-pipe-step" data-active={pipelineStage() === "streaming" ? "true" : undefined}>
                    Stream
                  </span>
                  <span class="dock-pipe-sep">›</span>
                  <span class="dock-pipe-step" data-active={pipelineStage() === "speaking" ? "true" : undefined}>
                    Voice
                  </span>
                </div>
                <Show when={props.feed.recentTools && props.feed.recentTools.length > 0}>
                  <div class="dock-tool-chips">
                    <For each={(props.feed.recentTools ?? []).slice(-2)}>
                      {(tool) => <span class="dock-tool-chip" title={tool}>{tool}</span>}
                    </For>
                  </div>
                </Show>
              </div>
            </Show>

            {/* Interactive Gemini 3.8 Voice & Live Mode Strip */}
            <Show when={liveActive() || speaking()}>
              <div class="mt-2 flex items-center justify-between gap-2 rounded-2xl border border-indigo-400/25 bg-indigo-500/10 px-3 py-2 sutradhar-pet-no-drag">
                <div class="siri-waveform" aria-label="Gemini 3.8 voice waveform">
                  <For each={spectrum()}>
                    {(val) => (
                      <span
                        class="siri-waveform-bar"
                        style={{ height: `${Math.max(4, Math.round(val * 24))}px` }}
                      />
                    )}
                  </For>
                </div>

                <div class="flex items-center gap-1.5">
                  <Show when={liveActive()}>
                    <select
                      class="island-model-select"
                      aria-label="Gemini Live model"
                      value={selectedLiveModel()}
                      onChange={(e) => props.onUpdateConfig({ liveModel: e.currentTarget.value })}
                    >
                      <For each={liveModels()}>
                        {(m) => <option value={m.id}>{m.name}</option>}
                      </For>
                    </select>
                  </Show>

                  <select
                    class="island-model-select !max-w-[92px]"
                    aria-label="Gemini 3.8 Voice"
                    value={selectedVoice()}
                    onChange={(e) => props.onUpdateConfig({ liveVoice: e.currentTarget.value })}
                  >
                    <For each={GEMINI_ADVANCED_VOICES}>
                      {(v) => <option value={v.id}>{v.label}</option>}
                    </For>
                  </select>

                  <Show when={liveActive() && livePhase() === "listening"}>
                    <button
                      type="button"
                      class="rounded-full bg-sky-500/25 px-2 py-0.5 text-[10px] font-bold text-sky-200 hover:bg-sky-500/40 cursor-pointer"
                      title="Finish speaking and run now"
                      onClick={() => liveController.finishListeningNow()}
                    >
                      Send
                    </button>
                  </Show>

                  <Show when={liveActive() && livePhase() === "speaking"}>
                    <button
                      type="button"
                      class="rounded-full bg-indigo-500/30 px-2 py-0.5 text-[10px] font-bold text-indigo-100 hover:bg-indigo-500/45 cursor-pointer"
                      title="Stop speaking and listen for next prompt"
                      onClick={() => liveController.bargeInToListen()}
                    >
                      Next
                    </button>
                  </Show>

                  <Show when={!liveActive() && speaking()}>
                    <button
                      type="button"
                      class="rounded-full bg-rose-500/25 px-2 py-0.5 text-[10px] font-bold text-rose-200 hover:bg-rose-500/40 cursor-pointer"
                      title="Stop Gemini 3.8 Voice"
                      onClick={() => tts.stop()}
                    >
                      Stop
                    </button>
                  </Show>

                  <Show when={liveActive()}>
                    <button
                      type="button"
                      class="island-icon-btn !size-6"
                      data-danger={liveMuted() ? "true" : undefined}
                      title={liveMuted() ? "Unmute mic" : "Mute mic"}
                      onClick={toggleLiveMute}
                    >
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <rect x="9" y="3" width="6" height="11" rx="3" />
                        <path d="M5 11a7 7 0 0 0 14 0" />
                        <Show when={liveMuted()}>
                          <line x1="3" y1="3" x2="21" y2="21" />
                        </Show>
                      </svg>
                    </button>
                  </Show>
                </div>
              </div>
            </Show>

            {/* Computer Use / Execution Micro-Stream Strip */}
            <Show when={props.feed.computerUse?.active || props.feed.computerUse?.paused || (isBusy() && liveMicroStreamLine())}>
              <div class="island-cu-strip sutradhar-pet-no-drag">
                <span class="truncate font-medium">
                  {props.feed.computerUse?.paused
                    ? "Computer Use Paused"
                    : liveMicroStreamLine() || "Executing in Code chat…"}
                </span>
                <div class="flex shrink-0 items-center gap-1">
                  <Show when={props.onPauseResumeComputerUse && (props.feed.computerUse?.active || props.feed.computerUse?.paused)}>
                    <button
                      type="button"
                      class="rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-semibold hover:bg-white/25 cursor-pointer"
                      onClick={() => props.onPauseResumeComputerUse?.(!props.feed.computerUse?.paused)}
                    >
                      {props.feed.computerUse?.paused ? "Resume" : "Pause"}
                    </button>
                  </Show>
                  <Show when={props.onStopGeneration && isBusy()}>
                    <button
                      type="button"
                      class="rounded-full bg-rose-500/30 px-2.5 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/45 cursor-pointer"
                      onClick={() => props.onStopGeneration?.()}
                    >
                      Stop
                    </button>
                  </Show>
                </div>
              </div>
            </Show>

            {/* Formatted Markdown Response / Live Transcript Viewport */}
            <div
              ref={feedBoxRef}
              class="island-feed-box sutradhar-pet-no-drag"
              data-tall={tallReader() ? "true" : undefined}
            >
              <DockFormattedResponse text={displayBody()} streaming={isBusy()} />
              <div class="mt-2 flex items-center justify-between gap-2 border-t border-white/10 pt-1.5 opacity-85">
                <div class="flex items-center gap-1.5">
                  <Show when={!liveActive() && !speaking()}>
                    <select
                      class="island-model-select !h-5 !px-1.5 !text-[9.5px]"
                      aria-label="Gemini 3.8 Voice"
                      value={selectedVoice()}
                      onChange={(e) => props.onUpdateConfig({ liveVoice: e.currentTarget.value })}
                    >
                      <For each={GEMINI_ADVANCED_VOICES}>
                        {(v) => <option value={v.id}>{v.label} · 3.8</option>}
                      </For>
                    </select>
                  </Show>
                  <Show when={props.feed.modelName}>
                    <span class="truncate max-w-[110px] text-[9.5px] opacity-60">{props.feed.modelName}</span>
                  </Show>
                </div>
                <div class="flex items-center gap-1">
                  <Show when={!liveActive()}>
                    <button
                      type="button"
                      class="rounded-full px-2 py-0.5 text-[10px] font-medium hover:bg-white/10 cursor-pointer"
                      onClick={toggleSpeakCurrent}
                    >
                      {speaking() ? "Stop Voice" : "Speak"}
                    </button>
                  </Show>
                  <button
                    type="button"
                    class="rounded-full px-2 py-0.5 text-[10px] font-medium hover:bg-white/10 cursor-pointer"
                    onClick={() => setTallReader((v) => !v)}
                  >
                    {tallReader() ? "Compact" : "Expand"}
                  </button>
                  <button
                    type="button"
                    class="rounded-full px-2 py-0.5 text-[10px] font-medium hover:bg-white/10 cursor-pointer"
                    onClick={() => void copyReply()}
                  >
                    {copied() ? "Copied" : "Copy"}
                  </button>
                  <Show when={props.onOpenStudio}>
                    <button
                      type="button"
                      class="rounded-full px-2 py-0.5 text-[10px] font-medium hover:bg-white/10 cursor-pointer"
                      onClick={() => props.onOpenStudio?.()}
                    >
                      Studio
                    </button>
                  </Show>
                </div>
              </div>
            </div>

            {/* Inline Quick Prompt + Voice Input Bar */}
            <form
              class="island-input-row sutradhar-pet-no-drag"
              onSubmit={(e) => {
                e.preventDefault()
                submitDraft("text")
              }}
            >
              <input
                ref={inputRef}
                type="text"
                class="island-input"
                value={draft()}
                onInput={(e) => setDraft(e.currentTarget.value)}
                placeholder={
                  liveActive()
                    ? "Speak freely or type a prompt to run…"
                    : "Ask Sutradhar, control PC, or run a prompt…"
                }
              />

              <button
                type="button"
                class="island-icon-btn !size-7"
                data-active={listening() ? "true" : undefined}
                title={liveActive() ? (liveMuted() ? "Unmute Live Mic" : "Mute Live Mic") : listening() ? "Stop listening" : "Speak prompt"}
                onClick={toggleVoiceInput}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1">
                  <rect x="9" y="3" width="6" height="11" rx="3" />
                  <path d="M5 11a7 7 0 0 0 14 0" />
                  <line x1="12" y1="18" x2="12" y2="21" />
                </svg>
              </button>

              <Show
                when={isBusy() && props.onStopGeneration && !draft().trim()}
                fallback={
                  <button
                    type="submit"
                    class="island-icon-btn !size-7"
                    data-active={draft().trim() ? "true" : undefined}
                    title="Send prompt"
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                      <line x1="12" y1="19" x2="12" y2="5" />
                      <polyline points="5 12 12 5 19 12" />
                    </svg>
                  </button>
                }
              >
                <button
                  type="button"
                  class="island-icon-btn !size-7"
                  data-danger="true"
                  title="Stop generation"
                  onClick={() => props.onStopGeneration?.()}
                >
                  <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
                    <rect x="3" y="3" width="10" height="10" rx="2" />
                  </svg>
                </button>
              </Show>
            </form>
          </div>
        </Show>
      </div>
    </div>
  )
}
