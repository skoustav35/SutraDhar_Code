import type { UpdaterState } from "@sutradhar/app/updater"

export type { UpdaterState } from "@sutradhar/app/updater"

export type UpdaterReadyRecord = { version: string }

export type UpdaterCheckOptions = {
  force?: boolean
}

export type UpdaterBackend = {
  checkForUpdates(
    options?: UpdaterCheckOptions,
  ): Promise<{ isUpdateAvailable?: boolean; updateInfo?: { version?: string } } | null | undefined>
  downloadUpdate(onProgress?: (percent?: number) => void, options?: UpdaterCheckOptions): Promise<unknown>
  /**
   * Return `true` when the installer/app exit was successfully initiated so state
   * stays in `installing` until exit; return `false` or `void` when the app kept running.
   */
  quitAndInstall(): boolean | void | Promise<boolean | void>
}

type UpdaterPersistence = {
  get(): UpdaterReadyRecord | undefined | Promise<UpdaterReadyRecord | undefined>
  set(value: UpdaterReadyRecord): void | Promise<void>
  clear(): void | Promise<void>
}

export function createUpdaterController(input: {
  enabled: boolean
  currentVersion: string
  backend: UpdaterBackend
  persistence: UpdaterPersistence
  stop: () => Promise<void>
  log?: (message: string, data?: object) => void
}) {
  let state: UpdaterState = input.enabled ? { status: "idle" } : { status: "disabled" }
  let pending: Promise<UpdaterState> | undefined
  const listeners = new Set<(state: UpdaterState) => void>()

  const transition = (next: UpdaterState) => {
    input.log?.("updater state changed", { from: state.status, to: next.status })
    state = next
    listeners.forEach((listener) => listener(state))
    return state
  }

  const check = (options?: UpdaterCheckOptions) => {
    if (!input.enabled) return Promise.resolve(state)
    if (!options?.force && state.status === "ready") return Promise.resolve(state)
    if (pending) return pending

    pending = (async () => {
      transition({ status: "checking" })
      const result = await input.backend.checkForUpdates(options)
      const version = result?.updateInfo?.version
      if (!result?.isUpdateAvailable || !version || version === input.currentVersion) {
        await input.persistence.clear()
        return transition({ status: "up-to-date" })
      }

      transition({ status: "downloading", version })
      await input.backend.downloadUpdate((percent) => {
        if (state.status === "downloading" && state.version === version && state.percent !== percent) {
          transition({ status: "downloading", version, percent })
        }
      }, options)
      await input.persistence.set({ version })
      return transition({ status: "ready", version })
    })()
      .catch((error) =>
        transition({ status: "error", message: error instanceof Error ? error.message : String(error) }),
      )
      .finally(() => {
        pending = undefined
      })
    return pending
  }

  return {
    getState: () => state,
    subscribe(listener: (state: UpdaterState) => void) {
      listeners.add(listener)
      listener(state)
      return () => listeners.delete(listener)
    },
    async start() {
      const ready = await input.persistence.get()
      if (ready?.version === input.currentVersion) await input.persistence.clear()
      return check()
    },
    check,
    async install() {
      if (state.status === "downloading" && pending) {
        await pending
      }
      if (state.status !== "ready") throw new Error("Update is not ready to install")
      const version = state.version
      transition({ status: "installing", version })
      await input
        .stop()
        .then(async () => {
          const exiting = await input.backend.quitAndInstall()
          if (exiting !== true) {
            transition({ status: "ready", version })
          }
        })
        .catch((error) => {
          transition({ status: "ready", version })
          throw error
        })
    },
  }
}

export type UpdaterController = ReturnType<typeof createUpdaterController>
