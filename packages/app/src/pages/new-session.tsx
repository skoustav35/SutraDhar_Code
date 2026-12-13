import { createPromptProjectController } from "@/components/prompt-project-selector"
import { SutradharHandDrawnLogo } from "@/components/sutradhar-logo"
import { useTitlebarRightMount } from "@/components/titlebar"
import { useLocation } from "@solidjs/router"
import { useLayout } from "@/context/layout"
import { useSettings } from "@/context/settings"
import { useTabs } from "@/context/tabs"
import { Show, createEffect, createMemo, createResource } from "solid-js"
import { IdeWorkspace } from "./session/ide-workspace"
import { createNewSessionDraftController } from "./new-session/new-session-draft-controller"
import { NewSessionStatus, NewSessionView } from "./new-session/new-session-view"
import { createNewSessionWorkspaceController } from "./new-session/new-session-workspace-controller"
import { useNewSessionCommands } from "./new-session/use-new-session-commands"

/** The draft-only V2 session page. Submitting promotes the draft into a real session. */
export default function NewSessionPage() {
  const layout = useLayout()
  const settings = useSettings()
  const appTabs = useTabs()
  const location = useLocation()
  const draftTransitionKey = createMemo(() => String(location.query.draftId ?? "draft"))
  const rightMount = useTitlebarRightMount()
  const workspace = createNewSessionWorkspaceController()
  const draft = createNewSessionDraftController({
    worktree: workspace.selection.value,
    resetWorktree: workspace.selection.reset,
  })
  const project = createPromptProjectController({
    controls: draft.project.controls,
    onDone: draft.input.restoreFocus,
  })
  useNewSessionCommands({
    restoreFocus: draft.input.restoreFocus,
    project: {
      empty: project.empty,
      open: () => project.setOpen(true),
    },
  })
  createEffect(() => {
    if (!draft.prompt.ready()) return
    draft.input.restoreFocus()
  })
  const ready = Promise.resolve()
  const [suspendUntilPromptReady] = createResource(
    () => draft.prompt.readyPromise() ?? ready,
    (promise) => promise.then(() => true),
  )
  const pickBrainstorm = (promptText: string) => {
    draft.prompt.setText(promptText)
    draft.input.restoreFocus()
  }

  return (
    <div class="relative size-full overflow-hidden flex flex-col">
      {suspendUntilPromptReady()}
      <NewSessionStatus mount={rightMount} visible={() => settings.visibility.status() && !layout.appMode.isChat()} />
      <Show
        when={!layout.appMode.isIde()}
        fallback={
          <IdeWorkspace
            newLayout={true}
            reviewCount={() => 0}
            diffs={() => []}
            renderDiffs={() => (
              <div class="relative flex h-full flex-col items-center justify-center overflow-hidden px-6 text-center">
                <div class="relative z-10 flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-v2-border-border-base bg-v2-background-bg-base px-6 py-5 shadow-[0_8px_24px_-12px_rgba(15,42,74,0.1)]">
                  <SutradharHandDrawnLogo size={46} tone="cobalt" />
                  <div
                    class="text-[16px] font-semibold tracking-[-0.02em] text-text-strong"
                    style={{ "font-family": '"Iowan Old Style", "Palatino Linotype", Georgia, serif' }}
                  >
                    Your Canvas Is Clear
                  </div>
                  <p class="text-[12.5px] leading-relaxed text-text-weak">
                    Submit a task in the Agents pane to watch live diffs, architecture edits, and code craft take shape
                    here.
                  </p>
                </div>
              </div>
            )}
            agentPane={
              <Show when={draftTransitionKey()} keyed>
                {(_) => (
                  <div
                    class="sutradhar-tab-stage flex-1 min-h-0 flex flex-col overflow-hidden"
                    data-tab-transition={appTabs.transitionDirection()}
                  >
                    <NewSessionView
                      input={draft.input}
                      project={project}
                      workspace={workspace}
                      onPickBrainstorm={pickBrainstorm}
                    />
                  </div>
                )}
              </Show>
            }
          />
        }
      >
        <div class="flex-1 min-h-0 flex flex-col gap-3.5 p-3 md:py-4 md:pe-5 md:ps-3.5">
          <Show when={draftTransitionKey()} keyed>
            {(_) => (
              <div
                class="sutradhar-tab-stage flex-1 min-h-0 flex flex-col"
                data-tab-transition={appTabs.transitionDirection()}
              >
                <NewSessionView
                  input={draft.input}
                  project={project}
                  workspace={workspace}
                  onPickBrainstorm={pickBrainstorm}
                />
              </div>
            )}
          </Show>
        </div>
      </Show>
    </div>
  )
}
