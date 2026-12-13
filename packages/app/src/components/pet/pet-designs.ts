export type PetDesignId =
  | "kitsune"
  | "fukuro"
  | "neko"
  | "shiba"
  | "tanuki"
  | "usagi"
  | "tatsu"
  | "kame"
  | "kotori"
  | "kodama"

export type PetMood =
  | "idle"
  | "thinking"
  | "speaking"
  | "listening"
  | "computer_use"
  | "happy"
  | "paused"
  | "sleeping"

export type PetSize = "compact" | "normal" | "large"
export type PetAnchor = "top-center" | "top-right" | "top-left" | "bottom-right" | "bottom-left"

export interface GeminiLiveModelOption {
  readonly id: string
  readonly name: string
  readonly mode: "live_agent" | "live_translate" | "live_thinking" | "live_transcribe" | "live_audio"
  readonly description: string
  readonly recommended?: boolean
}

export const DEFAULT_GEMINI_LIVE_MODELS: readonly GeminiLiveModelOption[] = [
  {
    id: "models/gemini-4-live",
    name: "Gemini 4 Live",
    mode: "live_agent",
    description: "Flagship real-time voice + screen vision + live computer control",
    recommended: true,
  },
  {
    id: "models/gemini-4-live-translate",
    name: "Gemini 4 Live Translate",
    mode: "live_translate",
    description: "Real-time bidirectional speech translation & multilingual voice",
  },
  {
    id: "models/gemini-3.8-live",
    name: "Gemini 3.8 Live",
    mode: "live_agent",
    description: "Ultra-fast low-latency live voice & screen assistant",
  },
  {
    id: "models/gemini-3.8-live-extended-thinking",
    name: "Gemini 3.8 Live Thinking",
    mode: "live_thinking",
    description: "Deep reasoning live co-pilot for coding & multi-step control",
  },
  {
    id: "models/gemini-3.5-transcribe-live",
    name: "Gemini 3.5 Transcribe Live",
    mode: "live_transcribe",
    description: "Real-time speech transcription & hands-free voice dictation",
  },
  {
    id: "models/gemini-2.5-flash-native-audio-latest",
    name: "Gemini 2.5 Native Audio",
    mode: "live_audio",
    description: "Fast fallback native audio live model",
  },
]

export interface PetDesignSpec {
  readonly id: PetDesignId
  readonly defaultName: string
  readonly species: string
  readonly styleLabel: string
  readonly tagline: string
  readonly accent: string
  readonly washPrimary: string
  readonly washSecondary: string
  readonly paperTint: string
  readonly ink: string
  readonly blush: string
  readonly defaultPitch: number
  readonly defaultRate: number
}

export interface PetConfig {
  readonly designId: PetDesignId
  readonly customName: string
  readonly size: PetSize
  readonly anchor: PetAnchor
  readonly opacity: number
  readonly expanded: boolean
  readonly liveMode?: boolean
  readonly liveModel?: string
  readonly liveVoice?: string
  readonly liveScreenVision?: boolean
  readonly alwaysOnTop: boolean
  readonly hideFromScreenshots: boolean
  readonly autoOpenOnComputerUse: boolean
  readonly voiceOutputEnabled: boolean
  readonly voiceAutoSend: boolean
  readonly voiceRate: number
  readonly voiceURI: string
  readonly theme: "paper" | "ink" | "auto"
}

export interface PetPlanSummary {
  readonly goal: string
  readonly currentStepIndex: number
  readonly totalSteps: number
  readonly currentIntent?: string
  readonly expectedOutcome?: string
  readonly status?: "active" | "completed" | "paused"
}

export interface GeminiVoiceOption {
  readonly id: string
  readonly label: string
  readonly vibe: string
}

export const GEMINI_ADVANCED_VOICES: readonly GeminiVoiceOption[] = [
  { id: "Aoede", label: "Aoede", vibe: "Warm · Breezy Studio" },
  { id: "Kore", label: "Kore", vibe: "Crisp · Clear Pro" },
  { id: "Zephyr", label: "Zephyr", vibe: "Bright · Natural" },
  { id: "Puck", label: "Puck", vibe: "Upbeat · Energetic" },
  { id: "Fenrir", label: "Fenrir", vibe: "Deep · Confident" },
  { id: "Charon", label: "Charon", vibe: "Calm · Informative" },
  { id: "Leda", label: "Leda", vibe: "Soft · Youthful" },
  { id: "Orus", label: "Orus", vibe: "Steady · Focused" },
] as const

export interface PetLiveFeed {
  readonly status: "idle" | "thinking" | "streaming" | "tool" | "computer_use" | "completed" | "error" | "paused"
  readonly messageID?: string
  readonly sessionID?: string
  readonly sessionTitle?: string
  readonly modelName?: string
  readonly lastUserPrompt?: string
  readonly thinkingText?: string
  readonly activeTool?: string
  readonly activeToolTitle?: string
  readonly recentTools?: readonly string[]
  readonly responseText?: string
  readonly errorText?: string
  readonly targetPoint?: { readonly x: number; readonly y: number }
  readonly computerUse?: {
    readonly active: boolean
    readonly paused: boolean
    readonly pauseReason?: string
    readonly latestAction?: string
    readonly latestSummary?: string
    readonly plan?: PetPlanSummary | null
  }
  readonly updatedAt: number
}

export const DEFAULT_PET_CONFIG: PetConfig = {
  designId: "kitsune",
  customName: "Sutradhar",
  size: "compact",
  anchor: "top-center",
  opacity: 0.98,
  expanded: false,
  liveMode: false,
  liveModel: "models/gemini-4-live",
  liveVoice: "Aoede",
  liveScreenVision: true,
  alwaysOnTop: true,
  hideFromScreenshots: true,
  autoOpenOnComputerUse: true,
  voiceOutputEnabled: true,
  voiceAutoSend: true,
  voiceRate: 1.04,
  voiceURI: "",
  theme: "ink",
}

export const DEFAULT_PET_FEED: PetLiveFeed = {
  status: "idle",
  responseText: "Ready at the top of your screen. Tap Live Mode to speak hands-free with Gemini 4 Live, or type any prompt.",
  updatedAt: 0,
}

export const PET_DESIGNS: readonly PetDesignSpec[] = [
  {
    id: "kitsune",
    defaultName: "Kiko",
    species: "Calligraphy Brush Fox",
    styleLabel: "Sumi & Terracotta Wash",
    tagline: "Quick-witted studio fox with a calligraphy-dipped tail that swishes as tokens stream.",
    accent: "#d95d39",
    washPrimary: "#f59e6c",
    washSecondary: "#fdebd2",
    paperTint: "#fffaf2",
    ink: "#2b211b",
    blush: "#f48c72",
    defaultPitch: 1.08,
    defaultRate: 1.05,
  },
  {
    id: "fukuro",
    defaultName: "Mori",
    species: "Scholar Barn Owl",
    styleLabel: "Sepia & Moss Marginalia",
    tagline: "Perceptive night scholar who slips on tiny brass spectacles whenever Computer Use runs.",
    accent: "#5f7a52",
    washPrimary: "#b7c4a1",
    washSecondary: "#f3ead8",
    paperTint: "#fcfaf3",
    ink: "#26251f",
    blush: "#e5988b",
    defaultPitch: 0.94,
    defaultRate: 1.0,
  },
  {
    id: "neko",
    defaultName: "Sumi",
    species: "Atelier Calico Cat",
    styleLabel: "Charcoal Ink & Apricot",
    tagline: "Cozy desk-corner calico with fountain-pen whiskers and an unbothered purr.",
    accent: "#b45309",
    washPrimary: "#f6bd78",
    washSecondary: "#f6efe4",
    paperTint: "#fffbf5",
    ink: "#1f242d",
    blush: "#f29b9b",
    defaultPitch: 1.12,
    defaultRate: 1.04,
  },
  {
    id: "shiba",
    defaultName: "Mochi",
    species: "Sketchbook Shiba Pup",
    styleLabel: "Toasted Honey & Cobalt",
    tagline: "Loyal toasted-sesame pup in a cobalt kerchief whose donut tail wags on every success.",
    accent: "#2563eb",
    washPrimary: "#eab676",
    washSecondary: "#fbf1df",
    paperTint: "#fffaf3",
    ink: "#27211c",
    blush: "#f59384",
    defaultPitch: 1.05,
    defaultRate: 1.08,
  },
  {
    id: "tanuki",
    defaultName: "Poko",
    species: "Lotus-Leaf Tanuki",
    styleLabel: "Chestnut & Matcha Sketch",
    tagline: "Playful woodland shapeshifter balancing a hand-inked lotus leaf crown.",
    accent: "#3f7d4c",
    washPrimary: "#b9926b",
    washSecondary: "#e6eedf",
    paperTint: "#f9fbf6",
    ink: "#25201b",
    blush: "#e88d7d",
    defaultPitch: 0.98,
    defaultRate: 1.03,
  },
  {
    id: "usagi",
    defaultName: "Yuki",
    species: "Moon-Ink Lop Bunny",
    styleLabel: "Cotton Paper & Sakura",
    tagline: "Gentle velvet-eared bunny whose long cross-hatched ears perk up when listening to your voice.",
    accent: "#db5a7b",
    washPrimary: "#f9d5de",
    washSecondary: "#fff7f9",
    paperTint: "#fff9fb",
    ink: "#2d2228",
    blush: "#f47296",
    defaultPitch: 1.18,
    defaultRate: 1.03,
  },
  {
    id: "tatsu",
    defaultName: "Sora",
    species: "Paper-Cloud Pocket Dragon",
    styleLabel: "Indigo Ink & Celadon",
    tagline: "Miniature sky-scroll dragon drifting on sketched clouds with warm spark-puffs during actions.",
    accent: "#1d4ed8",
    washPrimary: "#7dd3c8",
    washSecondary: "#dbeafe",
    paperTint: "#f6faff",
    ink: "#1b2638",
    blush: "#fb923c",
    defaultPitch: 1.02,
    defaultRate: 1.06,
  },
  {
    id: "kame",
    defaultName: "Zen",
    species: "Bonsai Moss Terrapin",
    styleLabel: "Olive Ochre Crosshatch",
    tagline: "Steady garden terrapin carrying a swaying two-leaf sprout on a hand-hatched shell.",
    accent: "#4d7c0f",
    washPrimary: "#a3b87c",
    washSecondary: "#efe9d3",
    paperTint: "#fafaf2",
    ink: "#23281e",
    blush: "#e9967a",
    defaultPitch: 0.88,
    defaultRate: 0.97,
  },
  {
    id: "kotori",
    defaultName: "Pip",
    species: "Origami-Wing Songbird",
    styleLabel: "Cerulean & Marigold Gouache",
    tagline: "Plump studio songbird who chirps inked musical notes whenever reading answers aloud.",
    accent: "#0284c7",
    washPrimary: "#7cc4f8",
    washSecondary: "#fde68a",
    paperTint: "#f7fbff",
    ink: "#1c2833",
    blush: "#fb7185",
    defaultPitch: 1.22,
    defaultRate: 1.08,
  },
  {
    id: "kodama",
    defaultName: "Luma",
    species: "Lantern Ink Sprite",
    styleLabel: "Warm Vellum & Amber Gold",
    tagline: "Luminous parchment spirit carrying a tiny glowing lantern to light multi-step workflows.",
    accent: "#d97706",
    washPrimary: "#fde68a",
    washSecondary: "#fef9e7",
    paperTint: "#fffdf5",
    ink: "#292218",
    blush: "#f59e0b",
    defaultPitch: 1.14,
    defaultRate: 1.02,
  },
] as const

export function getPetDesign(id?: string): PetDesignSpec {
  return PET_DESIGNS.find((item) => item.id === id) ?? PET_DESIGNS[0]!
}

export function resolvePetDisplayName(config: Pick<PetConfig, "designId" | "customName">): string {
  const custom = config.customName?.trim()
  if (custom) return custom
  return getPetDesign(config.designId).defaultName
}

export function derivePetMood(feed: PetLiveFeed, speaking: boolean, listening: boolean): PetMood {
  if (listening) return "listening"
  if (speaking) return "speaking"
  if (feed.status === "paused" || feed.computerUse?.paused) return "paused"
  if (feed.status === "computer_use" || feed.computerUse?.active) return "computer_use"
  if (feed.status === "thinking" || feed.status === "tool") return "thinking"
  if (feed.status === "streaming") return "speaking"
  if (feed.status === "completed") return "happy"
  return "idle"
}
