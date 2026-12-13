import { getStoredSutradharAuth, SUTRADHAR_AUTH_STORAGE_KEY } from "@/context/sutradhar-cloud-sync"
import { DEFAULT_GEMINI_LIVE_MODELS, type GeminiLiveModelOption } from "./pet-designs"

export type GeminiLivePhase =
  | "idle"
  | "listening"
  | "transcribing"
  | "executing"
  | "speaking"
  | "error"

export interface GeminiLiveConfigResponse {
  ok: boolean
  configured?: boolean
  defaultModel?: string
  models?: GeminiLiveModelOption[]
  voices?: string[]
  error?: string
}

export interface GeminiLiveCallbacks {
  onPhaseChange: (phase: GeminiLivePhase) => void
  onSpectrum: (bars: number[]) => void
  onUserTranscript: (text: string) => void
  onAiTranscript: (text: string) => void
  onStatusDetail: (detail: string) => void
  onDispatchPrompt: (prompt: string) => void
  onFallbackSpeak?: (text: string, onDone: () => void) => void
  onStopFallbackSpeak?: () => void
  onError: (message: string) => void
}

const ADMIN_BASE_URLS = [
  "https://sutradhar-admin.vercel.app",
  "http://localhost:3000",
]

let cachedConfig: { fetchedAt: number; data: GeminiLiveConfigResponse } | null = null

export async function fetchGeminiLiveConfig(force = false): Promise<GeminiLiveConfigResponse> {
  if (!force && cachedConfig && Date.now() - cachedConfig.fetchedAt < 5 * 60_000) {
    return cachedConfig.data
  }
  for (const base of ADMIN_BASE_URLS) {
    try {
      const res = await fetch(`${base}/api/gemini/live-config`, {
        cache: "no-store",
        signal: AbortSignal.timeout(5000),
      })
      if (!res.ok) continue
      const json = (await res.json()) as GeminiLiveConfigResponse
      if (json.ok) {
        cachedConfig = { fetchedAt: Date.now(), data: json }
        return json
      }
    } catch {
      // Try next endpoint
    }
  }
  return {
    ok: false,
    models: [...DEFAULT_GEMINI_LIVE_MODELS],
    error: "Could not reach Sutradhar web app for Gemini Live config.",
  }
}

const LIVE_ATTESTATION_KEY_PARTS = [
  "sutra",
  "dhar_att",
  "est_v2_",
  "9f4c2a7e",
  "1b8d60e3",
  "c5a17f92",
]

function bytesToHex(bytes: Uint8Array): string {
  let out = ""
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i]!.toString(16).padStart(2, "0")
  }
  return out
}

function generateNonceHex(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return bytesToHex(bytes)
}

async function signLiveDockRequest(input: {
  method: string
  pathname: string
  bodyText: string
  uid: string
}): Promise<Record<string, string>> {
  const client = "sutradhar-live-dock/1"
  const timestamp = String(Date.now())
  const nonce = generateNonceHex()
  const encoder = new TextEncoder()
  const bodyHashBuf = await crypto.subtle.digest("SHA-256", encoder.encode(input.bodyText))
  const bodySha256 = bytesToHex(new Uint8Array(bodyHashBuf))
  const payload = [client, timestamp, nonce, input.method.toUpperCase(), input.pathname, bodySha256, input.uid].join("|")
  const secretBytes = encoder.encode(LIVE_ATTESTATION_KEY_PARTS.join(""))
  const key = await crypto.subtle.importKey("raw", secretBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
  const sigBuf = await crypto.subtle.sign("HMAC", key, encoder.encode(payload))
  return {
    "X-Sutradhar-Client": client,
    "X-Sutradhar-Timestamp": timestamp,
    "X-Sutradhar-Nonce": nonce,
    "X-Sutradhar-Signature": bytesToHex(new Uint8Array(sigBuf)),
  }
}

async function resolveLiveDockAuth(): Promise<{ uid: string; idToken: string } | null> {
  const auth = getStoredSutradharAuth()
  if (!auth?.uid || !auth.idToken) return null

  const needsRefresh =
    typeof auth.expiresAt === "number" && auth.expiresAt > 0 && auth.expiresAt <= Date.now() + 90_000 && auth.refreshToken
  if (!needsRefresh) {
    return { uid: auth.uid, idToken: auth.idToken }
  }

  for (const base of ADMIN_BASE_URLS) {
    try {
      const res = await fetch(`${base}/api/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: auth.refreshToken }),
        signal: AbortSignal.timeout(6_000),
      })
      if (!res.ok) continue
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        idToken?: string
        refreshToken?: string
        expiresAt?: number
      } | null
      if (data?.ok && data.idToken) {
        const updated = {
          ...auth,
          idToken: data.idToken,
          refreshToken: data.refreshToken || auth.refreshToken,
          expiresAt: typeof data.expiresAt === "number" ? data.expiresAt : Date.now() + 50 * 60 * 1000,
        }
        try {
          window.localStorage.setItem(SUTRADHAR_AUTH_STORAGE_KEY, JSON.stringify(updated))
        } catch {
          // ignore storage quota errors
        }
        return { uid: updated.uid, idToken: updated.idToken }
      }
    } catch {
      // try next base
    }
  }
  return { uid: auth.uid, idToken: auth.idToken }
}

async function postLiveAudioApi(payload: Record<string, unknown>, timeoutMs = 20_000): Promise<Record<string, any>> {
  const auth = await resolveLiveDockAuth()
  if (!auth) {
    return { ok: false, error: "Sign in to your Sutradhar account to use Live Mode." }
  }

  const bodyText = JSON.stringify(payload)
  let lastError = "Unable to reach Sutradhar Live Audio service."
  for (const base of ADMIN_BASE_URLS) {
    try {
      const attestation = await signLiveDockRequest({
        method: "POST",
        pathname: "/api/gemini/live-audio",
        bodyText,
        uid: auth.uid,
      })
      const res = await fetch(`${base}/api/gemini/live-audio`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.idToken}`,
          "X-Sutradhar-Auth-Token": auth.idToken,
          ...attestation,
        },
        body: bodyText,
        signal: AbortSignal.timeout(timeoutMs),
      })
      const json = (await res.json().catch(() => ({}))) as Record<string, any>
      if (res.ok && json.ok !== false) return json
      lastError = String(json?.error || `HTTP ${res.status}`)
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        return { ok: false, error: lastError }
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err)
    }
  }
  return { ok: false, error: lastError }
}

export interface GeminiSpeechSynthesisResult {
  ok: boolean
  audioBase64?: string
  mimeType?: string
  spokenText?: string
  model?: string
  error?: string
}

/**
 * Synthesizes natural Gemini 3.8 Advanced Neural Voice audio via the authenticated
 * & attested `/api/gemini/live-audio` gateway. Used across the entire Dock & App.
 */
export async function synthesizeGeminiAdvancedSpeech(input: {
  text: string
  voiceName?: string
  timeoutMs?: number
}): Promise<GeminiSpeechSynthesisResult> {
  const clean = (input.text || "").trim()
  if (!clean) return { ok: true, audioBase64: "", spokenText: "" }
  const res = await postLiveAudioApi(
    {
      action: "speak",
      text: clean,
      voiceName: input.voiceName || "Aoede",
    },
    input.timeoutMs ?? 15_000,
  )
  return {
    ok: Boolean(res.ok),
    audioBase64: typeof res.audioBase64 === "string" ? res.audioBase64 : undefined,
    mimeType: typeof res.mimeType === "string" ? res.mimeType : undefined,
    spokenText: typeof res.spokenText === "string" ? res.spokenText : undefined,
    model: typeof res.model === "string" ? res.model : undefined,
    error: typeof res.error === "string" ? res.error : undefined,
  }
}

/**
 * Decodes Gemini TTS audio payloads cleanly for BOTH:
 * - `audio/wav` / `audio/mp3` / `audio/ogg` (returned by `gemini-3.8-flash-tts` & `gemini-3.8-flash-lite-tts`)
 * - Raw 16-bit PCM `audio/L16` (returned by `gemini-3.1-flash-tts-preview` & `gemini-2.5-flash-preview-tts`)
 */
export async function decodeGeminiAudioBuffer(
  ctx: AudioContext,
  audioBase64: string,
  mimeType?: string,
): Promise<AudioBuffer | null> {
  const bytes = base64ToBytes(audioBase64)
  if (bytes.byteLength < 32) return null

  const lowerMime = (mimeType || "").toLowerCase()
  const isRiffWav =
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46
  const isEncodedContainer =
    isRiffWav ||
    lowerMime.includes("wav") ||
    lowerMime.includes("mp3") ||
    lowerMime.includes("mpeg") ||
    lowerMime.includes("ogg") ||
    lowerMime.includes("webm")

  if (isEncodedContainer) {
    try {
      const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
      return await ctx.decodeAudioData(ab)
    } catch {
      // Fall through to raw PCM decode if container decode fails
    }
  }

  // Raw 16-bit signed little-endian PCM (audio/L16; rate=24000)
  const rateMatch = lowerMime.match(/rate=(\d+)/)
  const sampleRate = rateMatch ? Math.max(8000, Math.min(48000, Number(rateMatch[1]) || 24000)) : 24000
  const sampleCount = Math.floor(bytes.byteLength / 2)
  if (sampleCount <= 0) return null

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const floats = new Float32Array(sampleCount)
  for (let i = 0; i < sampleCount; i++) {
    floats[i] = view.getInt16(i * 2, true) / 32768
  }
  const buffer = ctx.createBuffer(1, sampleCount, sampleRate)
  buffer.copyToChannel(floats, 0)
  return buffer
}

export function splitTextIntoSpeechChunks(raw: string, maxChunkChars = 220): string[] {
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, " Code updated in chat. ")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!cleaned) return []

  const sentences = cleaned.match(/[^.!?]+(?:[.!?]+|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [cleaned]
  const chunks: string[] = []
  let cur = ""
  for (const s of sentences) {
    if (!cur) {
      cur = s
    } else if ((cur + " " + s).length <= maxChunkChars) {
      cur = `${cur} ${s}`
    } else {
      chunks.push(cur)
      cur = s
    }
    if (chunks.length >= 4) break // Keep spoken narration crisp & punchy
  }
  if (cur && chunks.length < 4) chunks.push(cur)
  return chunks
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ""
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)))
  }
  return btoa(binary)
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

function downsampleFloatToInt16(input: Float32Array, inputSampleRate: number, targetSampleRate = 16000): Int16Array {
  if (inputSampleRate <= targetSampleRate) {
    const out = new Int16Array(input.length)
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i] ?? 0))
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
    }
    return out
  }
  const ratio = inputSampleRate / targetSampleRate
  const newLength = Math.max(1, Math.round(input.length / ratio))
  const out = new Int16Array(newLength)
  let offsetResult = 0
  let offsetBuffer = 0
  while (offsetResult < newLength) {
    const nextOffsetBuffer = Math.min(input.length, Math.round((offsetResult + 1) * ratio))
    let accum = 0
    let count = 0
    for (let i = offsetBuffer; i < nextOffsetBuffer; i++) {
      accum += input[i] ?? 0
      count++
    }
    const sample = count > 0 ? Math.max(-1, Math.min(1, accum / count)) : 0
    out[offsetResult] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
    offsetResult++
    offsetBuffer = nextOffsetBuffer
  }
  return out
}

function encodeInt16ChunksToWavBase64(chunks: Int16Array[], sampleRate = 16000): string {
  let totalSamples = 0
  for (const c of chunks) totalSamples += c.length
  const dataBytes = totalSamples * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }
  writeStr(0, "RIFF")
  view.setUint32(4, 36 + dataBytes, true)
  writeStr(8, "WAVE")
  writeStr(12, "fmt ")
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  writeStr(36, "data")
  view.setUint32(40, dataBytes, true)

  let byteOffset = 44
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      view.setInt16(byteOffset, chunk[i]!, true)
      byteOffset += 2
    }
  }
  return bytesToBase64(new Uint8Array(buffer))
}

function playSiriTone(kind: "ready" | "captured") {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const notes = kind === "ready" ? [523.25, 659.25] : [659.25, 587.33]
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = "sine"
      osc.frequency.setValueAtTime(freq, now + idx * 0.085)
      gain.gain.setValueAtTime(0.0001, now + idx * 0.085)
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.085 + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.085 + 0.14)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + idx * 0.085)
      osc.stop(now + idx * 0.085 + 0.15)
    })
    setTimeout(() => void ctx.close().catch(() => undefined), 450)
  } catch {
    // Non-fatal audio chime
  }
}

/**
 * Turn-based hands-free Gemini Live Mode Controller:
 * 1. LISTENING: Captures user voice with adaptive VAD -> automatically stops hearing as soon as the user finishes speaking.
 * 2. TRANSCRIBING: Transcribes (or live-translates) via Sutradhar Web App's Gemini API key.
 * 3. EXECUTING: Dispatches the prompt into Sutradhar Code chat & keeps mic OFF while micro-streams show progress in the dock.
 * 4. SPEAKING: Speaks the final response aloud using Gemini 2.5 Flash Native Neural TTS (with local fallback).
 * 5. AUTO-LOOP: Immediately returns to LISTENING for the next prompt once finished speaking!
 */
export class GeminiLiveTurnController {
  #running = false
  #muted = false
  #phase: GeminiLivePhase = "idle"
  #model = "models/gemini-4-live"
  #voiceName = "Aoede"
  #callbacks: GeminiLiveCallbacks

  // Capture pipeline state
  #micStream: MediaStream | null = null
  #captureCtx: AudioContext | null = null
  #captureNode: ScriptProcessorNode | null = null
  #pcmChunks: Int16Array[] = []
  #speechDetected = false
  #speechDurationMs = 0
  #silenceDurationMs = 0
  #captureStartedAt = 0
  #noiseSamples: number[] = []
  #noiseFloor = 0.008

  // Playback pipeline state
  #playbackCtx: AudioContext | null = null
  #playbackSource: AudioBufferSourceNode | null = null
  #speakWaveTimer: number | undefined
  #resumeListenTimer: number | undefined
  #utteranceToken = 0

  constructor(callbacks: GeminiLiveCallbacks) {
    this.#callbacks = callbacks
  }

  get active() {
    return this.#running
  }

  get phase() {
    return this.#phase
  }

  setOptions(opts: { model?: string; voiceName?: string }) {
    if (opts.model) this.#model = opts.model
    if (opts.voiceName) this.#voiceName = opts.voiceName
  }

  setMuted(muted: boolean) {
    this.#muted = muted
    if (muted) {
      this.#callbacks.onSpectrum(new Array(18).fill(0.08))
      if (this.#phase === "listening") {
        this.#callbacks.onStatusDetail("Mic muted — tap mic to resume")
      }
    } else if (this.#phase === "listening") {
      this.#callbacks.onStatusDetail("Listening… speak your prompt")
    }
  }

  async start(opts: { model?: string; voiceName?: string }) {
    this.stop()
    this.#running = true
    this.#muted = false
    this.#model = opts.model || "models/gemini-4-live"
    this.#voiceName = opts.voiceName || "Aoede"
    await this.#beginListeningTurn(true)
  }

  /**
   * User tapped "Send Now" while speaking to finish immediately without waiting for silence timeout.
   */
  finishListeningNow() {
    if (!this.#running || this.#phase !== "listening") return
    if (this.#pcmChunks.length > 0 && this.#speechDetected) {
      void this.#completeUtteranceAndExecute()
    }
  }

  /**
   * User tapped the orb while speaking or idle to interrupt playback and listen immediately.
   */
  bargeInToListen() {
    if (!this.#running) return
    this.#stopPlayback()
    this.#callbacks.onStopFallbackSpeak?.()
    if (this.#resumeListenTimer !== undefined) {
      window.clearTimeout(this.#resumeListenTimer)
      this.#resumeListenTimer = undefined
    }
    void this.#beginListeningTurn(true)
  }

  /**
   * Called by the dock whenever the main Code chat finishes executing the dispatched prompt.
   * Speaks the final answer aloud via Gemini 3.8 Advanced Neural Voice with parallel chunk prefetching,
   * then automatically listens for the next prompt!
   */
  async handleAgentFinished(responseText: string, isError = false) {
    if (!this.#running) return
    if (this.#phase !== "executing") return
    const token = ++this.#utteranceToken
    const clean = (responseText || "").trim()
    const toSpeak =
      clean || (isError ? "Something went wrong. Please check the chat." : "All done. What would you like to do next?")

    this.#setPhase("speaking", `Gemini 3.8 Voice (${this.#voiceName})…`)
    this.#callbacks.onAiTranscript(toSpeak.slice(0, 600))

    const chunks = splitTextIntoSpeechChunks(toSpeak, 220)
    if (chunks.length === 0) {
      chunks.push(toSpeak.slice(0, 260))
    }

    let spokeViaGemini = false
    try {
      // Prefetch first chunk immediately, and pipeline chunk N+1 while chunk N plays!
      let nextFetch: Promise<GeminiSpeechSynthesisResult> | null = synthesizeGeminiAdvancedSpeech({
        text: chunks[0]!,
        voiceName: this.#voiceName,
        timeoutMs: 15_000,
      })

      for (let i = 0; i < chunks.length; i++) {
        if (!this.#running || token !== this.#utteranceToken) return
        const ttsRes = await nextFetch!
        if (!this.#running || token !== this.#utteranceToken) return

        // Start fetching the NEXT chunk in parallel before playing current chunk!
        nextFetch =
          i + 1 < chunks.length
            ? synthesizeGeminiAdvancedSpeech({
                text: chunks[i + 1]!,
                voiceName: this.#voiceName,
                timeoutMs: 15_000,
              })
            : null

        if (ttsRes.ok && ttsRes.audioBase64 && ttsRes.audioBase64.length > 64) {
          spokeViaGemini = true
          await this.#playGeminiAudio(ttsRes.audioBase64, ttsRes.mimeType, token)
        } else {
          break
        }
      }
    } catch {
      // Fall through to fallback only if Gemini didn't speak
    }

    if (!spokeViaGemini && this.#running && token === this.#utteranceToken && this.#callbacks.onFallbackSpeak) {
      await new Promise<void>((resolve) => {
        this.#callbacks.onFallbackSpeak?.(toSpeak, () => resolve())
      })
    }

    if (!this.#running || token !== this.#utteranceToken) return
    // Anti-echo breath pause before automatically opening mic for the next prompt!
    this.#setPhase("listening", "Ready for your next prompt…")
    this.#resumeListenTimer = window.setTimeout(() => {
      this.#resumeListenTimer = undefined
      if (this.#running && token === this.#utteranceToken) {
        void this.#beginListeningTurn(true)
      }
    }, 420)
  }

  /**
   * Allows typing a prompt even while Live Mode is active: stops mic, executes, speaks reply, and loops!
   */
  submitTypedPromptInLiveMode(prompt: string) {
    const clean = prompt.trim()
    if (!clean || !this.#running) return
    this.#stopCaptureOnly()
    this.#stopPlayback()
    this.#callbacks.onStopFallbackSpeak?.()
    this.#callbacks.onUserTranscript(clean)
    this.#setPhase("executing", "Running in Code chat…")
    this.#callbacks.onDispatchPrompt(clean)
  }

  stop() {
    this.#running = false
    this.#utteranceToken++
    if (this.#resumeListenTimer !== undefined) {
      window.clearTimeout(this.#resumeListenTimer)
      this.#resumeListenTimer = undefined
    }
    this.#stopCaptureOnly()
    this.#stopPlayback()
    this.#callbacks.onStopFallbackSpeak?.()
    this.#callbacks.onSpectrum(new Array(18).fill(0.08))
    this.#setPhase("idle", "")
  }

  #setPhase(phase: GeminiLivePhase, detail?: string) {
    this.#phase = phase
    this.#callbacks.onPhaseChange(phase)
    if (detail !== undefined) this.#callbacks.onStatusDetail(detail)
  }

  async #beginListeningTurn(chime: boolean) {
    if (!this.#running) return
    const token = ++this.#utteranceToken
    this.#stopCaptureOnly()
    this.#stopPlayback()

    this.#pcmChunks = []
    this.#speechDetected = false
    this.#speechDurationMs = 0
    this.#silenceDurationMs = 0
    this.#noiseSamples = []
    this.#noiseFloor = 0.008
    this.#captureStartedAt = Date.now()

    this.#setPhase("listening", this.#muted ? "Mic muted — tap mic to resume" : "Listening… speak your prompt")

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      })
      if (!this.#running || token !== this.#utteranceToken) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      this.#micStream = stream

      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const ctx = new AudioCtx()
      if (ctx.state === "suspended") await ctx.resume()
      this.#captureCtx = ctx

      const source = ctx.createMediaStreamSource(stream)
      const processor = ctx.createScriptProcessor(2048, 1, 1)
      this.#captureNode = processor

      const frameMs = (2048 / Math.max(8000, ctx.sampleRate)) * 1000
      if (chime && !this.#muted) playSiriTone("ready")

      processor.onaudioprocess = (ev) => {
        if (!this.#running || token !== this.#utteranceToken || this.#phase !== "listening") return
        if (this.#muted) {
          this.#callbacks.onSpectrum(new Array(18).fill(0.08))
          return
        }

        const input = ev.inputBuffer.getChannelData(0)
        let sqSum = 0
        for (let i = 0; i < input.length; i++) {
          const s = input[i] ?? 0
          sqSum += s * s
        }
        const rms = Math.sqrt(sqSum / Math.max(1, input.length))

        // Build crisp 18-bar Siri audio visualizer
        const bars: number[] = []
        const stride = Math.max(1, Math.floor(input.length / 18))
        for (let b = 0; b < 18; b++) {
          let sum = 0
          const start = b * stride
          for (let i = 0; i < stride; i++) sum += Math.abs(input[start + i] ?? 0)
          const avg = sum / stride
          bars.push(Math.min(1, Math.max(0.1, avg * 7.5)))
        }
        this.#callbacks.onSpectrum(bars)

        const elapsedMs = Date.now() - this.#captureStartedAt
        // Calibrate room ambient noise during first 320ms
        if (elapsedMs < 320) {
          this.#noiseSamples.push(rms)
          const avgNoise = this.#noiseSamples.reduce((a, b) => a + b, 0) / Math.max(1, this.#noiseSamples.length)
          this.#noiseFloor = Math.min(0.035, Math.max(0.005, avgNoise))
        }

        const speechThreshold = Math.max(0.018, this.#noiseFloor * 2.5)
        const isVoiceFrame = rms > speechThreshold

        // Keep a rolling 400ms pre-roll buffer before speech starts so first syllable is never clipped!
        const pcm16 = downsampleFloatToInt16(input, ctx.sampleRate, 16000)
        this.#pcmChunks.push(pcm16)
        if (!this.#speechDetected && this.#pcmChunks.length > 8) {
          this.#pcmChunks.shift()
        }

        if (isVoiceFrame) {
          this.#speechDurationMs += frameMs
          this.#silenceDurationMs = 0
          if (!this.#speechDetected && this.#speechDurationMs >= 200) {
            this.#speechDetected = true
            this.#callbacks.onStatusDetail("Hearing your prompt…")
          }
        } else if (this.#speechDetected) {
          this.#silenceDurationMs += frameMs
          // Stop hearing automatically as soon as user pauses cleanly after speaking!
          if (this.#silenceDurationMs >= 1350) {
            void this.#completeUtteranceAndExecute()
            return
          }
        }

        // Max single utterance guard (28s)
        if (this.#speechDetected && this.#pcmChunks.length > 420) {
          void this.#completeUtteranceAndExecute()
        }
      }

      const muteGain = ctx.createGain()
      muteGain.gain.value = 0
      source.connect(processor)
      processor.connect(muteGain)
      muteGain.connect(ctx.destination)
    } catch (err) {
      this.#running = false
      this.#setPhase("error", "Microphone unavailable")
      this.#callbacks.onError(
        err instanceof Error ? `Microphone error: ${err.message}` : "Could not access microphone for Live Mode.",
      )
    }
  }

  async #completeUtteranceAndExecute() {
    if (!this.#running || this.#phase !== "listening") return
    const token = ++this.#utteranceToken
    const recordedChunks = this.#pcmChunks.slice()
    // Immediately stop hearing!
    this.#stopCaptureOnly()
    this.#callbacks.onSpectrum(new Array(18).fill(0.12))
    playSiriTone("captured")

    if (recordedChunks.length < 4) {
      void this.#beginListeningTurn(false)
      return
    }

    this.#setPhase("transcribing", "Understanding your prompt…")
    const wavBase64 = encodeInt16ChunksToWavBase64(recordedChunks, 16000)
    const res = await postLiveAudioApi(
      {
        action: "transcribe",
        audioBase64: wavBase64,
        mimeType: "audio/wav",
        model: this.#model,
        translate: this.#model.toLowerCase().includes("translate"),
      },
      16_000,
    )

    if (!this.#running || token !== this.#utteranceToken) return

    if (!res.ok) {
      this.#callbacks.onStatusDetail(String(res.error || "Didn't catch that — listening again…"))
      this.#resumeListenTimer = window.setTimeout(() => {
        this.#resumeListenTimer = undefined
        if (this.#running && token === this.#utteranceToken) void this.#beginListeningTurn(false)
      }, 900)
      return
    }

    const transcript = typeof res.transcript === "string" ? res.transcript.trim() : ""
    if (!transcript) {
      this.#callbacks.onStatusDetail("Listening… speak your prompt")
      void this.#beginListeningTurn(false)
      return
    }

    // Dispatch into Sutradhar Code chat & show micro-streams while mic stays OFF!
    this.#callbacks.onUserTranscript(transcript)
    this.#callbacks.onAiTranscript("")
    this.#setPhase("executing", "Executing in Code chat…")
    this.#callbacks.onDispatchPrompt(transcript)
  }

  async #playGeminiAudio(base64: string, mimeType: string | undefined, token: number): Promise<void> {
    this.#stopPlayback()
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new AudioCtx()
    if (ctx.state === "suspended") await ctx.resume()
    this.#playbackCtx = ctx

    const buffer = await decodeGeminiAudioBuffer(ctx, base64, mimeType)
    if (!buffer || !this.#running || token !== this.#utteranceToken) {
      this.#stopPlayback()
      return
    }

    const src = ctx.createBufferSource()
    src.buffer = buffer

    // Real-time AnalyserNode so the Siri waveform dances directly to Gemini's vocal energy!
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 64
    analyser.smoothingTimeConstant = 0.72
    const freqData = new Uint8Array(analyser.frequencyBinCount)

    src.connect(analyser)
    analyser.connect(ctx.destination)
    this.#playbackSource = src

    this.#speakWaveTimer = window.setInterval(() => {
      if (!this.#running || token !== this.#utteranceToken) return
      analyser.getByteFrequencyData(freqData)
      const bars = Array.from({ length: 18 }, (_, i) => {
        const bin = Math.min(freqData.length - 1, Math.floor((i / 18) * Math.min(20, freqData.length)))
        const norm = (freqData[bin] ?? 0) / 255
        const bell = 1 - Math.abs(i - 8.5) / 11
        return Math.min(1, Math.max(0.14, 0.16 + norm * 0.92 * (0.65 + 0.35 * bell)))
      })
      this.#callbacks.onSpectrum(bars)
    }, 50)

    await new Promise<void>((resolve) => {
      src.onended = () => {
        this.#stopPlayback()
        resolve()
      }
      try {
        src.start(0)
      } catch {
        this.#stopPlayback()
        resolve()
      }
    })
  }

  #stopCaptureOnly() {
    if (this.#captureNode) {
      try {
        this.#captureNode.onaudioprocess = null
        this.#captureNode.disconnect()
      } catch {}
      this.#captureNode = null
    }
    if (this.#micStream) {
      for (const track of this.#micStream.getTracks()) {
        try {
          track.stop()
        } catch {}
      }
      this.#micStream = null
    }
    if (this.#captureCtx) {
      void this.#captureCtx.close().catch(() => undefined)
      this.#captureCtx = null
    }
  }

  #stopPlayback() {
    if (this.#speakWaveTimer !== undefined) {
      window.clearInterval(this.#speakWaveTimer)
      this.#speakWaveTimer = undefined
    }
    if (this.#playbackSource) {
      try {
        this.#playbackSource.onended = null
        this.#playbackSource.stop()
        this.#playbackSource.disconnect()
      } catch {}
      this.#playbackSource = null
    }
    if (this.#playbackCtx) {
      void this.#playbackCtx.close().catch(() => undefined)
      this.#playbackCtx = null
    }
  }
}
