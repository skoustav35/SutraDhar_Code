import {
  createEffect,
  createMemo,
  createResource,
  createSignal,
  Match,
  on,
  onMount,
  Show,
  Switch,
  untrack,
} from "solid-js"
import { createStore } from "solid-js/store"
import { useLocation, useNavigate, useParams } from "@solidjs/router"
import { IconButton } from "@sutradhar/ui/icon-button"
import { Icon } from "@sutradhar/ui/icon"
import { Button } from "@sutradhar/ui/button"
import { Tooltip, TooltipKeybind } from "@sutradhar/ui/tooltip"
import { IconButtonV2 } from "@sutradhar/ui/v2/icon-button-v2"
import { Icon as IconV2 } from "@sutradhar/ui/v2/icon"
import { KeybindV2 } from "@sutradhar/ui/v2/keybind-v2"
import { TooltipV2 } from "@sutradhar/ui/v2/tooltip-v2"

import { type AppMode, LayoutRoute, useLayout } from "@/context/layout"
import { base64Encode } from "@sutradhar/core/util/encode"
import { usePlatform } from "@/context/platform"
import { useDialog } from "@sutradhar/ui/context/dialog"
import { useCommand } from "@/context/command"
import { useLanguage } from "@/context/language"
import { useSettings } from "@/context/settings"
import { WindowsAppMenu } from "./windows-app-menu"
import { applyPath, backPath, forwardPath } from "./titlebar-history"
import { makeEventListener } from "@solid-primitives/event-listener"
import { createMediaQuery } from "@solid-primitives/media"
import { readSessionTabsRemovedDetail, SESSION_TABS_REMOVED_EVENT } from "@/components/titlebar-session-events"
import { useGlobal } from "@/context/global"
import { ServerConnection, useServer } from "@/context/server"
import { useServerSync } from "@/context/server-sync"
import { useTabs } from "@/context/tabs"
import type { PromptSession } from "@/context/prompt"
import "./titlebar.css"
import "./titlebar-search.css"
import { newTabTooltipKeybind } from "./command-tooltip-keybind"
import { normalizeSessionInfo } from "@/utils/session"
import { getChatStorageDirectory, isChatStorageDirectory } from "@/utils/chat-storage"
import { useInbuiltBrowser } from "@/context/inbuilt-browser"
import { useDeepWiki } from "@/context/deep-wiki"
import { useSyncModelsAndApi } from "@/utils/sync-models-api"
import { useWhatsNew } from "@/utils/whats-new-api"
import { DialogWhatsNew } from "./whats-new-panel"

const legacyTitlebarHeight = 40
const v2TitlebarHeight = 36
const minTitlebarZoom = 0.25
const windowsControlsBaseWidth = 138 // 3 native Windows caption buttons at 46px each.
const macTrafficLightsBaseWidth = 84

export type TitlebarUpdate = {
  version: () => string | undefined
  downloading?: () => boolean
  progress?: () => number | undefined
  installing: () => boolean
  install: () => void
  canCheck?: () => boolean
  checking?: () => boolean
  check?: () => void
}

export function useTitlebarRightMount() {
  const language = useLanguage()
  const [mount, setMount] = createSignal<HTMLElement | null>(null)
  const sync = () => setMount(document.getElementById("sutradhar-titlebar-right"))
  onMount(sync)
  createEffect(on(language.direction, sync, { defer: true }))
  return mount
}

export function Titlebar(props: { update?: TitlebarUpdate; debugTools?: { visible: boolean; toggle: () => void } }) {
  const layout = useLayout()
  const platform = usePlatform()
  const command = useCommand()
  const language = useLanguage()
  const settings = useSettings()
  const server = useServer()
  const navigate = useNavigate()
  const location = useLocation()
  const params = useParams()
  const useV2Titlebar = createMemo(() => settings.general.newLayoutDesigns())
  const mobile = createMediaQuery("(max-width: 767px)")
  const bottom = createMemo(() => useV2Titlebar() && mobile() && settings.general.mobileTitlebarPosition() === "bottom")

  const mac = createMemo(() => platform.platform === "desktop" && platform.os === "macos")
  const windows = createMemo(() => platform.platform === "desktop" && platform.os === "windows")
  const linux = createMemo(() => platform.platform === "desktop" && platform.os === "linux")
  const web = createMemo(() => platform.platform === "web")
  const macTrafficLights = createMemo(() => mac() && !platform.windowFullscreen?.())
  const zoom = () => platform.webviewZoom?.() ?? 1
  const titlebarZoom = () => (windows() ? Math.max(zoom(), minTitlebarZoom) : zoom())
  const counterZoom = () => (windows() && titlebarZoom() < 1 ? 1 / titlebarZoom() : 1)
  const minHeight = () => {
    const height = useV2Titlebar() ? v2TitlebarHeight : legacyTitlebarHeight
    if (mac()) return `${height / zoom()}px`
    if (windows()) return `${height / Math.min(titlebarZoom(), 1)}px`
    return undefined
  }
  const windowsControlsWidth = () => `${windowsControlsBaseWidth / Math.max(titlebarZoom(), 1)}px`

  const [history, setHistory] = createStore({
    stack: [] as string[],
    index: 0,
    action: undefined as "back" | "forward" | undefined,
  })

  const path = () => `${location.pathname}${location.search}${location.hash}`
  const creating = createMemo(() => {
    const route = layout.route()
    if (route.type === "draft" || route.type === "dir-new-sesssion") return true
    if (!params.dir) return false
    if (params.id) return false
    const parts = location.pathname.replace(/\/+$/, "").split("/")
    return parts.at(-1) === "session"
  })

  createEffect(() => {
    const current = path()

    untrack(() => {
      const next = applyPath(history, current)
      if (next === history) return
      setHistory(next)
    })
  })

  const canBack = createMemo(() => history.index > 0)
  const canForward = createMemo(() => history.index < history.stack.length - 1)
  const hasProjects = createMemo(() => layout.projects.list().length > 0)
  const nav = createMemo(() => (useV2Titlebar() ? settings.general.showNavigation() : true))
  const updateState = createMemo<TitlebarUpdatePillState>(() => {
    const installing = props.update?.installing() ?? false
    const downloading = props.update?.downloading?.() ?? false
    const checking = props.update?.checking?.() ?? false
    const canCheck = props.update?.canCheck?.() ?? false
    const progress = props.update?.progress?.()
    const version = props.update?.version()
    const label = installing
      ? "Installing…"
      : downloading
        ? progress !== undefined
          ? `Update ${progress}%`
          : version
            ? `Update v${version}`
            : language.t("titlebar.update")
        : version
          ? `Update v${version}`
          : language.t("titlebar.update")
    return {
      visible: version !== undefined || downloading || installing,
      downloading,
      installing,
      canCheck,
      checking,
      label,
      ariaLabel: version ? `${language.t("toast.update.action.installRestart")} (v${version})` : language.t("toast.update.action.installRestart"),
      title: version ? language.t("titlebar.updateVersion", { version }) : undefined,
      onInstall: () => props.update?.install(),
      onCheck: () => props.update?.check?.(),
    }
  })
  const v2RightState = createMemo<TitlebarV2RightState>(() => ({
    update: updateState(),
  }))

  const back = () => {
    const next = backPath(history)
    if (!next) return
    setHistory(next.state)
    navigate(next.to)
  }

  const forward = () => {
    const next = forwardPath(history)
    if (!next) return
    setHistory(next.state)
    navigate(next.to)
  }

  const dialog = useDialog()
  const syncModelsApi = useSyncModelsAndApi()

  command.register(() => [
    {
      id: "common.goBack",
      title: language.t("common.goBack"),
      category: language.t("command.category.view"),
      keybind: "mod+[",
      onSelect: back,
    },
    {
      id: "common.goForward",
      title: language.t("common.goForward"),
      category: language.t("command.category.view"),
      keybind: "mod+]",
      onSelect: forward,
    },
    {
      id: "sutradhar.syncModelsApi",
      title: "Sync Models & API",
      description: "Refresh curated models and gateway configuration",
      category: "Sutradhar",
      keybind: "mod+shift+m",
      onSelect: () => {
        void syncModelsApi.sync()
      },
    },
    {
      id: "sutradhar.whatsNew",
      title: "What's New",
      description: "View release notes and update highlights",
      category: "Sutradhar",
      onSelect: () => {
        void dialog.show(() => <DialogWhatsNew />)
      },
    },
  ])

  return (
    <header
      data-slot={useV2Titlebar() ? "titlebar-v2" : undefined}
      classList={{
        "shrink-0 relative flex flex-row": true,
        "h-9 bg-v2-background-bg-deep overflow-visible": useV2Titlebar(),
        "h-10 bg-background-base overflow-hidden": !useV2Titlebar(),
        "order-last": bottom(),
      }}
      style={{
        "min-height": minHeight(),
        // Keep native macOS traffic lights clear even when the desktop window is narrow.
        "padding-left": macTrafficLights() ? `${macTrafficLightsBaseWidth / zoom()}px` : 0,
        width: windows() ? `env(titlebar-area-width, calc(100vw - ${windowsControlsWidth()}))` : undefined,
        "max-width": windows() ? `env(titlebar-area-width, calc(100vw - ${windowsControlsWidth()}))` : undefined,
        // Native Windows caption controls remain on the physical right in both writing directions.
        "margin-right": windows() ? "auto" : undefined,
      }}
      data-tauri-drag-region
    >
      <Switch>
        <Match when={useV2Titlebar()}>
          {(_) => {
            const layout = useLayout()
            const global = useGlobal()
            const serverSync = useServerSync()

            const tabs = useTabs()
            const tabsStore = tabs.store
            const tabsStoreActions = tabs
            const [session] = createResource(
              () => {
                const route = layout.route()
                if (route.type !== "session") return undefined
                const conn = global.servers
                  .list()
                  .find((item) => ServerConnection.key(item) === (route.server ?? server.key))
                return conn ? { route, sdk: global.ensureServerCtx(conn).sdk } : undefined
              },
              ({ route, sdk }) =>
                sdk.api.session
                  .get({ sessionID: route.sessionId })
                  .then(normalizeSessionInfo)
                  .catch(() => {}),
            )

            const matchRoute = (route: LayoutRoute) => {
              if (route.type === "home") return
              if (route.type === "draft") {
                return tabsStore.find((item) => item.type === "draft" && item.draftID === route.draftID)
              }
              if (route.type === "session") {
                const main = tabsStore.find(
                  (item) =>
                    item.type === "session" && item.server === route.server && item.sessionId === route.sessionId,
                )
                if (main) return main
                const s = session()
                if (s?.parentID) {
                  const parentID = s.parentID
                  const parent = tabsStore.find(
                    (item) => item.type === "session" && item.server === route.server && item.sessionId === parentID,
                  )
                  if (parent) return parent
                }
              }
            }

            const currentTab = () => matchRoute(layout.route())

            createEffect(() => {
              const route = layout.route()
              if (!tabs.ready()) return
              const tab = currentTab()
              if (tab) {
                tabs.remember(tab)
                return
              }

              if (route.type === "session") {
                const s = session()
                if (!s) return
                const sessionId = s.parentID ?? s.id
                const next = { server: route.server ?? server.key, sessionId }
                tabsStoreActions.addSessionTab(next)
              }
            })

            makeEventListener(window, SESSION_TABS_REMOVED_EVENT, (event) => {
              const detail = readSessionTabsRemovedDetail(event)
              if (!detail) return
              tabsStoreActions.removeSessions(detail)
            })

            const openNewChat = () => {
              const route = layout.route()
              const activeSession = session()
              const isChatMode = layout.appMode.isChat()
              const chatDir = getChatStorageDirectory(serverSync().data.path)

              if (isChatMode && chatDir) {
                const activeTab = currentTab()
                const model = activeTab ? tabs.stateValue<PromptSession>(activeTab, "prompt")?.model.current() : undefined
                void tabs.newDraft({ server: server.key, directory: chatDir }, "", model)
                return
              }

              if (route.type === "session" && activeSession) {
                const sessionTab = {
                  type: "session" as const,
                  server: route.server ?? server.key,
                  sessionId: activeSession.id,
                }
                const model = tabs.stateValue<PromptSession>(sessionTab, "prompt")?.model.current()
                void tabs.newDraft({ server: sessionTab.server, directory: activeSession.directory }, "", model)
                return
              }

              const activeTab = currentTab()
              if (activeTab?.type === "draft") {
                const model = tabs.stateValue<PromptSession>(activeTab, "prompt")?.model.current()
                void tabs.newDraft({ server: activeTab.server, directory: activeTab.directory }, "", model)
                return
              }

              if (route.type === "home") {
                const selection = layout.home.selection()
                const conn = global.servers.list().find((item) => ServerConnection.key(item) === selection.server)
                const project = conn
                  ? global
                      .ensureServerCtx(conn)
                      .projects.list()
                      .find((item) => item.worktree === selection.directory)
                  : undefined
                if (conn && project) {
                  void tabs.newDraft({ server: ServerConnection.key(conn), directory: project.worktree }, "")
                  return
                }
              }

              const current = layout.projects.list()[0]
              if (current) {
                void tabs.newDraft({ server: server.key, directory: current.worktree }, "")
                return
              }

              const fallback = global.servers.list().flatMap((conn) => {
                const project = global.ensureServerCtx(conn).projects.list()[0]
                return project ? [{ server: ServerConnection.key(conn), project }] : []
              })[0]
              if (!fallback) return

              void tabs.newDraft({ server: fallback.server, directory: fallback.project.worktree }, "")
            }
            const toggleHome = () => tabs.toggleHome({ home: layout.route().type === "home", current: currentTab() })

            command.register("titlebar-home", () => [
              {
                id: "home.toggle",
                title: language.t("home.title"),
                category: language.t("command.category.view"),
                keybind: "mod+b",
                hidden: true,
                onSelect: toggleHome,
              },
            ])

            command.register("tabs", () => [
              {
                id: "tab.new",
                category: "tab",
                title: language.t("command.session.new"),
                keybind: "mod+t,mod+n",
                hidden: true,
                onSelect: openNewChat,
              },
            ])

            return (
              <div
                class="h-full flex-1 overflow-hidden flex flex-row items-center gap-1.5 px-2 md:pr-3"
                classList={{
                  "pt-2": !bottom(),
                  "pb-2": bottom(),
                  "md:pl-2": macTrafficLights(),
                  "md:pl-4": !macTrafficLights(),
                }}
              >
                <Show when={windows() || linux()}>
                  <WindowsAppMenu command={command} platform={platform} variant="v2" />
                </Show>
                <TooltipV2
                  placement="bottom"
                  value={
                    <>
                      {language.t("home.title")}
                      <KeybindV2 keys={command.keybindParts("home.toggle")} variant="neutral" />
                    </>
                  }
                  class="shrink-0"
                >
                  <IconButtonV2
                    type="button"
                    variant="ghost-muted"
                    size="large"
                    class="!w-9 shrink-0"
                    icon={<IconV2 name="grid-plus" />}
                    state={layout.route().type === "home" ? "pressed" : undefined}
                    onClick={toggleHome}
                    aria-label={language.t("home.title")}
                    aria-pressed={layout.route().type === "home"}
                  />
                </TooltipV2>

                <TooltipV2
                  placement="bottom"
                  value={
                    <>
                      {language.t("command.session.new")}
                      <KeybindV2 keys={newTabTooltipKeybind(command)} variant="neutral" />
                    </>
                  }
                >
                  <button
                    type="button"
                    onClick={openNewChat}
                    aria-label={language.t("command.session.new")}
                    class="no-drag shrink-0 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12.5px] font-medium text-v2-text-text-muted hover:text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover transition-colors cursor-pointer"
                    classList={{
                      "bg-v2-background-bg-button-neutral text-v2-text-text-base shadow-xs border border-v2-border-border-muted":
                        layout.route().type === "draft",
                    }}
                  >
                    <IconV2 name="edit" class="size-3.5" />
                    <span class="hidden sm:inline">New chat</span>
                  </button>
                </TooltipV2>
                <div class="flex-1" />
                <TitlebarV2Right state={v2RightState()} />
              </div>
            )
          }}
        </Match>
        <Match when>
          <div
            class="grid h-full min-h-full w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center"
            style={{ zoom: counterZoom() }}
          >
            <div
              classList={{
                "flex items-center min-w-0": true,
                "pl-2": !macTrafficLights(),
              }}
            >
              <Show when={windows() || linux()}>
                <WindowsAppMenu command={command} platform={platform} />
              </Show>
              <Show when={mac()}>
                <div class="xl:hidden w-10 shrink-0 flex items-center justify-center">
                  <IconButton
                    icon="menu"
                    variant="ghost"
                    class="titlebar-icon rounded-md"
                    onClick={layout.mobileSidebar.toggle}
                    aria-label={language.t("sidebar.menu.toggle")}
                    aria-expanded={layout.mobileSidebar.opened()}
                  />
                </div>
              </Show>
              <Show when={!mac()}>
                <div class="xl:hidden w-[48px] shrink-0 flex items-center justify-center">
                  <IconButton
                    icon="menu"
                    variant="ghost"
                    class="titlebar-icon rounded-md"
                    onClick={layout.mobileSidebar.toggle}
                    aria-label={language.t("sidebar.menu.toggle")}
                    aria-expanded={layout.mobileSidebar.opened()}
                  />
                </div>
              </Show>
              <div class="flex items-center gap-1 shrink-0">
                <TooltipKeybind
                  class={web() ? "hidden xl:flex shrink-0 ml-14" : "hidden xl:flex shrink-0 ml-2"}
                  placement="bottom"
                  title={language.t("command.sidebar.toggle")}
                  keybind={command.keybind("sidebar.toggle")}
                >
                  <Button
                    variant="ghost"
                    class="group/sidebar-toggle titlebar-icon w-8 h-6 p-0 box-border"
                    onClick={layout.sidebar.toggle}
                    aria-label={language.t("command.sidebar.toggle")}
                    aria-expanded={layout.sidebar.opened()}
                  >
                    <Icon size="small" name={layout.sidebar.opened() ? "sidebar-active" : "sidebar"} />
                  </Button>
                </TooltipKeybind>
                <div class="hidden xl:flex items-center shrink-0">
                  <Show when={params.dir}>
                    <div
                      class="flex items-center shrink-0 w-8 mr-1"
                      aria-hidden={layout.sidebar.opened() ? "true" : undefined}
                    >
                      <div
                        class="transition-opacity"
                        classList={{
                          "opacity-100 duration-120 ease-out": !layout.sidebar.opened(),
                          "opacity-0 duration-120 ease-in delay-0 pointer-events-none": layout.sidebar.opened(),
                        }}
                      >
                        <TooltipKeybind
                          placement="bottom"
                          title={language.t("command.session.new")}
                          keybind={command.keybind("session.new")}
                          openDelay={800}
                        >
                          <Button
                            variant="ghost"
                            class="titlebar-icon w-8 h-6 p-0 box-border"
                            disabled={layout.sidebar.opened()}
                            tabIndex={layout.sidebar.opened() ? -1 : undefined}
                            onClick={() => {
                              if (!params.dir) return
                              navigate(`/${params.dir}/session`)
                            }}
                            aria-label={language.t("command.session.new")}
                            aria-current={creating() ? "page" : undefined}
                          >
                            <IconV2 name="edit" size="small" />
                          </Button>
                        </TooltipKeybind>
                      </div>
                    </div>
                  </Show>
                  <div
                    class="flex items-center shrink-0"
                    classList={{
                      "ltr:-translate-x-[36px] rtl:translate-x-[36px]": layout.sidebar.opened() && !!params.dir,
                      "duration-180 ease-out": !layout.sidebar.opened(),
                      "duration-180 ease-in": layout.sidebar.opened(),
                    }}
                  >
                    <Show when={hasProjects() && nav()}>
                      <div class="flex items-center gap-0 transition-transform">
                        <Tooltip placement="bottom" value={language.t("common.goBack")} openDelay={800}>
                          <Button
                            variant="ghost"
                            icon="chevron-left"
                            class="titlebar-icon w-6 h-6 p-0 box-border"
                            disabled={!canBack()}
                            onClick={back}
                            aria-label={language.t("common.goBack")}
                          />
                        </Tooltip>
                        <Tooltip placement="bottom" value={language.t("common.goForward")} openDelay={800}>
                          <Button
                            variant="ghost"
                            icon="chevron-right"
                            class="titlebar-icon w-6 h-6 p-0 box-border"
                            disabled={!canForward()}
                            onClick={forward}
                            aria-label={language.t("common.goForward")}
                          />
                        </Tooltip>
                      </div>
                    </Show>
                    <div id="sutradhar-titlebar-left" class="flex items-center gap-3 min-w-0 px-2" />
                  </div>
                </div>
              </div>
            </div>

            <div class="min-w-0 flex items-center justify-center pointer-events-none">
              <div
                id="sutradhar-titlebar-center"
                class="pointer-events-auto min-w-0 flex justify-center w-fit max-w-full"
              />
            </div>

            <div
              classList={{
                "flex items-center min-w-0 justify-end": true,
                "pr-2": !windows(),
              }}
              data-tauri-drag-region
            >
              <Show
                when={updateState().visible}
                fallback={
                  <Show when={updateState().canCheck}>
                    <TitlebarCheckUpdateButton state={updateState()} />
                  </Show>
                }
              >
                <TitlebarUpdateIconButton state={updateState()} />
              </Show>
              <SutradharWhatsNewTrigger />
              <SutradharSyncCatalogTrigger />
              <SutradharDeepWikiTrigger />
              <SutradharBrowserTrigger />
              <SutradharModeSwitcher />
              <div id="sutradhar-titlebar-right" class="flex items-center gap-1 shrink-0 justify-end" />
              <Show when={windows()}>
                <div class="shrink-0" style={{ width: windowsControlsWidth() }} />
              </Show>
            </div>
          </div>
        </Match>
      </Switch>
    </header>
  )
}

function SutradharWhatsNewTrigger() {
  const dialog = useDialog()
  const server = useServer()
  const whatsNew = useWhatsNew()

  createEffect(
    on(
      () => server.current?.http?.url,
      (url) => {
        if (!url) return
        void whatsNew.refresh()
      },
    ),
  )

  const openWhatsNew = () => {
    void dialog.show(() => <DialogWhatsNew />)
  }

  return (
    <button
      type="button"
      data-slot="titlebar-whats-new-button"
      title={whatsNew.hasUnread() ? "What's New — new release notes available" : "What's New — Release Notes"}
      aria-label="What's New"
      onClick={openWhatsNew}
      class="group relative z-30 mr-1.5 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-border-base bg-surface-raised-base/80 px-2.5 text-[11px] font-medium tracking-[-0.01em] text-text-base transition-all duration-150 cursor-pointer pointer-events-auto [app-region:no-drag] [-webkit-app-region:no-drag] hover:bg-surface-raised-base-hover hover:border-border-strong active:scale-[0.97]"
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true" class="shrink-0 text-emerald-500">
        <path
          d="M12 3l1.9 4.7L18.6 9.6l-4.7 1.9L12 16.2l-1.9-4.7L5.4 9.6l4.7-1.9L12 3zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <span class="whitespace-nowrap">What&apos;s New</span>
      <Show when={whatsNew.hasUnread()}>
        <span class="size-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
      </Show>
    </button>
  )
}

function SutradharSyncCatalogTrigger() {
  const syncApi = useSyncModelsAndApi()
  const phase = () => syncApi.phase()
  const syncing = () => syncApi.syncing()
  const last = () => syncApi.lastResult()

  const label = () => {
    const p = phase()
    if (p === "syncing") return "Syncing…"
    if (p === "success") return "Synced"
    if (p === "warn") return "Check API"
    if (p === "error") return "Retry Sync"
    return "Sync API"
  }

  const tooltip = () => {
    const info = last()
    if (!info) return "Sync Models (Ctrl+Shift+M)"
    const keyStatus = info.apiKeyConfigured ? "Ready" : "Setup pending"
    return `Sync Models (Ctrl+Shift+M) · ${info.modelCount} model${info.modelCount === 1 ? "" : "s"} · ${keyStatus}`
  }

  const surfaceBackground = () => {
    const p = phase()
    if (p === "syncing") {
      return "linear-gradient(135deg, rgba(224, 242, 254, 0.96) 0%, rgba(238, 242, 255, 0.94) 100%)"
    }
    if (p === "success") {
      return "linear-gradient(135deg, rgba(220, 252, 231, 0.96) 0%, rgba(236, 253, 245, 0.94) 100%)"
    }
    if (p === "warn" || p === "error") {
      return "linear-gradient(135deg, rgba(254, 243, 199, 0.96) 0%, rgba(255, 247, 237, 0.94) 100%)"
    }
    return "rgba(255, 255, 255, 0.84)"
  }

  const borderColor = () => {
    const p = phase()
    if (p === "syncing") return "rgba(2, 132, 199, 0.42)"
    if (p === "success") return "rgba(16, 185, 129, 0.45)"
    if (p === "warn" || p === "error") return "rgba(217, 119, 6, 0.45)"
    return "rgba(41, 101, 157, 0.16)"
  }

  const textColor = () => {
    const p = phase()
    if (p === "syncing") return "#0369a1"
    if (p === "success") return "#047857"
    if (p === "warn" || p === "error") return "#b45309"
    return "#355573"
  }

  const boxShadow = () => {
    const p = phase()
    if (p === "syncing") {
      return "inset 0 1px 0 rgba(255,255,255,0.95), 0 1px 3px rgba(2,132,199,0.16), 0 4px 12px -4px rgba(14,165,233,0.24)"
    }
    if (p === "success") {
      return "inset 0 1px 0 rgba(255,255,255,0.95), 0 1px 3px rgba(16,185,129,0.16), 0 4px 12px -4px rgba(16,185,129,0.24)"
    }
    return "inset 0 1px 0 rgba(255,255,255,0.92), 0 1px 2px rgba(15,42,74,0.06)"
  }

  return (
    <button
      type="button"
      title={tooltip()}
      aria-label="Sync Models and API"
      aria-busy={syncing()}
      disabled={syncing()}
      onClick={() => void syncApi.sync()}
      class="group relative z-30 mr-2 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold tracking-[-0.01em] backdrop-blur-md transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer pointer-events-auto [app-region:no-drag] [-webkit-app-region:no-drag] hover:-translate-y-[0.5px] active:scale-[0.97] disabled:cursor-wait"
      style={{
        background: surfaceBackground(),
        "border-color": borderColor(),
        color: textColor(),
        "box-shadow": boxShadow(),
      }}
    >
      <Show
        when={phase() !== "success"}
        fallback={
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true" class="shrink-0">
            <path
              d="M3.5 8.5L6.5 11.5L12.75 4.75"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        }
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
          class={`shrink-0 transition-transform duration-300 ${syncing() ? "animate-spin" : "group-hover:rotate-45"}`}
        >
          <path
            d="M13.2 8A5.2 5.2 0 1 1 11.68 4.32M13.2 2.8V5.6H10.4"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </Show>
      <span>{label()}</span>
      <Show when={last() && phase() === "idle"}>
        <span
          class={`size-1.5 shrink-0 rounded-full ${last()!.apiKeyConfigured ? "bg-[#10b981]" : "bg-[#f59e0b]"}`}
          aria-hidden="true"
        />
      </Show>
    </button>
  )
}

function SutradharDeepWikiTrigger() {
  const wiki = useDeepWiki()
  const isOpen = () => wiki.open()
  const live = () => wiki.activeStreamingSession()

  return (
    <button
      type="button"
      title={
        live()
          ? `Deep Wiki & Virtual Pouch (${live()!.currentTps} TPS · ${live()!.bufferedTokens} tok buffered)`
          : "Open Deep Wiki, Architecture Graph, Health Pulse & Virtual Pouch (Ctrl+Shift+W)"
      }
      aria-pressed={isOpen()}
      onClick={() => (live() ? wiki.openStudio("pouch") : wiki.toggle())}
      class="group relative z-30 mr-1.5 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold tracking-[-0.01em] backdrop-blur-md transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer pointer-events-auto [app-region:no-drag] [-webkit-app-region:no-drag] hover:-translate-y-[0.5px]"
      style={{
        background: isOpen() || live()
          ? "linear-gradient(135deg, rgba(224, 242, 254, 0.96) 0%, rgba(238, 242, 255, 0.94) 100%)"
          : "rgba(255, 255, 255, 0.84)",
        "border-color": live()
          ? "rgba(37, 99, 235, 0.55)"
          : isOpen()
            ? "rgba(37, 99, 235, 0.36)"
            : "rgba(41, 101, 157, 0.16)",
        color: isOpen() || live() ? "#1d4ed8" : "#355573",
        "box-shadow": isOpen() || live()
          ? "inset 0 1px 0 rgba(255,255,255,0.95), 0 1px 3px rgba(37,99,235,0.14), 0 4px 12px -4px rgba(2,132,199,0.22)"
          : "inset 0 1px 0 rgba(255,255,255,0.92), 0 1px 2px rgba(15,42,74,0.06)",
      }}
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        class="shrink-0 transition-transform duration-200 group-hover:scale-105"
      >
        <path
          d="M3.5 5.2C3.5 4.26 4.26 3.5 5.2 3.5H8.2C9.14 3.5 10 4.26 10 5.2V16.2C10 15.4 9.2 14.8 8.2 14.8H5.2C4.26 14.8 3.5 14.04 3.5 13.1V5.2Z"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linejoin="round"
        />
        <path
          d="M16.5 5.2C16.5 4.26 15.74 3.5 14.8 3.5H11.8C10.86 3.5 10 4.26 10 5.2V16.2C10 15.4 10.8 14.8 11.8 14.8H14.8C15.74 14.8 16.5 14.04 16.5 13.1V5.2Z"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linejoin="round"
        />
      </svg>
      <span>{live() ? `Pouch · ${live()!.currentTps} tps` : "Deep Wiki"}</span>
      <Show when={live()}>
        <span class="size-1.5 shrink-0 rounded-full bg-[#10b981] animate-pulse" aria-hidden="true" />
      </Show>
    </button>
  )
}

function SutradharBrowserTrigger() {
  const browser = useInbuiltBrowser()
  const isOpen = () => browser.open()
  const agentActive = () => browser.agentStatus().active
  const count = () => browser.tabs().length

  return (
    <button
      type="button"
      title={isOpen() ? "Hide Inbuilt Browser (Ctrl+Shift+B)" : "Open Inbuilt Browser (Ctrl+Shift+B)"}
      aria-pressed={isOpen()}
      onClick={browser.toggle}
      class="group relative z-30 mr-2 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold tracking-[-0.01em] backdrop-blur-md transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer pointer-events-auto [app-region:no-drag] [-webkit-app-region:no-drag] hover:-translate-y-[0.5px]"
      style={{
        background: isOpen()
          ? "linear-gradient(135deg, rgba(224, 242, 254, 0.96) 0%, rgba(238, 242, 255, 0.94) 100%)"
          : "rgba(255, 255, 255, 0.84)",
        "border-color": agentActive()
          ? "rgba(2, 132, 199, 0.65)"
          : isOpen()
            ? "rgba(37, 99, 235, 0.36)"
            : "rgba(41, 101, 157, 0.16)",
        color: isOpen() ? "#1d4ed8" : "#355573",
        "box-shadow": isOpen()
          ? "inset 0 1px 0 rgba(255,255,255,0.95), 0 1px 3px rgba(37,99,235,0.14), 0 4px 12px -4px rgba(2,132,199,0.22)"
          : "inset 0 1px 0 rgba(255,255,255,0.92), 0 1px 2px rgba(15,42,74,0.06)",
      }}
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        class="shrink-0 transition-transform duration-200 group-hover:scale-105"
      >
        <circle cx="8" cy="8" r="6.25" stroke="currentColor" stroke-width="1.4" />
        <ellipse cx="8" cy="8" rx="2.9" ry="6.1" stroke="currentColor" stroke-width="1.25" />
        <path d="M2 8h12" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" />
      </svg>
      <span>Browser</span>
      <Show when={isOpen() || agentActive()}>
        <span
          class={`size-1.5 shrink-0 rounded-full ${agentActive() ? "bg-[#0ea5e9] animate-ping" : "bg-[#16a34a]"}`}
          aria-hidden="true"
        />
      </Show>
      <Show when={count() > 1}>
        <span
          class="inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9.5px] font-bold"
          style={{
            background: isOpen() ? "rgba(37, 99, 235, 0.14)" : "rgba(41, 101, 157, 0.1)",
            color: isOpen() ? "#1d4ed8" : "#355573",
          }}
        >
          {count()}
        </span>
      </Show>
    </button>
  )
}

function SutradharModeSwitcher() {
  const layout = useLayout()
  const navigate = useNavigate()
  const settings = useSettings()
  const tabs = useTabs()
  const serverSync = useServerSync()
  const server = useServer()

  const selectMode = (mode: AppMode) => {
    const previous = layout.appMode.current()
    layout.appMode.set(mode)
    const chatDir = getChatStorageDirectory(serverSync().data.path)
    const switchedBucket = (previous === "chat") !== (mode === "chat")

    if (mode === "chat" && switchedBucket && chatDir) {
      if (settings.general.newLayoutDesigns()) {
        tabs.newDraft({ server: server.key, directory: chatDir }, "")
        return
      }
      navigate(`/${base64Encode(chatDir)}/session`)
      return
    }

    if ((mode === "agent" || mode === "ide") && (switchedBucket || (mode === "ide" && layout.route().type === "home"))) {
      const candidates = [
        layout.home.selection()?.directory,
        server.projects.list()[0]?.worktree,
        serverSync().data.project[0]?.worktree,
      ]
      const targetDir = candidates.find((dir) => dir && !isChatStorageDirectory(dir, chatDir))
      if (!targetDir) {
        if (switchedBucket) navigate("/")
        return
      }
      if (settings.general.newLayoutDesigns()) {
        tabs.newDraft({ server: server.key, directory: targetDir }, "")
        return
      }
      navigate(`/${base64Encode(targetDir)}/session`)
    }
  }

  const options: ReadonlyArray<{ id: AppMode; label: string; title: string }> = [
    { id: "chat", label: "Chat", title: "Pure brainstorming & ideal systems chat (no computer access)" },
    { id: "agent", label: "Agent", title: "Default agent workspace" },
    { id: "ide", label: "IDE", title: "3-column coding IDE (Files, Editor, Terminal/Diffs, Agents)" },
  ]

  const activeIndex = () => Math.max(0, options.findIndex((opt) => opt.id === layout.appMode.current()))

  return (
    <div
      role="group"
      aria-label="Workspace mode"
      class="relative z-30 mr-2 grid h-7 shrink-0 grid-cols-3 items-center rounded-full border border-v2-border-border-base bg-white/80 backdrop-blur-md p-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.92),0_1px_3px_rgba(15,42,74,0.06)] pointer-events-auto [app-region:no-drag] [-webkit-app-region:no-drag]"
    >
      <span
        aria-hidden="true"
        class="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-full bg-white shadow-[0_1px_3px_rgba(15,42,74,0.1),0_0_0_0.5px_rgba(34,88,140,0.12)] transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ transform: `translateX(${activeIndex() * 100}%)` }}
      />
      {options.map((opt) => {
        const active = () => layout.appMode.current() === opt.id
        return (
          <button
            type="button"
            title={opt.title}
            aria-pressed={active()}
            onClick={() => selectMode(opt.id)}
            class="relative z-10 h-5.5 min-w-[54px] rounded-full px-3 text-[11px] font-medium transition-colors duration-200 cursor-pointer [app-region:no-drag] [-webkit-app-region:no-drag]"
            classList={{
              "text-text-strong": active(),
              "text-text-weak hover:text-text-strong": !active(),
            }}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

type TitlebarUpdatePillState = {
  visible: boolean
  downloading: boolean
  installing: boolean
  canCheck: boolean
  checking: boolean
  label: string
  ariaLabel: string
  title?: string
  onInstall: () => void
  onCheck?: () => void
}

type TitlebarV2RightState = {
  update: TitlebarUpdatePillState
}

function TitlebarV2Right(props: { state: TitlebarV2RightState }) {
  const command = useCommand()
  const language = useLanguage()
  const platform = usePlatform()
  const settings = useSettings()

  return (
    <div class="relative z-20 flex shrink-0 items-center justify-end gap-0 overflow-visible">
      <Show
        when={props.state.update.visible}
        fallback={
          <Show when={props.state.update.canCheck}>
            <TitlebarCheckUpdateButton state={props.state.update} />
          </Show>
        }
      >
        <TitlebarUpdateIconButton state={props.state.update} />
      </Show>
      <SutradharWhatsNewTrigger />
      <SutradharSyncCatalogTrigger />
      <SutradharDeepWikiTrigger />
      <SutradharBrowserTrigger />
      <SutradharModeSwitcher />
      <Show when={settings.visibility.search()}>
        <TooltipV2
          placement="bottom"
          class="titlebar-search"
          value={
            <>
              {language.t("command.palette")}
              <KeybindV2 keys={command.keybindParts("command.palette")} variant="neutral" />
            </>
          }
        >
          <button
            type="button"
            data-slot="titlebar-search-trigger"
            data-desktop={platform.platform === "desktop"}
            onClick={() => command.show()}
            aria-label={language.t("command.palette")}
            aria-haspopup="dialog"
          >
            <span data-slot="titlebar-search-icon" aria-hidden="true">
              <IconV2 name="magnifying-glass" />
            </span>
            <span data-slot="titlebar-search-label" aria-hidden="true">
              {language.t("common.search.placeholder")}
            </span>
            <KeybindV2
              data-slot="titlebar-search-keybind"
              keys={command.keybindParts("command.palette")}
              variant="neutral"
              dir="ltr"
              aria-hidden="true"
            />
          </button>
        </TooltipV2>
      </Show>
      <div id="sutradhar-titlebar-right" class="flex shrink-0 items-center justify-end gap-0" />
    </div>
  )
}

function TitlebarUpdateIconButton(props: { state: TitlebarUpdatePillState }) {
  return (
    <button
      type="button"
      data-slot="titlebar-update-button"
      title={props.state.title ?? props.state.ariaLabel}
      aria-label={props.state.ariaLabel}
      aria-busy={props.state.installing || props.state.downloading}
      disabled={props.state.installing}
      onClick={props.state.onInstall}
      class="group relative z-30 mr-2 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-[11px] font-bold tracking-[-0.01em] text-white transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer pointer-events-auto [app-region:no-drag] [-webkit-app-region:no-drag] hover:-translate-y-[0.5px] hover:brightness-110 active:scale-[0.97] disabled:cursor-wait disabled:opacity-80"
      style={{
        background: props.state.downloading
          ? "linear-gradient(135deg, #f59e0b 0%, #f97316 55%, #ea580c 100%)"
          : "linear-gradient(135deg, #10b981 0%, #059669 52%, #0284c7 100%)",
        border: "1px solid rgba(255, 255, 255, 0.45)",
        "box-shadow": props.state.downloading
          ? "inset 0 1px 0 rgba(255,255,255,0.45), 0 2px 10px rgba(245,158,11,0.42), 0 0 16px rgba(249,115,22,0.28)"
          : "inset 0 1px 0 rgba(255,255,255,0.45), 0 2px 12px rgba(16,185,129,0.48), 0 0 18px rgba(2,132,199,0.28)",
      }}
    >
      <span class="relative flex size-2 shrink-0 items-center justify-center" aria-hidden="true">
        <span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
        <span class="relative inline-flex size-1.5 rounded-full bg-white" />
      </span>
      <Show
        when={!props.state.installing && !props.state.downloading}
        fallback={<span class="size-3 shrink-0 rounded-full border-2 border-white/40 border-t-white animate-spin" aria-hidden="true" />}
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true" class="shrink-0">
          <path
            d="M8 2.5v7.25m0 0L4.75 6.5M8 9.75l3.25-3.25M3 12.75h10"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </Show>
      <span class="whitespace-nowrap drop-shadow-[0_1px_1px_rgba(0,0,0,0.18)]">{props.state.label}</span>
    </button>
  )
}

function TitlebarCheckUpdateButton(props: { state: TitlebarUpdatePillState }) {
  return (
    <button
      type="button"
      data-slot="titlebar-check-updates-button"
      title={props.state.checking ? "Checking for app updates…" : "Check for app updates"}
      aria-label={props.state.checking ? "Checking for app updates" : "Check for app updates"}
      aria-busy={props.state.checking}
      disabled={props.state.checking}
      onClick={() => props.state.onCheck?.()}
      class="group relative z-30 mr-1.5 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-border-base bg-surface-raised-base/80 px-2.5 text-[11px] font-medium tracking-[-0.01em] text-text-base transition-all duration-150 cursor-pointer pointer-events-auto [app-region:no-drag] [-webkit-app-region:no-drag] hover:bg-surface-raised-base-hover hover:border-border-strong active:scale-[0.97] disabled:cursor-wait disabled:opacity-75"
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        class="shrink-0"
        classList={{ "animate-spin": props.state.checking }}
      >
        <path
          d="M13.5 8a5.5 5.5 0 1 1-1.35-3.6M13.5 2.75v2.4h-2.4"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <span class="whitespace-nowrap">{props.state.checking ? "Checking…" : "Check Updates"}</span>
    </button>
  )
}
