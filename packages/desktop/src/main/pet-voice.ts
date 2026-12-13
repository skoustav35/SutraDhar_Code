import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { createInterface } from "node:readline"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { app } from "electron"
import { write as writeLog } from "./logging"

const root = dirname(fileURLToPath(import.meta.url))

function voiceHelperPath() {
  return app.isPackaged
    ? join(process.resourcesPath, "computer-use", "windows-voice-helper.ps1")
    : join(root, "../../resources/computer-use/windows-voice-helper.ps1")
}

export type PetVoiceProfile = {
  preferredVoices: string
  gender: "Female" | "Male"
  pitch: string
  rate: number
}

// Tailored expressive OneCore/Neural SSML voice persona for each of the 10 hand-drawn pets
export const PET_VOICE_PROFILES: Record<string, PetVoiceProfile> = {
  kitsune: { preferredVoices: "Aria,Ava,Heera,Zira", gender: "Female", pitch: "+5%", rate: 1.05 },
  fukuro: { preferredVoices: "Guy,Andrew,Mark,David", gender: "Male", pitch: "-6%", rate: 0.98 },
  neko: { preferredVoices: "Jenny,Emma,Zira,Heera", gender: "Female", pitch: "+2%", rate: 1.02 },
  shiba: { preferredVoices: "Christopher,Ravi,Mark", gender: "Male", pitch: "+4%", rate: 1.07 },
  tanuki: { preferredVoices: "Brian,Mark,Ravi,David", gender: "Male", pitch: "-2%", rate: 1.02 },
  usagi: { preferredVoices: "Ana,Sonia,Heera,Zira", gender: "Female", pitch: "+9%", rate: 1.03 },
  tatsu: { preferredVoices: "Steffan,Ravi,Mark", gender: "Male", pitch: "+1%", rate: 1.05 },
  kame: { preferredVoices: "Roger,David,Mark", gender: "Male", pitch: "-10%", rate: 0.94 },
  kotori: { preferredVoices: "Natasha,Ana,Zira,Heera", gender: "Female", pitch: "+11%", rate: 1.08 },
  kodama: { preferredVoices: "Sonia,Aria,Heera,Zira", gender: "Female", pitch: "+6%", rate: 1.01 },
}

export type PetVoiceEvent =
  | { event: "listening"; active: boolean; recognizer?: string }
  | { event: "audio_level"; level: number }
  | { event: "interim"; text: string }
  | { event: "final"; text: string; confidence?: number }
  | { event: "error"; message: string }

type HelperResponse = {
  id: string
  ok: boolean
  data?: Record<string, unknown>
  error?: string
}

type Pending = {
  resolve: (value: HelperResponse) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

export class PetVoiceService {
  #child: ChildProcessWithoutNullStreams | undefined
  #pending = new Map<string, Pending>()
  #lineReader: ReturnType<typeof createInterface> | undefined
  #startPromise: Promise<void> | undefined
  #listeners = new Set<(ev: PetVoiceEvent) => void>()

  onEvent(cb: (ev: PetVoiceEvent) => void) {
    this.#listeners.add(cb)
    return () => {
      this.#listeners.delete(cb)
    }
  }

  #emit(ev: PetVoiceEvent) {
    for (const cb of this.#listeners) {
      try {
        cb(ev)
      } catch {}
    }
  }

  async start() {
    if (process.platform !== "win32") return
    if (this.#child && !this.#child.killed) return
    if (this.#startPromise) return this.#startPromise

    this.#startPromise = new Promise<void>((resolve, reject) => {
      const child = spawn(
        process.env.SystemRoot
          ? `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
          : "powershell.exe",
        ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-STA", "-File", voiceHelperPath()],
        { stdio: ["pipe", "pipe", "pipe"], windowsHide: true },
      )

      this.#child = child
      this.#lineReader = createInterface({ input: child.stdout })
      this.#lineReader.on("line", (line) => this.#handleLine(line))
      child.stderr.on("data", (chunk) => {
        writeLog("pet-voice", "windows voice helper stderr", { text: chunk.toString() }, "warn")
      })
      child.once("error", (error) => {
        this.#failAll(error instanceof Error ? error : new Error(String(error)))
        reject(error)
      })
      child.once("exit", (code, signal) => {
        const error = new Error(`Windows voice helper exited (code=${code ?? "null"}, signal=${signal ?? "null"})`)
        this.#failAll(error)
        this.#child = undefined
        this.#lineReader?.close()
        this.#lineReader = undefined
        this.#emit({ event: "listening", active: false })
      })

      void this.request("health", {}, 12_000).then((res) => {
        if (!res.ok) reject(new Error(res.error ?? "Voice helper health check failed"))
        else resolve()
      }, reject)
    }).finally(() => {
      this.#startPromise = undefined
    })

    return this.#startPromise
  }

  async stop() {
    const child = this.#child
    this.#child = undefined
    this.#lineReader?.close()
    this.#lineReader = undefined
    if (!child) return
    this.#failAll(new Error("PetVoiceService stopped"))
    try {
      child.stdin.end()
    } catch {}
    if (!child.killed) child.kill()
  }

  async health() {
    if (process.platform !== "win32") return { ready: false, sttReady: false, voices: [] }
    const res = await this.request("health", {}, 10_000)
    return res.data ?? { ready: false, sttReady: false, voices: [] }
  }

  async synthesize(input: { text: string; designId?: string; rate?: number; voiceName?: string }) {
    if (process.platform !== "win32") {
      return { ok: false, error: "Native WinRT voice synthesis is available on Windows" }
    }
    const profile = PET_VOICE_PROFILES[input.designId ?? "kitsune"] ?? PET_VOICE_PROFILES.kitsune!
    const clampedRate = Math.max(0.75, Math.min(1.45, input.rate || profile.rate))
    const preferredVoices = input.voiceName?.trim()
      ? `${input.voiceName.trim()},${profile.preferredVoices}`
      : profile.preferredVoices

    const res = await this.request(
      "speak_wav",
      {
        text: input.text,
        preferredVoices,
        gender: profile.gender,
        pitch: profile.pitch,
        rate: clampedRate.toFixed(2),
      },
      15_000,
    )
    if (!res.ok || !res.data) {
      return { ok: false, error: res.error ?? "Voice synthesis failed" }
    }
    return { ok: true, ...res.data }
  }

  async startListening() {
    if (process.platform !== "win32") {
      return { ok: false, error: "Native local speech recognition is currently supported on Windows" }
    }
    const res = await this.request("listen_start", {}, 12_000)
    if (!res.ok) return { ok: false, error: res.error ?? "Failed to start local voice recognition" }
    return { ok: true, ...(res.data ?? {}) }
  }

  async stopListening() {
    if (process.platform !== "win32" || !this.#child) return { ok: true, listening: false }
    const res = await this.request("listen_stop", {}, 5_000).catch(() => ({ ok: true, data: { listening: false } }))
    return { ok: true, ...(res.data ?? { listening: false }) }
  }

  async request(command: string, payload: Record<string, unknown>, timeoutMs = 15_000): Promise<HelperResponse> {
    if (!this.#child || this.#child.killed) {
      await this.start()
    }
    const child = this.#child
    if (!child || child.killed || !child.stdin.writable) {
      throw new Error("Windows voice helper is unavailable")
    }
    const id = `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
    const promise = new Promise<HelperResponse>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new Error(`Voice helper timed out on '${command}'`))
      }, timeoutMs)
      this.#pending.set(id, { resolve, reject, timer })
    })
    child.stdin.write(`${JSON.stringify({ id, command, ...payload })}\n`)
    return promise
  }

  #handleLine(line: string) {
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(line) as Record<string, unknown>
    } catch {
      return
    }
    if (typeof parsed.id === "string" && this.#pending.has(parsed.id)) {
      const pending = this.#pending.get(parsed.id)!
      clearTimeout(pending.timer)
      this.#pending.delete(parsed.id)
      pending.resolve(parsed as unknown as HelperResponse)
      return
    }
    if (typeof parsed.event === "string") {
      this.#emit(parsed as unknown as PetVoiceEvent)
    }
  }

  #failAll(error: Error) {
    for (const p of this.#pending.values()) {
      clearTimeout(p.timer)
      p.reject(error)
    }
    this.#pending.clear()
  }
}
