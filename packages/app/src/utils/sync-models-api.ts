import { useQueryClient } from "@tanstack/solid-query"
import { createSignal } from "solid-js"
import { useLayout } from "@/context/layout"
import { usePlatform } from "@/context/platform"
import { useServer } from "@/context/server"
import { useServerSDK } from "@/context/server-sdk"
import { useServerSync } from "@/context/server-sync"
import { isAppUpdateRequired } from "@/updater"
import { sanitizePublicErrorMessage } from "@/utils/server-errors"
import { showToast } from "@/utils/toast"

export interface SyncCatalogResult {
  readonly ok: boolean
  readonly providerName: string
  readonly apiKeyConfigured: boolean
  readonly modelCount: number
  readonly models: ReadonlyArray<{ id: string; name: string; tier: string; sortOrder: number }>
  readonly syncedAt: number
}

export type SyncCatalogPhase = "idle" | "syncing" | "success" | "warn" | "error"

const [syncPhase, setSyncPhase] = createSignal<SyncCatalogPhase>("idle")
const [lastSyncResult, setLastSyncResult] = createSignal<SyncCatalogResult | undefined>(undefined)

let resetTimer: ReturnType<typeof setTimeout> | undefined

function scheduleIdleReset(delayMs = 2400) {
  if (resetTimer) clearTimeout(resetTimer)
  resetTimer = setTimeout(() => {
    if (syncPhase() !== "syncing") {
      setSyncPhase("idle")
    }
  }, delayMs)
}

export function useSyncModelsAndApi() {
  const server = useServer()
  const serverSDK = useServerSDK()
  const serverSync = useServerSync()
  const layout = useLayout()
  const platform = usePlatform()
  const queryClient = useQueryClient()

  const sync = async (opts?: { silent?: boolean }): Promise<SyncCatalogResult | undefined> => {
    const updaterState = platform.updater?.state()
    if (isAppUpdateRequired(updaterState)) {
      setSyncPhase("warn")
      if (!opts?.silent) {
        const version = updaterState && "version" in updaterState ? updaterState.version : undefined
        showToast({
          variant: "error",
          title: "Update Required",
          description: version
            ? `Sutradhar Code v${version} is available. Install the update from the top bar before making API calls.`
            : "Install the available update from the top bar before making API calls.",
        })
      }
      scheduleIdleReset(3000)
      return undefined
    }
    if (syncPhase() === "syncing") return lastSyncResult()
    setSyncPhase("syncing")
    if (resetTimer) {
      clearTimeout(resetTimer)
      resetTimer = undefined
    }

    try {
      let result: SyncCatalogResult | undefined
      const conn = server.current
      if (conn?.http?.url) {
        const base = conn.http.url.replace(/\/+$/, "")
        const url = new URL(`${base}/studio/sync-catalog`)
        const dir =
          layout.home.selection()?.directory ||
          server.projects.list()[0]?.worktree ||
          serverSync().data.project[0]?.worktree ||
          serverSync().data.path?.directory ||
          ""
        if (dir) url.searchParams.set("directory", dir)

        const headers: Record<string, string> = { Accept: "application/json" }
        if (conn.http.username && conn.http.password) {
          headers.Authorization = `Basic ${btoa(`${conn.http.username}:${conn.http.password}`)}`
        }
        const fetcher = platform.fetch ?? globalThis.fetch
        const res = await fetcher(url.toString(), { method: "POST", headers }).catch(() => undefined)
        if (res?.ok) {
          result = (await res.json().catch(() => undefined)) as SyncCatalogResult | undefined
        }
      }

      if (!result) {
        await serverSDK().client.global.dispose()
      }

      // Immediately refresh all cached provider/model queries so display names & models update live.
      await queryClient.invalidateQueries({
        predicate: (q) => Array.isArray(q.queryKey) && q.queryKey.includes("providers"),
      })

      if (result) {
        setLastSyncResult(result)

        if (!result.ok) {
          setSyncPhase("warn")
          if (!opts?.silent) {
            showToast({
              variant: "error",
              title: "Could not sync models",
              description: "Kept cached models. Check your network connection and try again.",
            })
          }
        } else if (!result.apiKeyConfigured) {
          setSyncPhase("warn")
          if (!opts?.silent) {
            showToast({
              title: `Synced ${result.modelCount} model${result.modelCount === 1 ? "" : "s"} · Setup Pending`,
              description: "Curated models updated, but gateway access is not configured yet.",
            })
          }
        } else {
          setSyncPhase("success")
          if (!opts?.silent) {
            showToast({
              variant: "success",
              title: "Models Synced",
              description: `${result.modelCount} model${result.modelCount === 1 ? "" : "s"} updated and ready to use.`,
            })
          }
        }
      } else {
        setSyncPhase("success")
        if (!opts?.silent) {
          showToast({
            variant: "success",
            title: "Models Synced",
            description: "Refreshed available models.",
          })
        }
      }

      scheduleIdleReset()
      return result
    } catch (err) {
      setSyncPhase("error")
      if (!opts?.silent) {
        showToast({
          variant: "error",
          title: "Model Sync Failed",
          description: sanitizePublicErrorMessage(err instanceof Error ? err.message : String(err)),
        })
      }
      scheduleIdleReset(3000)
      return undefined
    }
  }

  return {
    phase: syncPhase,
    syncing: () => syncPhase() === "syncing",
    lastResult: lastSyncResult,
    sync,
  }
}
