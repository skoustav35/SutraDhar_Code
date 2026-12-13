function getHeaderValue(headers: Record<string, string | string[]>, targetKey: string): string {
  const lower = targetKey.toLowerCase()
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() !== lower) continue
    if (Array.isArray(val)) return String(val[0] ?? "")
    return String(val ?? "")
  }
  return ""
}

function deleteHeader(headers: Record<string, string | string[]>, targetKey: string) {
  const lower = targetKey.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) {
      delete headers[key]
    }
  }
}

function setHeader(headers: Record<string, string | string[]>, targetKey: string, value: string, asArray: boolean) {
  deleteHeader(headers, targetKey)
  headers[targetKey] = asArray ? [value] : value
}

function isAdviverseUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()
    if (host === "adviverse.com" || host.endsWith(".adviverse.com")) return parsed
  } catch {
    // Ignore invalid URLs
  }
  return null
}

function isLocalOrCustomOrigin(value: string): boolean {
  const trimmed = value.trim().toLowerCase()
  if (!trimmed) return false
  return (
    trimmed.startsWith("oc://") ||
    trimmed.startsWith("file://") ||
    trimmed.startsWith("app://") ||
    trimmed.startsWith("http://localhost") ||
    trimmed.startsWith("http://127.0.0.1") ||
    trimmed === "null"
  )
}

function resolvePageOrigin(parsed: URL): string {
  const rawPage = parsed.searchParams.get("page")?.trim()
  if (!rawPage) return ""
  try {
    const pageUrl = new URL(rawPage)
    if (pageUrl.protocol === "https:" || pageUrl.protocol === "http:") {
      return pageUrl.origin
    }
  } catch {
    // Ignore malformed page parameter
  }
  return ""
}

/**
 * Normalizes Electron renderer Origin/Referer headers on outgoing Adviverse requests so
 * packaged `oc://renderer` builds never fail AdServer `origin_mismatch` checks while still
 * sending the verified `appDomain` origin for web-mode fallback placements.
 */
export function applyAdviverseRequestHeaders(
  url: string,
  requestHeaders: Record<string, string | string[]>,
): boolean {
  const parsed = isAdviverseUrl(url)
  if (!parsed) return false

  const useArray = Object.values(requestHeaders).some((value) => Array.isArray(value))
  const currentOrigin = getHeaderValue(requestHeaders, "Origin")
  const currentReferer = getHeaderValue(requestHeaders, "Referer")
  const pageOrigin = resolvePageOrigin(parsed)

  if (pageOrigin) {
    if (!currentOrigin || isLocalOrCustomOrigin(currentOrigin) || currentOrigin !== pageOrigin) {
      setHeader(requestHeaders, "Origin", pageOrigin, useArray)
    }
    if (!currentReferer || isLocalOrCustomOrigin(currentReferer) || !currentReferer.startsWith(pageOrigin)) {
      setHeader(requestHeaders, "Referer", `${pageOrigin}/`, useArray)
    }
    return true
  }

  if (isLocalOrCustomOrigin(currentOrigin)) {
    deleteHeader(requestHeaders, "Origin")
  }
  if (isLocalOrCustomOrigin(currentReferer)) {
    deleteHeader(requestHeaders, "Referer")
  }
  return true
}

export function applyAdviverseResponseHeaders(
  url: string,
  responseHeaders: Record<string, string | string[]>,
): boolean {
  if (!isAdviverseUrl(url)) return false
  setHeader(responseHeaders, "Access-Control-Allow-Origin", "*", true)
  setHeader(responseHeaders, "Access-Control-Allow-Headers", "*", true)
  setHeader(responseHeaders, "Access-Control-Allow-Methods", "GET, POST, OPTIONS", true)
  return true
}
