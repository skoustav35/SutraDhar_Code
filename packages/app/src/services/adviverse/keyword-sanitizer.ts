/**
 * On-device privacy boundary for Adviverse contextual matching (@adviverse/ai compatible).
 *
 * Strips code blocks, local file paths, env assignments, credential tokens, URLs, and emails
 * BEFORE topic keyword scoring so proprietary source code and secrets never leave the device.
 */

export interface ChatTurnText {
  readonly role?: string
  readonly content: string
}

export interface KeywordExtractorOptions {
  /** Number of recent turns to inspect (default 4). */
  readonly turns?: number
  /** Maximum topic keywords returned (default 6). */
  readonly max?: number
}

const STOP_WORDS = new Set(
  (
    "a about above after again against all also am an and any are aren as at be because been before being below " +
    "between both but by can cannot could did didn do does doesn doing don down during each few for from further " +
    "get got had has have having he her here hers herself him himself his how however i if in into is isn it its " +
    "itself just let lets like me more most much must my myself no nor not now of off on once only or other ought " +
    "our ours ourselves out over own same she should so some such than that the their theirs them themselves then " +
    "there these they this those through to too under until up upon us very was we were what when where which while " +
    "who whom why will with would you your yours yourself yourselves yes yeah ok okay sure thanks thank please " +
    "hello hi hey help want need know think make made use using used way thing things something anything really " +
    "actually maybe good great best better well one two three also even still many lot lots tell show give explain " +
    "example examples question answer try trying look looking find going go come take see say said able sorry kind " +
    "sort pretty quite though since via etc http https www com org net html " +
    // Code/CLI boilerplate words that leak no helpful topic value
    "const let var function class interface type enum import export default return async await true false null " +
    "undefined void string number boolean object array console log error warn info debug src app index main " +
    "file files line lines folder path code fix bug issue change update create add remove delete check run build " +
    "test tests sutradhar"
  ).split(/\s+/),
)

const FENCED_CODE_RE = /```[\s\S]*?```|~~~[\s\S]*?~~~/g
const INLINE_SENSITIVE_CODE_RE = /`[^`\n]*(?:[\\/=:;{}()<>]|::|->|\$\{)[^`\n]*`/g
const URL_RE = /\b(?:https?|wss?|file|oc|sutradhar):\/\/\S+|\bwww\.\S+/gi
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const WIN_PATH_RE = /\b[A-Za-z]:\\(?:[^\s"'`<>|*?]+\\?)+/g
const UNIX_PATH_RE = /(?:^|[\s("'`])(?:\.\.?\/|\/(?:Users|home|etc|var|opt|usr|tmp|src|app|packages|lib)\b)[^\s"'`<>)]*/g
const ENV_ASSIGN_RE = /\b[A-Z][A-Z0-9_]{1,40}\s*[:=]\s*["']?[^\s"']{1,256}["']?/g
const SECRET_PREFIX_RE =
  /\b(?:sk|pk|rk|wk|ts|ak|tk|ghp|gho|ghu|ghs|ghr|xoxb|xoxp|xoxa|xoxr|xapp|AIza|ya29|eyJ|glpat|npm|pypi)[-_A-Za-z0-9.=]{4,}\b/g
const BEARER_RE = /\b(?:Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}/gi
const UUID_HEX_RE = /\b(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,})\b/gi
const JSON_KV_RE = /"[^"\n]{1,40}"\s*:\s*"[^"\n]{1,200}"/g

export function redactSensitiveChatText(raw: string): string {
  if (!raw || typeof raw !== "string") return ""
  return raw
    .replace(FENCED_CODE_RE, " ")
    .replace(INLINE_SENSITIVE_CODE_RE, " ")
    .replace(URL_RE, " ")
    .replace(EMAIL_RE, " ")
    .replace(WIN_PATH_RE, " ")
    .replace(UNIX_PATH_RE, " ")
    .replace(ENV_ASSIGN_RE, " ")
    .replace(SECRET_PREFIX_RE, " ")
    .replace(BEARER_RE, " ")
    .replace(UUID_HEX_RE, " ")
    .replace(JSON_KV_RE, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function messageText(entry: ChatTurnText | string): string {
  if (typeof entry === "string") return entry
  return typeof entry?.content === "string" ? entry.content : ""
}

export function extractSanitizedKeywords(
  messages: ReadonlyArray<ChatTurnText | string>,
  opts: KeywordExtractorOptions = {},
): string[] {
  const turns = Math.max(1, opts.turns ?? 4)
  const max = Math.max(0, opts.max ?? 6)
  if (!messages.length || max === 0) return []

  const recent = messages.slice(-turns)
  const scores = new Map<string, number>()
  const firstSeen = new Map<string, number>()
  let order = 0

  recent.forEach((entry, idx) => {
    const cleaned = redactSensitiveChatText(messageText(entry)).toLowerCase()
    if (!cleaned) return
    const weight = 1 + idx / recent.length
    for (const token of cleaned.split(/[^a-z0-9]+/)) {
      if (token.length < 3 || token.length > 22) continue
      if (STOP_WORDS.has(token)) continue
      if (/^\d+$/.test(token)) continue
      if (/\d/.test(token) && /[a-z]/.test(token) && token.length > 8) continue
      if (/^(?:0x)?[0-9a-f]{6,}$/.test(token)) continue
      scores.set(token, (scores.get(token) ?? 0) + weight)
      if (!firstSeen.has(token)) firstSeen.set(token, order++)
    }
  })

  return [...scores.keys()]
    .sort((a, b) => (scores.get(b) ?? 0) - (scores.get(a) ?? 0) || (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0))
    .slice(0, max)
}
