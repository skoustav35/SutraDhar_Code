import type { PetDesignId } from "./pet-designs"
import {
  decodeGeminiAudioBuffer,
  splitTextIntoSpeechChunks,
  synthesizeGeminiAdvancedSpeech,
  type GeminiSpeechSynthesisResult,
} from "./gemini-live-session"

export function stripMarkdownForSpeech(raw: string, maxChars = 640): string {
  if (!raw) return ""
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, " I've written the code details in the chat. ")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^[#>\-*+]+\s+/gm, "")
    .replace(/[*_~]{1,3}/g, "")
    .replace(/\s+/g, " ")
    .trim()

  if (cleaned.length <= maxChars) return cleaned
  const cut = cleaned.slice(0, maxChars)
  const sentenceBreak = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "))
  if (sentenceBreak > maxChars * 0.55) {
    return cut.slice(0, sentenceBreak + 1).trim()
  }
  return `${cut.trim()}…`
}

export interface PetVoiceOption {
  readonly uri: string
  readonly name: string
  readonly lang: string
}

type NativeVoiceEvent =
  | { event: "listening"; active: boolean; recognizer?: string }
  | { event: "audio_level"; level: number }
  | { event: "interim"; text: string }
  | { event: "final"; text: string; confidence?: number }
  | { event: "error"; message: string }

type NativePetVoiceBridge = {
  health: () => Promise<{
    ready: boolean
    sttReady: boolean
    recognizers?: string[]
    voices?: Array<{ name: string; lang: string; gender: string; id: string }>
  }>
  synthesize: (input: { text: string; designId?: string; rate?: number; voiceName?: string }) => Promise<{
    ok: boolean
    mime?: string
    base64?: string
    voice?: string
    engine?: string
    error?: string
  }>
  startListen: () => Promise<{ ok: boolean; listening?: boolean; recognizer?: string; error?: string }>
  stopListen: () => Promise<{ ok: boolean; listening?: boolean }>
  onEvent: (cb: (ev: NativeVoiceEvent) => void) => () => void
}

function getNativeVoiceBridge(): NativePetVoiceBridge | undefined {
  if (typeof window === "undefined") return undefined
  const api = (window as unknown as { api?: { petVoice?: NativePetVoiceBridge } }).api
  return api?.petVoice
}

export function listAvailableSpeechVoices(): PetVoiceOption[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return []
  try {
    const voices = window.speechSynthesis.getVoices() ?? []
    return voices.map((v) => ({
      uri: v.voiceURI,
      name: v.name,
      lang: v.lang,
    }))
  } catch {
    return []
  }
}

export async function listAvailableSpeechVoicesAsync(): Promise<PetVoiceOption[]> {
  const seen = new Set<string>()
  const merged: PetVoiceOption[] = []

  const native = getNativeVoiceBridge()
  if (native) {
    try {
      const info = await native.health()
      for (const v of info.voices ?? []) {
        if (!v.name || seen.has(v.name)) continue
        seen.add(v.name)
        merged.push({ uri: v.name, name: `${v.name} · OneCore`, lang: v.lang })
      }
    } catch {}
  }

  for (const v of listAvailableSpeechVoices()) {
    if (seen.has(v.name)) continue
    seen.add(v.name)
    merged.push(v)
  }
  return merged
}

// Shared AudioContext + cached studio room impulse for warm broadcast vocal mastering & pet chimes
let sharedAudioCtx: AudioContext | null = null
let sharedRoomImpulse: AudioBuffer | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null
  const Ctor =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    sharedAudioCtx = new Ctor()
    sharedRoomImpulse = null
  }
  if (sharedAudioCtx.state === "suspended") {
    void sharedAudioCtx.resume().catch(() => undefined)
  }
  return sharedAudioCtx
}

function getWarmRoomImpulse(ctx: AudioContext): AudioBuffer {
  if (sharedRoomImpulse && sharedRoomImpulse.sampleRate === ctx.sampleRate) {
    return sharedRoomImpulse
  }
  const durationSec = 0.115
  const length = Math.floor(ctx.sampleRate * durationSec)
  const buf = ctx.createBuffer(2, length, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch)
    for (let i = 0; i < length; i++) {
      const decay = Math.pow(1 - i / length, 3.2)
      data[i] = (Math.random() * 2 - 1) * decay * 0.28
    }
  }
  sharedRoomImpulse = buf
  return buf
}

// 10 handcrafted musical signature motifs — warm, quiet acoustic touches unique to each pet
const PET_CHIME_NOTES: Record<PetDesignId, { notes: number[]; wave: OscillatorType; duration: number }> = {
  kitsune: { notes: [587.33, 880.0], wave: "triangle", duration: 0.16 }, // D5 -> A5 koto fifth
  fukuro: { notes: [392.0, 493.88], wave: "sine", duration: 0.22 }, // G4 -> B4 woodwind
  neko: { notes: [523.25, 659.25], wave: "sine", duration: 0.17 }, // C5 -> E5 marimba
  shiba: { notes: [440.0, 554.37, 659.25], wave: "triangle", duration: 0.11 }, // A4-C#5-E5 kalimba
  tanuki: { notes: [349.23, 523.25], wave: "sine", duration: 0.18 }, // F4 -> C5 water drop
  usagi: { notes: [659.25, 783.99, 1046.5], wave: "sine", duration: 0.12 }, // E5-G5-C6 celesta
  tatsu: { notes: [493.88, 739.99, 987.77], wave: "triangle", duration: 0.13 }, // B4-F#5-B5 wind-chime
  kame: { notes: [293.66, 440.0], wave: "sine", duration: 0.26 }, // D4 -> A4 singing bowl
  kotori: { notes: [783.99, 987.77, 1174.66], wave: "sine", duration: 0.09 }, // G5-B5-D6 bird trill
  kodama: { notes: [622.25, 932.33], wave: "sine", duration: 0.2 }, // Eb5 -> Bb5 lantern shimmer
}

export function playPetChime(
  designId: PetDesignId = "kitsune",
  kind: "greet" | "speak" | "listen" | "done" = "greet",
): void {
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    const motif = PET_CHIME_NOTES[designId] ?? PET_CHIME_NOTES.kitsune
    const notes =
      kind === "listen"
        ? [motif.notes[0]!, motif.notes[0]! * 1.25]
        : kind === "speak"
          ? [motif.notes[0]!]
          : motif.notes
    const baseGain = kind === "speak" ? 0.032 : 0.048
    const now = ctx.currentTime + 0.01

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = motif.wave
      const start = now + idx * (motif.duration * 0.62)
      const end = start + motif.duration
      osc.frequency.setValueAtTime(freq, start)
      if (kind === "done" && idx === notes.length - 1) {
        osc.frequency.exponentialRampToValueAtTime(freq * 1.03, end)
      }
      gain.gain.setValueAtTime(0.0001, start)
      gain.gain.exponentialRampToValueAtTime(baseGain, start + 0.018)
      gain.gain.exponentialRampToValueAtTime(0.0001, end)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start)
      osc.stop(end + 0.02)
    })
  } catch {}
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64)
  const len = binary.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

function pickBestBrowserVoice(preferredURI?: string): SpeechSynthesisVoice | undefined {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return undefined
  const voices = window.speechSynthesis.getVoices() ?? []
  if (voices.length === 0) return undefined
  if (preferredURI) {
    const exact = voices.find((v) => v.voiceURI === preferredURI || v.name === preferredURI)
    if (exact) return exact
  }
  const natural = voices.find(
    (v) =>
      v.lang.toLowerCase().startsWith("en") &&
      /natural|online|aria|jenny|samantha|google us english|guy|sonia|heera|zira/i.test(v.name),
  )
  if (natural) return natural
  return voices.find((v) => v.lang.toLowerCase().startsWith("en")) ?? voices[0]
}

export class PetSpeechOutputController {
  #onSpeakingChange: (speaking: boolean) => void
  #onSpectrum?: (bars: number[]) => void
  #keepAliveTimer: ReturnType<typeof setInterval> | undefined
  #safetyTimer: ReturnType<typeof setTimeout> | undefined
  #spectrumTimer: ReturnType<typeof setInterval> | undefined
  #activeSource: AudioBufferSourceNode | null = null
  #speakToken = 0
  #queue: Array<{
    text: string
    voiceName: string
    promise: Promise<GeminiSpeechSynthesisResult>
    opts?: { designId?: PetDesignId; pitch?: number; rate?: number; voiceURI?: string }
  }> = []
  #draining = false

  constructor(
    onSpeakingChange: (speaking: boolean) => void,
    onSpectrum?: (bars: number[]) => void,
  ) {
    this.#onSpeakingChange = onSpeakingChange
    this.#onSpectrum = onSpectrum
  }

  /**
   * Speaks text immediately using Gemini 3.8 Advanced Neural Voice (pipelined chunk-by-chunk for minimal latency).
   * Falls back to native/browser speech ONLY if Gemini is unreachable or user is signed out.
   */
  speak(
    text: string,
    opts?: {
      designId?: PetDesignId
      pitch?: number
      rate?: number
      voiceURI?: string
      geminiVoice?: string
      chime?: boolean
      forceOfflineFallback?: boolean
    },
  ): boolean {
    const spoken = stripMarkdownForSpeech(text, 900)
    if (!spoken) return false

    this.stop()
    const token = ++this.#speakToken
    if (opts?.chime !== false && opts?.designId) {
      playPetChime(opts.designId, "speak")
    }

    if (opts?.forceOfflineFallback) {
      return this.#speakOfflineFallback(spoken, opts, token)
    }

    const chunks = splitTextIntoSpeechChunks(spoken, 210)
    if (chunks.length === 0) return false
    const voiceName = (opts?.geminiVoice || "Aoede").trim()

    this.#onSpeakingChange(true)
    for (const chunk of chunks) {
      this.#queue.push({
        text: chunk,
        voiceName,
        promise: synthesizeGeminiAdvancedSpeech({ text: chunk, voiceName, timeoutMs: 15_000 }),
        opts,
      })
    }
    void this.#drainQueue(token)
    return true
  }

  /**
   * Progressive streaming speech: immediately enqueues a newly completed sentence while the app is still streaming!
   * Starts Gemini 3.8 synthesis in parallel immediately so audio begins playing as soon as text appears in the app!
   */
  enqueueStreamingChunk(
    chunkText: string,
    opts?: {
      designId?: PetDesignId
      geminiVoice?: string
      rate?: number
      voiceURI?: string
    },
  ): boolean {
    const cleaned = stripMarkdownForSpeech(chunkText, 320)
    if (!cleaned || cleaned.length < 3) return false
    const voiceName = (opts?.geminiVoice || "Aoede").trim()
    const token = this.#speakToken
    this.#onSpeakingChange(true)
    this.#queue.push({
      text: cleaned,
      voiceName,
      promise: synthesizeGeminiAdvancedSpeech({ text: cleaned, voiceName, timeoutMs: 15_000 }),
      opts,
    })
    if (!this.#draining) {
      void this.#drainQueue(token)
    }
    return true
  }

  async #drainQueue(token: number) {
    if (this.#draining) return
    this.#draining = true
    try {
      while (this.#queue.length > 0 && token === this.#speakToken) {
        const item = this.#queue.shift()!
        const res = await item.promise.catch(
          (): GeminiSpeechSynthesisResult => ({ ok: false, error: "Gemini TTS fetch failed" }),
        )
        if (token !== this.#speakToken) return

        if (res.ok && res.audioBase64 && res.audioBase64.length > 64) {
          const played = await this.#playGeminiBuffer(res.audioBase64, res.mimeType, token)
          if (played) continue
        }

        // Offline/unauthenticated emergency fallback for this chunk only
        if (token === this.#speakToken) {
          await new Promise<void>((resolve) => {
            const started = this.#speakOfflineFallback(item.text, item.opts, token, resolve)
            if (!started) resolve()
          })
        }
      }
    } finally {
      this.#draining = false
      if (token === this.#speakToken && this.#queue.length === 0) {
        this.#clearTimers()
        this.#onSpectrum?.(new Array(18).fill(0.1))
        this.#onSpeakingChange(false)
      }
    }
  }

  async #playGeminiBuffer(base64: string, mimeType: string | undefined, token: number): Promise<boolean> {
    const ctx = getAudioContext()
    if (!ctx) return false
    try {
      if (ctx.state === "suspended") await ctx.resume()
      const audioBuffer = await decodeGeminiAudioBuffer(ctx, base64, mimeType)
      if (!audioBuffer || token !== this.#speakToken) return false

      const source = ctx.createBufferSource()
      source.buffer = audioBuffer

      // Clean broadcast dynamics + real-time spectrum AnalyserNode (zero distortion on Gemini 3.8 neural audio)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 64
      analyser.smoothingTimeConstant = 0.72
      const freqData = new Uint8Array(analyser.frequencyBinCount)

      const compressor = ctx.createDynamicsCompressor()
      compressor.threshold.value = -14
      compressor.knee.value = 14
      compressor.ratio.value = 2.2
      compressor.attack.value = 0.006
      compressor.release.value = 0.12

      source.connect(compressor)
      compressor.connect(analyser)
      analyser.connect(ctx.destination)

      this.#activeSource = source
      if (this.#onSpectrum) {
        if (this.#spectrumTimer) clearInterval(this.#spectrumTimer)
        this.#spectrumTimer = setInterval(() => {
          if (token !== this.#speakToken) return
          analyser.getByteFrequencyData(freqData)
          const bars = Array.from({ length: 18 }, (_, i) => {
            const bin = Math.min(freqData.length - 1, Math.floor((i / 18) * Math.min(20, freqData.length)))
            const norm = (freqData[bin] ?? 0) / 255
            const bell = 1 - Math.abs(i - 8.5) / 11
            return Math.min(1, Math.max(0.12, 0.14 + norm * 0.92 * (0.65 + 0.35 * bell)))
          })
          this.#onSpectrum?.(bars)
        }, 50)
      }

      await new Promise<void>((resolve) => {
        const done = () => {
          if (this.#activeSource === source) this.#activeSource = null
          if (this.#spectrumTimer) {
            clearInterval(this.#spectrumTimer)
            this.#spectrumTimer = undefined
          }
          if (this.#safetyTimer) {
            clearTimeout(this.#safetyTimer)
            this.#safetyTimer = undefined
          }
          resolve()
        }
        source.onended = done
        const maxMs = Math.max(2500, Math.ceil(audioBuffer.duration * 1000) + 1500)
        this.#safetyTimer = setTimeout(() => {
          try {
            source.stop()
          } catch {}
          done()
        }, maxMs)
        try {
          source.start(0)
        } catch {
          done()
        }
      })
      return true
    } catch {
      return false
    }
  }

  #speakOfflineFallback(
    spoken: string,
    opts: { designId?: PetDesignId; pitch?: number; rate?: number; voiceURI?: string } | undefined,
    token: number,
    onDone?: () => void,
  ): boolean {
    const native = getNativeVoiceBridge()
    if (native) {
      this.#onSpeakingChange(true)
      void native
        .synthesize({
          text: spoken,
          designId: opts?.designId ?? "kitsune",
          rate: opts?.rate,
          voiceName: opts?.voiceURI?.replace(/\s*·\s*OneCore$/i, "").trim() || undefined,
        })
        .then(async (res) => {
          if (token !== this.#speakToken) {
            onDone?.()
            return
          }
          if (!res?.ok || !res.base64) {
            this.#speakViaBrowserFallback(spoken, opts, onDone)
            return
          }
          const played = await this.#playMasteredWav(res.base64, token, onDone)
          if (!played && token === this.#speakToken) {
            this.#speakViaBrowserFallback(spoken, opts, onDone)
          }
        })
        .catch(() => {
          if (token === this.#speakToken) {
            this.#speakViaBrowserFallback(spoken, opts, onDone)
          } else {
            onDone?.()
          }
        })
      return true
    }
    return this.#speakViaBrowserFallback(spoken, opts, onDone)
  }

  async #playMasteredWav(base64: string, token: number, onDone?: () => void): Promise<boolean> {
    const ctx = getAudioContext()
    if (!ctx) return false
    try {
      const arrayBuf = base64ToArrayBuffer(base64)
      const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0))
      if (token !== this.#speakToken) {
        onDone?.()
        return true
      }

      const source = ctx.createBufferSource()
      source.buffer = audioBuffer

      const lowShelf = ctx.createBiquadFilter()
      lowShelf.type = "lowshelf"
      lowShelf.frequency.value = 185
      lowShelf.gain.value = 2.6

      const presence = ctx.createBiquadFilter()
      presence.type = "peaking"
      presence.frequency.value = 3100
      presence.Q.value = 1.1
      presence.gain.value = 2.1

      const deEsser = ctx.createBiquadFilter()
      deEsser.type = "peaking"
      deEsser.frequency.value = 6400
      deEsser.Q.value = 2.2
      deEsser.gain.value = -3.6

      const dryGain = ctx.createGain()
      dryGain.gain.value = 0.92

      const wetGain = ctx.createGain()
      wetGain.gain.value = 0.11

      const convolver = ctx.createConvolver()
      convolver.buffer = getWarmRoomImpulse(ctx)

      const compressor = ctx.createDynamicsCompressor()
      compressor.threshold.value = -16
      compressor.knee.value = 18
      compressor.ratio.value = 3.2
      compressor.attack.value = 0.008
      compressor.release.value = 0.14

      source.connect(lowShelf)
      lowShelf.connect(presence)
      presence.connect(deEsser)

      deEsser.connect(dryGain)
      dryGain.connect(compressor)

      deEsser.connect(convolver)
      convolver.connect(wetGain)
      wetGain.connect(compressor)

      compressor.connect(ctx.destination)

      this.#activeSource = source
      source.onended = () => {
        if (this.#activeSource === source) this.#activeSource = null
        if (token === this.#speakToken) {
          this.#clearTimers()
          if (!onDone) this.#onSpeakingChange(false)
        }
        onDone?.()
      }

      source.start(0)
      const maxMs = Math.max(2500, Math.ceil(audioBuffer.duration * 1000) + 1200)
      this.#safetyTimer = setTimeout(() => {
        if (token === this.#speakToken) {
          try {
            source.stop()
          } catch {}
          onDone?.()
        }
      }, maxMs)
      return true
    } catch {
      return false
    }
  }

  #speakViaBrowserFallback(
    spoken: string,
    opts?: { pitch?: number; rate?: number; voiceURI?: string },
    onDone?: () => void,
  ): boolean {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      if (!onDone) this.#onSpeakingChange(false)
      onDone?.()
      return false
    }
    try {
      const utterance = new SpeechSynthesisUtterance(spoken)
      const voice = pickBestBrowserVoice(opts?.voiceURI)
      if (voice) utterance.voice = voice
      utterance.pitch = Math.max(0.65, Math.min(1.5, opts?.pitch ?? 1.05))
      utterance.rate = Math.max(0.75, Math.min(1.45, opts?.rate ?? 1.03))

      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        this.#clearTimers()
        if (!onDone) this.#onSpeakingChange(false)
        onDone?.()
      }

      utterance.onstart = () => this.#onSpeakingChange(true)
      utterance.onend = finish
      utterance.onerror = finish

      this.#onSpeakingChange(true)
      window.speechSynthesis.speak(utterance)

      this.#keepAliveTimer = setInterval(() => {
        if (!window.speechSynthesis.speaking) {
          finish()
          return
        }
        window.speechSynthesis.resume()
      }, 10_000)

      const maxDurationMs = Math.max(5_000, Math.min(48_000, spoken.length * 95))
      this.#safetyTimer = setTimeout(finish, maxDurationMs)
      return true
    } catch {
      this.#clearTimers()
      if (!onDone) this.#onSpeakingChange(false)
      onDone?.()
      return false
    }
  }

  stop() {
    this.#speakToken++
    this.#queue = []
    this.#draining = false
    this.#clearTimers()
    if (this.#activeSource) {
      try {
        this.#activeSource.onended = null
        this.#activeSource.stop()
      } catch {}
      this.#activeSource = null
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel()
      } catch {}
    }
    this.#onSpectrum?.(new Array(18).fill(0.1))
    this.#onSpeakingChange(false)
  }

  #clearTimers() {
    if (this.#keepAliveTimer) {
      clearInterval(this.#keepAliveTimer)
      this.#keepAliveTimer = undefined
    }
    if (this.#safetyTimer) {
      clearTimeout(this.#safetyTimer)
      this.#safetyTimer = undefined
    }
    if (this.#spectrumTimer) {
      clearInterval(this.#spectrumTimer)
      this.#spectrumTimer = undefined
    }
  }
}

type SpeechRecognitionEventLike = {
  resultIndex: number
  results: ArrayLike<{
    isFinal: boolean
    0?: { transcript?: string }
  }>
}

type SpeechRecognitionErrorLike = {
  error?: string
}

type SpeechRecognitionLike = {
  continuous: boolean
  interimResults: boolean
  lang: string
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: SpeechRecognitionErrorLike) => void) | null
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | undefined {
  if (typeof window === "undefined") return undefined
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

export class PetVoiceInputController {
  #rec: SpeechRecognitionLike | undefined
  #offNative: (() => void) | undefined
  #listening = false

  start(handlers: {
    designId?: PetDesignId
    onListeningChange: (listening: boolean) => void
    onAudioLevel?: (level: number) => void
    onInterim: (text: string) => void
    onFinal: (text: string) => void
    onError: (message: string) => void
  }): boolean {
    this.stop()
    if (handlers.designId) {
      playPetChime(handlers.designId, "listen")
    }

    // 1. Prefer native 100% local offline Windows Speech Recognition in Electron Desktop!
    const native = getNativeVoiceBridge()
    if (native) {
      this.#listening = true
      handlers.onListeningChange(true)
      handlers.onInterim("")

      this.#offNative = native.onEvent((ev) => {
        if (ev.event === "listening") {
          this.#listening = ev.active
          handlers.onListeningChange(ev.active)
          if (!ev.active) {
            handlers.onAudioLevel?.(0)
            handlers.onInterim("")
          }
        } else if (ev.event === "audio_level") {
          handlers.onAudioLevel?.(ev.level)
        } else if (ev.event === "interim") {
          handlers.onInterim(ev.text)
        } else if (ev.event === "final") {
          handlers.onInterim("")
          if (ev.text.trim()) handlers.onFinal(ev.text.trim())
        } else if (ev.event === "error") {
          handlers.onError(ev.message)
          this.#listening = false
          handlers.onListeningChange(false)
          handlers.onAudioLevel?.(0)
        }
      })

      void native
        .startListen()
        .then((res) => {
          if (!res?.ok) {
            this.#cleanupNative()
            this.#listening = false
            handlers.onListeningChange(false)
            handlers.onError(res?.error || "Local microphone recognizer failed to start. Check Windows microphone permissions.")
          }
        })
        .catch((err) => {
          this.#cleanupNative()
          this.#listening = false
          handlers.onListeningChange(false)
          handlers.onError(err instanceof Error ? err.message : String(err))
        })
      return true
    }

    // 2. Web browser fallback via Web Speech API
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      handlers.onError("Local speech recognition is available in Sutradhar Desktop, or press Win+H for Windows voice typing.")
      return false
    }
    try {
      const rec = new Ctor()
      rec.continuous = false
      rec.interimResults = true
      rec.lang = (typeof navigator !== "undefined" && navigator.language) || "en-US"

      rec.onstart = () => {
        this.#listening = true
        handlers.onListeningChange(true)
        handlers.onInterim("")
      }

      rec.onresult = (event) => {
        let finalChunk = ""
        let interimChunk = ""
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const item = event.results[i]
          const transcript = item?.[0]?.transcript ?? ""
          if (!transcript) continue
          if (item.isFinal) finalChunk += transcript
          else interimChunk += transcript
        }
        handlers.onInterim(interimChunk.trim())
        if (finalChunk.trim()) {
          handlers.onFinal(finalChunk.trim())
          handlers.onInterim("")
        }
      }

      rec.onerror = (event) => {
        const code = event.error || "unknown"
        if (code !== "aborted" && code !== "no-speech") {
          handlers.onError(
            code === "not-allowed" || code === "service-not-allowed"
              ? "Microphone permission denied. Allow microphone access in OS settings."
              : `Voice input stopped (${code}).`,
          )
        }
        this.#listening = false
        handlers.onListeningChange(false)
      }

      rec.onend = () => {
        this.#listening = false
        handlers.onListeningChange(false)
        handlers.onInterim("")
        this.#rec = undefined
      }

      this.#rec = rec
      rec.start()
      return true
    } catch (error) {
      this.#listening = false
      handlers.onListeningChange(false)
      handlers.onError(error instanceof Error ? error.message : String(error))
      return false
    }
  }

  #cleanupNative() {
    if (this.#offNative) {
      this.#offNative()
      this.#offNative = undefined
    }
  }

  stop() {
    this.#listening = false
    const native = getNativeVoiceBridge()
    if (native && this.#offNative) {
      this.#cleanupNative()
      void native.stopListen().catch(() => undefined)
    }
    try {
      this.#rec?.stop()
    } catch {}
    this.#rec = undefined
  }

  abort() {
    this.stop()
  }

  get isListening() {
    return this.#listening
  }
}
