import { app, dialog } from "electron"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import pkg from "electron-updater"
import { UPDATER_ENABLED } from "./constants"
import {
  clearCachedInstaller,
  compareGradleVersions,
  downloadAdminInstallerDetailed,
  fetchLatestAdminGradleRelease,
  launchAdminInstaller,
  pruneStaleUpdateCaches,
  selectPlatformInstaller,
  type AdminGradleRelease,
} from "./gradle-updater"
import { createUpdaterController, type UpdaterCheckOptions, type UpdaterReadyRecord } from "./updater-controller"
import { getLogger } from "./logging"
import { getStore } from "./store"
import { setAppQuitting } from "./windows"
import { nativeT } from "./native-translations"

const { autoUpdater } = pkg
const READY_KEY = "ready"
const ATTEMPT_KEY = "lastInstallAttempt"
const LOOP_GUARD_WINDOW_MS = 10 * 60 * 1000

type InstallAttemptRecord = {
  targetVersion: string
  fromVersion: string
  url: string
  updatedAt?: number
  sha256: string
  attemptedAt: number
}

function readInstallAttempt(store: ReturnType<typeof getStore>): InstallAttemptRecord | undefined {
  const value = store.get(ATTEMPT_KEY)
  if (!value || typeof value !== "object") return undefined
  const v = value as Partial<InstallAttemptRecord>
  if (
    typeof v.targetVersion !== "string" ||
    typeof v.fromVersion !== "string" ||
    typeof v.url !== "string" ||
    typeof v.sha256 !== "string" ||
    typeof v.attemptedAt !== "number"
  ) {
    return undefined
  }
  return v as InstallAttemptRecord
}

export function setupAutoUpdater(stop: () => Promise<void>) {
  const logger = getLogger()
  autoUpdater.logger = logger
  autoUpdater.channel = "latest"
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = true
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false

  const currentVersion = (app.getVersion() || "1.0.2").trim()
  const hasElectronFeed = UPDATER_ENABLED && existsSync(join(process.resourcesPath ?? "", "app-update.yml"))
  const tempRoot = typeof app.getPath === "function" ? app.getPath("temp") : tmpdir()

  // Clean up any stale cached installers for versions already installed.
  void pruneStaleUpdateCaches(tempRoot, currentVersion)

  logger.log("auto updater configured", {
    channel: autoUpdater.channel,
    currentVersion,
    adminPowered: true,
    hasElectronFeed,
  })

  let pendingAdminRelease: AdminGradleRelease | undefined
  let downloadedAdminInstaller:
    | { version: string; path: string; url: string; updatedAt?: number; sha256: string }
    | undefined

  const store = getStore("sutradhar.updater")

  // If the app successfully upgraded to a newer version since the last attempt, clear the attempt guard.
  const previousAttempt = readInstallAttempt(store)
  if (previousAttempt && compareGradleVersions(currentVersion, previousAttempt.targetVersion) >= 0) {
    store.delete(ATTEMPT_KEY)
  }

  return createUpdaterController({
    enabled: true,
    currentVersion,
    backend: {
      async checkForUpdates(options?: UpdaterCheckOptions) {
        if (options?.force) {
          store.delete(ATTEMPT_KEY)
        }
        const release = await fetchLatestAdminGradleRelease()
        if (release) {
          const remoteVersion = release.gradleVersion.trim()
          const installer = selectPlatformInstaller(release)
          if (compareGradleVersions(currentVersion, remoteVersion) < 0 && installer) {
            // Loop breaker: if we just tried installing this exact release from this exact version
            // and the app restarted still on `currentVersion`, invalidate the cached installer and halt auto-looping.
            const lastAttempt = readInstallAttempt(store)
            if (
              !options?.force &&
              lastAttempt &&
              lastAttempt.fromVersion === currentVersion &&
              lastAttempt.targetVersion === remoteVersion &&
              lastAttempt.url === installer.url &&
              (lastAttempt.updatedAt ?? 0) === (release.updatedAt ?? 0) &&
              Date.now() - lastAttempt.attemptedAt < LOOP_GUARD_WINDOW_MS
            ) {
              logger.warn("auto-updater loop guard triggered — clearing stale installer cache", {
                currentVersion,
                remoteVersion,
                url: installer.url,
                previousSha256: lastAttempt.sha256,
              })
              await clearCachedInstaller(tempRoot, remoteVersion)
              throw new Error(
                `Previous update to v${remoteVersion} did not apply cleanly. Click Check Updates to re-download.`,
              )
            }

            pendingAdminRelease = release
            logger.log("admin release update available", {
              currentVersion,
              remoteVersion,
              filename: installer.filename,
              updatedAt: release.updatedAt,
            })
            return { isUpdateAvailable: true, updateInfo: { version: remoteVersion } }
          }
          if (compareGradleVersions(currentVersion, remoteVersion) < 0 && !installer) {
            logger.warn("admin release version is newer but no installer URL is configured for this platform", {
              currentVersion,
              remoteVersion,
              platform: process.platform,
            })
          }
        }

        pendingAdminRelease = undefined
        if (hasElectronFeed) {
          return autoUpdater.checkForUpdates()
        }
        return { isUpdateAvailable: false }
      },
      async downloadUpdate(onProgress, options?: UpdaterCheckOptions) {
        if (pendingAdminRelease) {
          const release = pendingAdminRelease
          const remoteVersion = release.gradleVersion.trim()
          const installer = selectPlatformInstaller(release)
          if (!installer) {
            throw new Error(`No installer configured for platform ${process.platform}`)
          }
          const downloaded = await downloadAdminInstallerDetailed({
            tempRoot,
            version: remoteVersion,
            url: installer.url,
            filename: installer.filename,
            updatedAt: release.updatedAt,
            expectedSha256: installer.sha256,
            currentVersion,
            forceFresh: options?.force === true,
            onProgress,
          })
          logger.log("admin installer verified and ready", {
            remoteVersion,
            bytes: downloaded.bytes,
            sha256: downloaded.sha256,
            fromCache: downloaded.fromCache,
          })
          downloadedAdminInstaller = {
            version: remoteVersion,
            path: downloaded.path,
            url: installer.url,
            updatedAt: release.updatedAt,
            sha256: downloaded.sha256,
          }
          return downloaded.path
        }
        return autoUpdater.downloadUpdate()
      },
      async quitAndInstall() {
        if (downloadedAdminInstaller) {
          store.set(ATTEMPT_KEY, {
            targetVersion: downloadedAdminInstaller.version,
            fromVersion: currentVersion,
            url: downloadedAdminInstaller.url,
            updatedAt: downloadedAdminInstaller.updatedAt,
            sha256: downloadedAdminInstaller.sha256,
            attemptedAt: Date.now(),
          } satisfies InstallAttemptRecord)
          return launchAdminInstaller({
            installerPath: downloadedAdminInstaller.path,
            stopSidecars: stop,
          })
        }
        // quitAndInstall closes all windows before emitting before-quit, so
        // flag the quit first to keep window ids persisted for restore.
        setAppQuitting()
        try {
          autoUpdater.quitAndInstall()
          return true
        } catch (error) {
          // The install failed and the app keeps running; clear the flag so
          // deliberate window closes prune ids again.
          setAppQuitting(false)
          throw error
        }
      },
    },
    persistence: {
      get() {
        const value = store.get(READY_KEY)
        if (!value || typeof value !== "object" || !("version" in value) || typeof value.version !== "string") return
        return { version: value.version } satisfies UpdaterReadyRecord
      },
      set: (value) => store.set(READY_KEY, value),
      clear: () => store.delete(READY_KEY),
    },
    stop,
    log: (message, data) => logger.log(message, data),
  })
}

export async function showUpdaterDialog(controller: ReturnType<typeof setupAutoUpdater>, alertOnFail: boolean) {
  const state = await controller.check({ force: true })
  if (state.status === "error") {
    if (!alertOnFail) return
    await dialog.showMessageBox({
      type: "error",
      message: state.message || nativeT("desktop.updater.dialog.checkFailed.message"),
      title: nativeT("desktop.updater.dialog.checkFailed.title"),
    })
    return
  }
  if (state.status === "up-to-date") {
    if (!alertOnFail) return
    await dialog.showMessageBox({
      type: "info",
      message: nativeT("desktop.updater.dialog.upToDate.message"),
      title: nativeT("desktop.updater.dialog.upToDate.title"),
    })
    return
  }
  if (state.status !== "ready") return

  const response = await dialog.showMessageBox({
    type: "info",
    message: nativeT("desktop.updater.dialog.ready.message", { version: state.version }),
    title: nativeT("desktop.updater.dialog.ready.title"),
    buttons: [nativeT("desktop.updater.dialog.restart"), nativeT("desktop.updater.dialog.later")],
    defaultId: 0,
    cancelId: 1,
  })
  if (response.response === 0) await controller.install()
}
