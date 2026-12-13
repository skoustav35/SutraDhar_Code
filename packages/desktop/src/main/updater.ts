import { app, dialog } from "electron"
import { existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import pkg from "electron-updater"
import { UPDATER_ENABLED } from "./constants"
import {
  compareGradleVersions,
  downloadAdminInstaller,
  fetchLatestAdminGradleRelease,
  launchAdminInstaller,
  selectPlatformInstaller,
  type AdminGradleRelease,
} from "./gradle-updater"
import { createUpdaterController, type UpdaterReadyRecord } from "./updater-controller"
import { getLogger } from "./logging"
import { getStore } from "./store"
import { setAppQuitting } from "./windows"
import { nativeT } from "./native-translations"

const { autoUpdater } = pkg
const key = "ready"

export function setupAutoUpdater(stop: () => Promise<void>) {
  const logger = getLogger()
  autoUpdater.logger = logger
  autoUpdater.channel = "latest"
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = true
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false

  const currentVersion = (app.getVersion() || "1.0.0").trim()
  const hasElectronFeed = UPDATER_ENABLED && existsSync(join(process.resourcesPath ?? "", "app-update.yml"))

  logger.log("auto updater configured", {
    channel: autoUpdater.channel,
    currentVersion,
    adminPowered: true,
    hasElectronFeed,
  })

  let pendingAdminRelease: AdminGradleRelease | undefined
  let downloadedAdminInstaller: { version: string; path: string } | undefined

  const store = getStore("sutradhar.updater")
  return createUpdaterController({
    enabled: true,
    currentVersion,
    backend: {
      async checkForUpdates() {
        const release = await fetchLatestAdminGradleRelease()
        if (release) {
          const remoteVersion = release.gradleVersion.trim()
          const installer = selectPlatformInstaller(release)
          if (compareGradleVersions(currentVersion, remoteVersion) < 0 && installer) {
            pendingAdminRelease = release
            logger.log("admin release update available", {
              currentVersion,
              remoteVersion,
              filename: installer.filename,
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
      async downloadUpdate(onProgress) {
        if (pendingAdminRelease) {
          const release = pendingAdminRelease
          const remoteVersion = release.gradleVersion.trim()
          const installer = selectPlatformInstaller(release)
          if (!installer) {
            throw new Error(`No installer configured for platform ${process.platform}`)
          }
          const tempRoot = typeof app.getPath === "function" ? app.getPath("temp") : tmpdir()
          const installerPath = await downloadAdminInstaller({
            tempRoot,
            version: remoteVersion,
            url: installer.url,
            filename: installer.filename,
            onProgress,
          })
          downloadedAdminInstaller = { version: remoteVersion, path: installerPath }
          return installerPath
        }
        return autoUpdater.downloadUpdate()
      },
      async quitAndInstall() {
        if (downloadedAdminInstaller) {
          await launchAdminInstaller({ installerPath: downloadedAdminInstaller.path })
          return
        }
        // quitAndInstall closes all windows before emitting before-quit, so
        // flag the quit first to keep window ids persisted for restore.
        setAppQuitting()
        try {
          autoUpdater.quitAndInstall()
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
        const value = store.get(key)
        if (!value || typeof value !== "object" || !("version" in value) || typeof value.version !== "string") return
        return { version: value.version } satisfies UpdaterReadyRecord
      },
      set: (value) => store.set(key, value),
      clear: () => store.delete(key),
    },
    stop,
    log: (message, data) => logger.log(message, data),
  })
}

export async function showUpdaterDialog(controller: ReturnType<typeof setupAutoUpdater>, alertOnFail: boolean) {
  const state = await controller.check()
  if (state.status === "error") {
    if (!alertOnFail) return
    await dialog.showMessageBox({
      type: "error",
      message: nativeT("desktop.updater.dialog.checkFailed.message"),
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
