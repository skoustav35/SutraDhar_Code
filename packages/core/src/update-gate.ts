export interface AppUpdateRequiredState {
  readonly required: boolean
  readonly version?: string
}

const UPDATE_GATE_KEY = "__SUTRADHAR_UPDATE_REQUIRED__"

type GlobalWithUpdateGate = typeof globalThis & {
  [UPDATE_GATE_KEY]?: AppUpdateRequiredState
}

export function setAppUpdateRequired(required: boolean, version?: string): void {
  const g = globalThis as GlobalWithUpdateGate
  g[UPDATE_GATE_KEY] = required
    ? { required: true, version: version?.trim() || undefined }
    : { required: false, version: undefined }
}

export function getAppUpdateRequired(): AppUpdateRequiredState {
  const g = globalThis as GlobalWithUpdateGate
  const state = g[UPDATE_GATE_KEY]
  if (state) return state
  const envRequired = process.env.SUTRADHAR_UPDATE_REQUIRED === "true"
  const envVersion = process.env.SUTRADHAR_UPDATE_VERSION?.trim() || undefined
  return envRequired ? { required: true, version: envVersion } : { required: false }
}

export function appUpdateRequiredMessage(version?: string): string {
  const target = version?.trim()
  return target
    ? `Sutradhar Code v${target} update is available. Install the update from the top bar before making API calls.`
    : "An update is required for Sutradhar Code. Install the update from the top bar before making API calls."
}
