import { Show } from "solid-js"
import { ScrollView } from "@sutradhar/ui/scroll-view"
import { ChatBrainstormHome } from "@/components/chat-mode/chat-brainstorm-view"
import { SutradharHandDrawnLogo } from "@/components/sutradhar-logo"
import { useLayout } from "@/context/layout"
import { createHomeController } from "./home/home-controller"
import { createHomeProjectsController } from "./home/home-projects-controller"
import { HomeUtilityNav } from "./home/home-projects-view"
import { createHomeScrollController } from "./home/home-scroll-controller"
import { createHomeSessionSearchController } from "./home/home-session-search-controller"
import { createHomeSessionsController } from "./home/home-sessions-controller"
import { HomeSessions } from "./home/home-sessions"

/** Matches the rounded content plane the session route uses, so routes agree. */
const CONTENT_PLANE =
  "rounded-[18px] border border-v2-border-border-base bg-v2-background-bg-base shadow-[var(--v2-elevation-raised)]"

export function NewHome() {
  const layout = useLayout()
  const home = createHomeController()
  const projects = createHomeProjectsController(home)
  const sessions = createHomeSessionsController(home)
  const search = createHomeSessionSearchController(home, sessions)
  const scroll = createHomeScrollController(sessions.data.groups)
  return (
    <Show when={!layout.appMode.isChat()} fallback={<ChatBrainstormHome />}>
      <div data-slot="home-content-frame" class="m-3 md:my-4 md:me-5 md:ms-3.5 min-h-0 flex-1 self-stretch">
        <div data-slot="session-panel-frame" class={`flex h-full min-h-0 flex-col overflow-hidden lg:flex-row ${CONTENT_PLANE}`}>
          <div class="min-h-0 min-w-0 flex-1 flex flex-col">
            <ScrollView
              class="h-full [container-type:size]"
              thumbContainer={scroll.viewport.thumbTrack}
              thumbHoverTarget={scroll.viewport.hoverTarget}
              viewportRef={scroll.viewport.setViewport}
              onScroll={(event) => scroll.viewport.update(event.currentTarget.scrollTop)}
              onWheel={scroll.viewport.containOuterWheel}
            >
              <div
                class={`
                mx-auto flex min-h-full w-full max-w-[860px] flex-col gap-6 px-6 py-5
                lg:px-10 lg:pt-6
              `}
              >
                <section class="relative overflow-hidden rounded-[22px] border border-v2-border-border-base bg-white px-6 py-5 shadow-[0_1px_3px_rgba(15,42,74,0.04),0_12px_30px_-14px_rgba(15,42,74,0.1)]">
                  <div class="relative z-10 flex flex-wrap items-center justify-between gap-4">
                    <div class="flex min-w-0 items-center gap-4">
                      <div class="grid size-13 shrink-0 place-items-center rounded-2xl border border-v2-border-border-base bg-white shadow-[0_6px_18px_-10px_rgba(37,99,235,0.2)]">
                        <SutradharHandDrawnLogo size={42} animated tone="cobalt" />
                      </div>
                      <div class="min-w-0">
                        <div class="inline-flex items-center gap-2 text-[10.5px] font-semibold uppercase tracking-[0.11em] text-[#1d4ed8]">
                          <span class="size-1.5 rounded-full bg-[#2563eb]" />
                          <span>Sutradhar Studio</span>
                        </div>
                        <h1
                          class="mt-0.5 text-[22px] sm:text-[24px] font-semibold tracking-[-0.025em] text-v2-text-text-base leading-tight"
                          style={{ "font-family": '"Iowan Old Style", "Palatino Linotype", Georgia, serif' }}
                        >
                          Orchestrate Every Thread
                        </h1>
                        <p class="mt-0.5 text-[12.5px] text-v2-text-text-muted">
                          Pick up a recent workspace thread, browse live apps, or invoke AgentOS.
                        </p>
                      </div>
                    </div>
                  </div>
                </section>

                <HomeSessions sessions={sessions} search={search} scroll={scroll} />
                <HomeUtilityNav
                  class="flex lg:hidden"
                  onOpenSettings={projects.utility.settings}
                  onOpenHelp={projects.utility.help}
                  language={projects.copy.language}
                />
              </div>
            </ScrollView>
          </div>
        </div>
      </div>
    </Show>
  )
}
