import { createMemo } from "solid-js"
import type { UpdaterState } from "@/updater"
import { usePlatform } from "@/context/platform"
import { useLanguage } from "@/context/language"
import { showToast } from "@/utils/toast"

export function updaterAction(state: UpdaterState | undefined) {
  if (!state) return { label: "settings.updates.action.checkNow" as const }
  switch (state.status) {
    case "checking":
      return { label: "settings.updates.action.checking" as const }
    case "downloading":
      return { label: "settings.updates.action.downloading" as const }
    case "ready":
      return { label: "toast.update.action.installRestart" as const, run: "install" as const }
    case "installing":
      return { label: "settings.updates.action.installing" as const }
    case "disabled":
      return { label: "settings.updates.action.checkNow" as const }
    default:
      return { label: "settings.updates.action.checkNow" as const, run: "check" as const }
  }
}

export function useUpdaterAction() {
  const platform = usePlatform()
  const language = useLanguage()
  const action = createMemo(() => updaterAction(platform.updater?.state()))

  return {
    action,
    async run() {
      const run = action().run
      if (run === "install") return platform.updater?.install()
      if (run !== "check") return

      const state = await platform.updater?.check()
      if (state?.status === "up-to-date") {
        showToast({
          variant: "success",
          icon: "circle-check",
          title: language.t("settings.updates.toast.latest.title"),
          description: language.t("settings.updates.toast.latest.description", { version: platform.version ?? "" }),
        })
      }
      if (state?.status === "error") {
        showToast({ title: language.t("common.requestFailed"), description: state.message })
      }
    },
  }
}

export function useTitlebarUpdate() {
  const platform = usePlatform()
  const updater = useUpdaterAction()

  return {
    version: () => {
      const state = platform.updater?.state()
      if (state?.status === "ready" || state?.status === "downloading" || state?.status === "installing") {
        return state.version
      }
      return undefined
    },
    downloading: () => platform.updater?.state().status === "downloading",
    progress: () => {
      const state = platform.updater?.state()
      return state?.status === "downloading" ? state.percent : undefined
    },
    installing: () => platform.updater?.state().status === "installing",
    install: () => void platform.updater?.install(),
    canCheck: () => Boolean(platform.updater && platform.updater.state().status !== "disabled"),
    checking: () => platform.updater?.state().status === "checking",
    check: () => void updater.run(),
  }
}
