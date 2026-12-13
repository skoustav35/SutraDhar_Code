import crypto from "node:crypto"

/**
 * Official Sutradhar Desktop / CLI cryptographic client attestation.
 * Produces per-request HMAC-SHA256 headers bound to (client | timestamp | nonce | method | pathname | sha256(body) | uid).
 * Matches `sutradhar-admin/lib/security.ts` -> `verifyOfficialClientAttestation`.
 */
const ATTESTATION_KEY_PARTS = [
  "sutra",
  "dhar_att",
  "est_v2_",
  "9f4c2a7e",
  "1b8d60e3",
  "c5a17f92",
]

function resolveAttestationSecret(): string {
  return (process.env.SUTRADHAR_ATTESTATION_SECRET || ATTESTATION_KEY_PARTS.join("")).trim()
}

export function extractUidFromFirebaseJwt(idToken?: string | null): string {
  if (!idToken || typeof idToken !== "string") return ""
  const parts = idToken.trim().split(".")
  if (parts.length !== 3 || !parts[1]) return ""
  try {
    const padded = parts[1].replace(/-/g, "+").replace(/_/g, "/")
    const json = JSON.parse(Buffer.from(padded, "base64").toString("utf8")) as Record<string, unknown>
    const uid = json.user_id || json.sub
    return typeof uid === "string" ? uid.trim() : ""
  } catch {
    return ""
  }
}

async function computeBodySha256Hex(body: BodyInit | null | undefined): Promise<string> {
  const hash = crypto.createHash("sha256")
  if (!body) return hash.digest("hex")
  if (typeof body === "string") {
    if (body.length > 0) hash.update(body, "utf8")
    return hash.digest("hex")
  }
  if (body instanceof ArrayBuffer) {
    hash.update(Buffer.from(body))
    return hash.digest("hex")
  }
  if (ArrayBuffer.isView(body)) {
    hash.update(Buffer.from(body.buffer, body.byteOffset, body.byteLength))
    return hash.digest("hex")
  }
  if (typeof Blob !== "undefined" && body instanceof Blob) {
    const ab = await body.arrayBuffer()
    hash.update(Buffer.from(ab))
    return hash.digest("hex")
  }
  if (body instanceof URLSearchParams) {
    hash.update(body.toString(), "utf8")
    return hash.digest("hex")
  }
  return hash.digest("hex")
}

export async function buildSutradharAttestationHeaders(input: {
  client?: "sutradhar-desktop/1" | "sutradhar-cli/1" | "sutradhar-live-dock/1" | "sutradhar-portal/1"
  method: string
  url: string
  body?: BodyInit | null
  uid: string
}): Promise<Record<string, string>> {
  const client = input.client || "sutradhar-desktop/1"
  const timestamp = String(Date.now())
  const nonce = crypto.randomBytes(16).toString("hex")
  const method = input.method.toUpperCase()
  let pathname = "/"
  try {
    pathname = new URL(input.url).pathname
  } catch {
    pathname = input.url.split("?")[0] || "/"
  }
  const bodySha256 = await computeBodySha256Hex(input.body)
  const payload = [client, timestamp, nonce, method, pathname, bodySha256, input.uid].join("|")
  const signature = crypto.createHmac("sha256", resolveAttestationSecret()).update(payload).digest("hex")

  return {
    "X-Sutradhar-Client": client,
    "X-Sutradhar-Timestamp": timestamp,
    "X-Sutradhar-Nonce": nonce,
    "X-Sutradhar-Signature": signature,
  }
}
