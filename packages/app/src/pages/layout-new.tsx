import { createEffect, Suspense, type ParentProps } from "solid-js"
import { createStore } from "solid-js/store"
import { ClosedSidebarAdDock } from "@/components/ads/ad-slots"
import { DebugBar } from "@/components/debug-bar"
import { DeepWikiStudio } from "@/components/deep-wiki/deep-wiki-studio"
import { InbuiltBrowserPanel } from "@/components/inbuilt-browser"
import { Titlebar } from "@/components/titlebar"
import { useTitlebarUpdate } from "@/components/updater-action"
import { SutradharWelcomeScreen } from "@/components/three/sutradhar-welcome-screen"
import { WorkspaceSidebar } from "@/components/workspace-sidebar"
import { useLayout } from "@/context/layout"
import { usePlatform } from "@/context/platform"
import { setV2Toast, ToastRegion } from "@/utils/toast"

export default function NewLayout(props: ParentProps) {
  const platform = usePlatform()
  const layout = useLayout()
  const [state, setState] = createStore({ debugTools: false })

  createEffect(() => setV2Toast(true))

  const update = useTitlebarUpdate()

  return (
    <div
      class="relative flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden select-none bg-v2-background-bg-deep text-v2-text-text-base [&_input]:select-text [&_textarea]:select-text [&_[contenteditable]]:select-text"
      style={{
        "padding-top": "env(safe-area-inset-top, 0px)",
        "padding-bottom": "env(safe-area-inset-bottom, 0px)",
      }}
    >
      <Titlebar
        update={update}
        debugTools={
          import.meta.env.DEV
            ? { visible: state.debugTools, toggle: () => setState("debugTools", (value) => !value) }
            : undefined
        }
      />
      <div class="workspace-shell">
        <WorkspaceSidebar />
        <main class="relative flex-1 min-h-0 min-w-0 flex flex-col items-stretch overflow-hidden">
          <Suspense>{props.children}</Suspense>
        </main>
        <InbuiltBrowserPanel />
      </div>
      <ClosedSidebarAdDock visible={() => !layout.sidebar.opened()} />
      {import.meta.env.DEV && state.debugTools && <DebugBar inline />}
      <ToastRegion v2 />
      <DeepWikiStudio />
      <SutradharWelcomeScreen />
    </div>
  )
}
