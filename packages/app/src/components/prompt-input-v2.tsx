import { ImagePreview } from "@sutradhar/ui/image-preview"
import { useDialog } from "@sutradhar/ui/context/dialog"
import { ProviderIcon } from "@sutradhar/ui/provider-icon"
import { ButtonV2 } from "@sutradhar/ui/v2/button-v2"
import { Icon } from "@sutradhar/ui/v2/icon"
import { KeybindV2 } from "@sutradhar/ui/v2/keybind-v2"
import { MenuV2 } from "@sutradhar/ui/v2/menu-v2"
import { TooltipV2 } from "@sutradhar/ui/v2/tooltip-v2"
import type { ReferenceInfo } from "@sutradhar/sdk/v2/client"
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from "solid-js"
import { formatAgentLabel, getAgentMeta } from "@/utils/premade-agents"
import { ModelSelectorPopoverV2 } from "@/components/dialog-select-model"
import { DialogSelectModelUnpaidV2 } from "@/components/dialog-select-model-unpaid-v2"
import { notifyAdUserTyping } from "@/components/ads/ad-activity"
import type { PromptInputProps } from "@/components/prompt-input/contracts"
import { normalizePromptHistoryEntry, promptLength, type PromptHistoryComment } from "@/components/prompt-input/history"
import { createPersistedPromptInputHistory } from "@/components/prompt-input/history-store"
import { promptDesignPlaceholder, promptPlaceholder } from "@/components/prompt-input/placeholder"
import { createPromptSubmit } from "@/components/prompt-input/submit"
import { selectionFromLines, type SelectedLineRange, useFile } from "@/context/file"
import { useComments } from "@/context/comments"
import { useCommand } from "@/context/command"
import { useLanguage } from "@/context/language"
import { useLayout } from "@/context/layout"
import { usePermission } from "@/context/permission"
import { type ImageAttachmentPart, usePrompt } from "@/context/prompt"
import { usePlatform } from "@/context/platform"
import { useSDK } from "@/context/sdk"
import { useSync } from "@/context/sync"
import { useSyncModelsAndApi } from "@/utils/sync-models-api"
import { useSkills } from "@/context/skills"
import { createSessionTabs } from "@/pages/session/helpers"
import { showToast } from "@/utils/toast"
import { PromptInputV2, type PromptInputV2Suggestion } from "@sutradhar/session-ui/v2/prompt-input"
import { PromptVoiceControl } from "@/components/prompt-voice-control"
import { PromptPetControl } from "@/components/pet/prompt-pet-control"
import { useSutradharPet } from "@/context/pet"
import {
  createPromptInputV2Controller,
  createPromptInputV2State,
  type PromptInputV2Interaction,
} from "@sutradhar/session-ui/v2/prompt-input/interaction"

export type PromptInputV2ComposerProps = {
  class?: string
  controller: PromptInputV2ComposerController
  borderUnderlay?: boolean
}

export type PromptInputV2ControllerProps = Omit<PromptInputProps, "class" | "submission">
export type PromptInputV2ComposerController = PromptInputV2Interaction & {
  readonly model: PromptInputProps["controls"]["model"]
  readonly agents: PromptInputProps["controls"]["agents"]
  readonly appendDictation?: (text: string) => void
}

export function PromptInputV2Composer(props: PromptInputV2ComposerProps) {
  const dialog = useDialog()
  const command = useCommand()
  const language = useLanguage()
  const syncModelsApi = useSyncModelsAndApi()
  const syncModels = () => syncModelsApi.sync().then(() => undefined)

  return (
    <div class="flex flex-col gap-3">
      <PromptInputV2
        controller={props.controller}
        borderUnderlay={props.borderUnderlay}
        class={props.class}
        variantControlVisible={false}
        attachKeybind={command.keybindParts("file.attach")}
        attachShortcut={command.keybind("file.attach")}
        headerSlot={<PromptInputV2SkillSubPills />}
        petControl={<PromptPetControl />}
        voiceControl={
          <PromptVoiceControl
            onTranscript={(text) => props.controller.appendDictation?.(text)}
            onFocusRestore={props.controller.restoreFocus}
          />
        }
        agentControl={
          <PromptInputV2AgentControl
            agents={props.controller.agents}
            title={language.t("command.agent.cycle")}
            keybind={command.keybindParts("agent.cycle")}
            onClose={props.controller.restoreFocus}
          />
        }
        modelControl={
          <PromptInputV2ModelControl
            loading={props.controller.model.loading}
            paid={props.controller.model.paid}
            title={language.t("command.model.choose")}
            keybind={command.keybindParts("model.choose")}
            model={props.controller.model.selection}
            providerID={props.controller.model.selection.current()?.provider?.id}
            modelName={props.controller.model.selection.current()?.name ?? language.t("dialog.model.select.title")}
            onClose={props.controller.restoreFocus}
            onSync={syncModels}
            onUnpaidClick={() =>
              dialog.show(() => <DialogSelectModelUnpaidV2 model={props.controller.model.selection} onSync={syncModels} />)
            }
          />
        }
      />
    </div>
  )
}

export function usePromptInputV2Controller(props: PromptInputV2ControllerProps): PromptInputV2ComposerController {
  const sdk = useSDK()
  const sync = useSync()
  const files = useFile()
  const layout = useLayout()
  const comments = useComments()
  const dialog = useDialog()
  const command = useCommand()
  const permission = usePermission()
  const language = useLanguage()
  const platform = usePlatform()
  const skills = useSkills()
  const pet = useSutradharPet()
  const prompt = props.state ?? usePrompt()
  let editor: HTMLDivElement | undefined

  const interaction = createPromptInputV2State()
  const mode = () => interaction[0].mode
  const history = props.history ?? createPersistedPromptInputHistory()
  const tabs = () => props.controls.session.tabs
  const activeFileTab = createSessionTabs({
    tabs,
    pathFromTab: files.pathFromTab,
    normalizeTab: (tab) => (tab.startsWith("file://") ? files.tab(tab) : tab),
  }).activeFileTab
  const recent = createMemo(() => {
    const all = tabs().all()
    const active = activeFileTab()
    const order = active ? [active, ...all.filter((tab) => tab !== active)] : all
    return order.reduce<string[]>((result, tab) => {
      const path = files.pathFromTab(tab)
      if (!path || result.includes(path)) return result
      return [...result, path]
    }, [])
  })
  const info = createMemo(() => (props.controls.session.id ? sync().session.get(props.controls.session.id) : undefined))
  const working = createMemo(() => sync().data.session_working(props.controls.session.id ?? ""))
  const attachments = createMemo(() =>
    prompt.current().filter((part): part is ImageAttachmentPart => part.type === "image"),
  )
  const commentCount = createMemo(() => {
    if (mode() === "shell") return 0
    return prompt.context.items().filter((item) => !!item.comment?.trim()).length
  })
  const blank = createMemo(() => {
    const text = prompt
      .current()
      .map((part) => ("content" in part ? part.content : ""))
      .join("")
    return text.trim().length === 0 && attachments().length === 0 && commentCount() === 0 && skills.selected().length === 0
  })
  const stopping = createMemo(() => working() && blank())
  const placeholder = createMemo(() =>
    promptPlaceholder({
      mode: mode(),
      commentCount: commentCount(),
      example: mode() === "shell" ? "git status" : "",
      suggest: false,
      t: (key, params) => language.t(key as Parameters<typeof language.t>[0], params as never),
    }),
  )
  const designPlaceholder = () =>
    promptDesignPlaceholder(mode(), placeholder(), (key, params) =>
      language.t(key as Parameters<typeof language.t>[0], params as never),
    )

  const historyComments = () => {
    const byID = new Map(comments.all().map((item) => [`${item.file}\n${item.id}`, item] as const))
    return prompt.context.items().flatMap((item) => {
      const comment = item.comment?.trim()
      if (!comment) return []
      const selection = item.commentID ? byID.get(`${item.path}\n${item.commentID}`)?.selection : undefined
      const nextSelection =
        selection ??
        (item.selection
          ? ({ start: item.selection.startLine, end: item.selection.endLine } satisfies SelectedLineRange)
          : undefined)
      if (!nextSelection) return []
      return [
        {
          id: item.commentID ?? item.key,
          path: item.path,
          selection: { ...nextSelection },
          comment,
          time: item.commentID ? (byID.get(`${item.path}\n${item.commentID}`)?.time ?? Date.now()) : Date.now(),
          origin: item.commentOrigin,
          preview: item.preview,
        } satisfies PromptHistoryComment,
      ]
    })
  }
  const restoreHistoryComments = (items: PromptHistoryComment[]) => {
    comments.replace(
      items.map((item) => ({
        id: item.id,
        file: item.path,
        selection: { ...item.selection },
        comment: item.comment,
        time: item.time,
      })),
    )
    prompt.context.replaceComments(
      items.map((item) => ({
        type: "file",
        path: item.path,
        selection: selectionFromLines(item.selection),
        comment: item.comment,
        commentID: item.id,
        commentOrigin: item.origin,
        preview: item.preview,
      })),
    )
  }

  const accepting = createMemo(() => {
    const id = props.controls.session.id
    if (!id) return permission.isAutoAcceptingDirectory(sdk().directory)
    return permission.isAutoAccepting(id, sdk().directory)
  })
  const submission = createPromptSubmit({
    prompt,
    info,
    imageAttachments: attachments,
    commentCount,
    autoAccept: accepting,
    mode,
    working,
    editor: () => editor,
    queueScroll: () => requestAnimationFrame(() => editor?.scrollIntoView({ block: "nearest" })),
    promptLength,
    addToHistory: (value, mode) => controller.addHistory(value, mode),
    resetHistoryNavigation: () => controller.resetHistory(),
    setMode: (next) => controller.dispatch({ type: next === "shell" ? "mode.shell" : "mode.normal" }),
    setPopover: (popover) => {
      if (!popover) controller.dispatch({ type: "popover.close" })
    },
    newSessionWorktree: () => props.newSessionWorktree,
    onNewSessionWorktreeReset: props.onNewSessionWorktreeReset,
    shouldQueue: props.shouldQueue,
    onQueue: props.onQueue,
    onAbort: props.onAbort,
    onSubmit: props.onSubmit,
    model: props.controls.model.selection,
  })

  const referenceDescription = (reference: ReferenceInfo) =>
    reference.source.type === "git" ? reference.source.repository : reference.source.path
  const references = createMemo(() =>
    sync()
      .data.reference.filter((reference) => !reference.hidden)
      .map((reference) => ({
        id: `reference:${reference.name}`,
        kind: "reference" as const,
        label: `@${reference.name}`,
        path: reference.path,
        description: reference.description ?? referenceDescription(reference),
        mention: {
          type: "file" as const,
          path: reference.path,
          content: `@${reference.name}`,
          start: 0,
          end: 0,
          mime: "application/x-directory",
          filename: reference.name,
        },
      })),
  )
  const resources = createMemo(() =>
    Object.values(sync().data.mcp_resource).map((resource) => ({
      id: `resource:${resource.server}:${resource.uri}`,
      kind: "resource" as const,
      label: `@${resource.name}`,
      path: resource.uri,
      description: resource.description,
      mention: {
        type: "file" as const,
        path: resource.uri,
        content: `@${resource.name}`,
        start: 0,
        end: 0,
        mime: resource.mimeType ?? "text/plain",
        filename: resource.name,
        url: resource.uri,
        source: {
          type: "resource" as const,
          text: { value: `@${resource.name}`, start: 0, end: resource.name.length + 1 },
          clientName: resource.server,
          uri: resource.uri,
        },
      },
      resource,
    })),
  )
  const context = createMemo<PromptInputV2Suggestion[]>(() => [
    ...references(),
    ...props.controls.agents.available
      .filter((agent) => !agent.hidden && agent.mode !== "primary")
      .map((agent) => ({
        id: `agent:${agent.name}`,
        kind: "agent" as const,
        label: `@${agent.name}`,
        mention: { type: "agent" as const, name: agent.name, content: `@${agent.name}`, start: 0, end: 0 },
      })),
    ...resources(),
    ...recent().map((path) => ({
      id: `file:${path}`,
      kind: "file" as const,
      label: path,
      path,
      recent: true,
      mention: { type: "file" as const, path, content: `@${path}`, start: 0, end: 0 },
    })),
  ])
  const slashCommands = createMemo(() => [
    ...skills
      .installed()
      .filter(
        (skill) =>
          !sync()
            .data.command.some((item) => item.name === skill.slash) &&
          !command.options.some((item) => item.slash === skill.slash),
      )
      .map((skill) => ({
        id: `skills.${skill.id}`,
        trigger: skill.slash,
        title: skill.name,
        description: skill.tagline,
        type: "custom" as const,
      })),
    ...sync().data.command.map((item) => ({
      id: `custom.${item.name}`,
      trigger: item.name,
      title: item.name,
      description: item.description,
      type: "custom" as const,
    })),
    ...command.options
      .filter((item) => !item.disabled && !item.id.startsWith("suggested.") && item.slash)
      .map((item) => ({
        id: item.id,
        trigger: item.slash!,
        title: item.title,
        description: item.description,
        type: "builtin" as const,
      })),
  ])
  const commands = createMemo<PromptInputV2Suggestion[]>(() =>
    slashCommands().map((item) => ({
      id: item.id,
      kind: "command",
      label: `/${item.trigger}`,
      trigger: item.trigger,
      title: item.title,
      description: item.description,
      keybind: command.keybindParts(item.id),
    })),
  )
  const variants = createMemo(() => ["default", ...props.controls.model.selection.variant.list()])
  const controller = createPromptInputV2Controller({
    store: () => prompt.capture().store,
    state: interaction,
    identity: () => prompt.capture(),
    history: {
      entries: (mode) =>
        history.entries(mode).map((value) => {
          const entry = normalizePromptHistoryEntry(value)
          return { prompt: entry.prompt, metadata: entry.comments }
        }),
      add: (value, mode) => history.add(value, mode, mode === "shell" ? [] : historyComments()),
      capture: historyComments,
      restore: (metadata) => restoreHistoryComments(metadata as PromptHistoryComment[]),
    },
    commands,
    context,
    searchContextFiles: async (query) =>
      (await files.searchFilesAndDirectories(query)).map((path) => ({
        id: `file:${path}`,
        kind: "file",
        label: path,
        path,
        mention: { type: "file", path, content: `@${path}`, start: 0, end: 0 },
      })),
    onContextRemove(item) {
      if (item?.commentID) comments.remove(item.path, item.commentID)
    },
    openAttachment: (attachment) =>
      dialog.show(() => <ImagePreview src={attachment.blob.url} alt={attachment.filename} />),
    openContext(key) {
      const item = controller.contextItem(key)
      if (item) openComment(item, props, sync, layout, files, comments)
    },
    onEditor(element) {
      editor = element as HTMLDivElement
      const onTyping = () => notifyAdUserTyping()
      editor.addEventListener("input", onTyping, { passive: true })
      editor.addEventListener("keydown", onTyping, { passive: true })
      editor.addEventListener("compositionupdate", onTyping, { passive: true })
      editor.addEventListener("paste", onTyping, { passive: true })
      onCleanup(() => {
        editor?.removeEventListener("input", onTyping)
        editor?.removeEventListener("keydown", onTyping)
        editor?.removeEventListener("compositionupdate", onTyping)
        editor?.removeEventListener("paste", onTyping)
      })
      props.ref?.(editor)
    },
    hasExtraContent: () => skills.selected().length > 0,
    onSuggestionSelect(item) {
      if (item.kind !== "command") return

      if (item.id.startsWith("skills.")) {
        const skill = skills.installed().find((entry) => `skills.${entry.id}` === item.id)
        if (!skill) return
        return () => {
          skills.attach(skill.id)
          const existingImages = prompt.current().filter((part): part is ImageAttachmentPart => part.type === "image")
          prompt.capture().set([{ type: "text", content: "", start: 0, end: 0 }, ...existingImages], 0)
          requestAnimationFrame(() => editor?.focus())
        }
      }

      const selected = slashCommands().find((entry) => entry.id === item.id)
      if (!selected || selected.type === "custom") return
      return () => command.trigger(selected.id, "slash")
    },
    attachments: {
      picker: platform.openAttachmentPickerDialog,
      directory: () => sdk().directory,
      isDialogActive: () => !!dialog.active,
      warn: () =>
        showToast({
          title: language.t("prompt.toast.pasteUnsupported.title"),
          description: language.t("prompt.toast.pasteUnsupported.description"),
        }),
      duplicate: () => showToast({ title: language.t("prompt.toast.attachmentDuplicate.title") }),
      onError: (error) =>
        showToast({
          variant: "error",
          title: language.t("common.requestFailed"),
          description: error instanceof Error ? error.message : String(error),
        }),
      readClipboardImage: platform.readClipboardImage,
      getPathForFile: platform.getPathForFile,
      store: platform.draftStore?.putBlob,
    },
    view: {
      placeholder: designPlaceholder,
      get agent() {
        return props.controls.agents.visible && props.controls.agents.options.length > 0
          ? {
              options: () => props.controls.agents.options.map((name) => ({ id: name, label: name })),
              current: () => props.controls.agents.current,
              onSelect: (value: string) => props.controls.agents.select(value),
              keybind: () => command.keybindParts("agent.cycle"),
            }
          : undefined
      },
      variant: {
        options: () => variants().map((value) => ({ id: value, label: value })),
        current: () => props.controls.model.selection.variant.current() ?? "default",
        onSelect: (value) => props.controls.model.selection.variant.set(value === "default" ? undefined : value),
        keybind: () => command.keybindParts("model.variant.cycle"),
      },
      submit: {
        stopping,
        working,
        onSubmit: () => void submission.handleSubmit(new Event("submit")),
        onStop: () => void submission.abort(),
      },
    },
  })
  Object.defineProperty(controller, "model", { get: () => props.controls.model })
  Object.defineProperty(controller, "agents", { get: () => props.controls.agents })

  command.register("prompt-input", () => [
    {
      id: "file.attach",
      title: language.t("prompt.action.attachFile"),
      category: language.t("command.category.file"),
      keybind: "mod+u",
      disabled: controller.state.mode !== "normal",
      onSelect: () => controller.attach(),
    },
    {
      id: "prompt.mode.shell",
      title: language.t("command.prompt.mode.shell"),
      category: language.t("command.category.session"),
      keybind: "mod+shift+x",
      disabled: controller.state.mode === "shell",
      onSelect: () => controller.dispatch({ type: "mode.shell" }),
    },
    {
      id: "prompt.mode.normal",
      title: language.t("command.prompt.mode.normal"),
      category: language.t("command.category.session"),
      keybind: "mod+shift+e",
      disabled: controller.state.mode === "normal",
      onSelect: () => controller.dispatch({ type: "mode.normal" }),
    },
  ])

  createEffect(
    on(
      () => props.edit?.id,
      (id) => {
        const edit = props.edit
        if (!id || !edit) return
        prompt.context.items().forEach((item) => prompt.context.remove(item.key))
        edit.context.forEach((item) =>
          prompt.context.add({
            type: item.type,
            path: item.path,
            selection: item.selection,
            comment: item.comment,
            commentID: item.commentID,
            commentOrigin: item.commentOrigin,
            preview: item.preview,
          }),
        )
        controller.dispatch({ type: "mode.normal" })
        controller.resetHistory()
        prompt.set(edit.prompt, promptLength(edit.prompt))
        controller.restoreFocus()
        props.onEditLoaded?.()
      },
      { defer: true },
    ),
  )

  const appendDictation = (spoken: string) => {
    const clean = spoken.trim()
    if (!clean) return
    const current = prompt.current()
    const currentText = current.map((p) => ("content" in p ? p.content : "")).join("")
    const needsSpace = currentText.length > 0 && !/\s$/.test(currentText)
    const addition = `${needsSpace ? " " : ""}${clean}`
    const next = [...current]
    const last = next[next.length - 1]
    if (last && last.type === "text") {
      next[next.length - 1] = {
        ...last,
        content: last.content + addition,
        end: last.end + addition.length,
      }
    } else {
      const start = currentText.length
      next.push({ type: "text", content: addition, start, end: start + addition.length })
    }
    prompt.set(next, promptLength(next))
    controller.restoreFocus()
  }

  onCleanup(
    pet.registerPromptResponder({
      submitPrompt: async (text) => {
        const clean = text.trim()
        if (!clean) return
        controller.dispatch({ type: "mode.normal" })
        prompt.set([{ type: "text", content: clean, start: 0, end: clean.length }], clean.length)
        await submission.handleSubmit(new Event("submit"))
      },
      stopGeneration: () => submission.abort(),
    }),
  )

  return Object.assign(controller, { appendDictation }) as PromptInputV2ComposerController
}

function PromptInputV2AgentControl(props: {
  agents: PromptInputV2ComposerController["agents"]
  title: string
  keybind: string[]
  onClose: () => void
}) {
  const activeName = () => props.agents.current || props.agents.options[0] || "build"
  const activeMeta = () => getAgentMeta(activeName())
  const availableDescriptions = createMemo(() => {
    const map = new Map<string, string>()
    for (const item of props.agents.available as Array<{ name: string; description?: string }>) {
      if (item.description) map.set(item.name, item.description)
    }
    return map
  })

  const grouped = createMemo(() => {
    const featured: string[] = []
    const rest: string[] = []
    for (const name of props.agents.options) {
      if (getAgentMeta(name)?.featured) featured.push(name)
      else rest.push(name)
    }
    return { featured, rest }
  })

  const renderItem = (name: string) => {
    const meta = getAgentMeta(name)
    const label = formatAgentLabel(name)
    const tagline = meta?.tagline ?? availableDescriptions().get(name) ?? "Workspace agent"
    const accent = meta?.accent ?? "#0284c7"
    const selected = () => activeName() === name
    return (
      <MenuV2.Item
        closeOnSelect
        onSelect={() => {
          props.agents.select(name)
          queueMicrotask(props.onClose)
        }}
        class="prompt-agent-menu-item"
      >
        <span
          aria-hidden="true"
          class="flex size-7 shrink-0 items-center justify-center rounded-lg"
          style={{
            background: `color-mix(in srgb, ${accent} 14%, transparent)`,
            border: `1px solid color-mix(in srgb, ${accent} 28%, transparent)`,
          }}
        >
          <span
            class="size-2.5 rounded-full"
            style={{
              background: accent,
              "box-shadow": selected() ? `0 0 0 3px color-mix(in srgb, ${accent} 26%, transparent)` : undefined,
            }}
          />
        </span>
        <span class="min-w-0 flex-1 flex flex-col gap-0.5">
          <span class="flex items-center justify-between gap-2">
            <span class="truncate text-[12.5px] font-semibold leading-snug text-v2-text-text-base">{label}</span>
            <Show when={meta?.category}>
              {(cat) => (
                <span
                  class="shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.06em]"
                  style={{
                    background: `color-mix(in srgb, ${accent} 11%, transparent)`,
                    color: accent,
                  }}
                >
                  {cat()}
                </span>
              )}
            </Show>
          </span>
          <span class="truncate text-[11.5px] leading-snug text-v2-text-text-muted">{tagline}</span>
        </span>
        <Show when={selected()}>
          <span class="shrink-0 text-v2-icon-icon-accent">
            <Icon name="check" size="small" />
          </span>
        </Show>
      </MenuV2.Item>
    )
  }

  return (
    <Show when={props.agents.visible && props.agents.options.length > 0}>
      <MenuV2 gutter={8} placement="top-start">
        <TooltipV2
          placement="top"
          gutter={4}
          value={
            <>
              {props.title}
              <Show when={props.keybind.length > 0}>
                <KeybindV2 keys={props.keybind} variant="neutral" />
              </Show>
            </>
          }
        >
          <MenuV2.Trigger
            as={ButtonV2}
            variant="ghost-muted"
            size="normal"
            class="prompt-agent-trigger min-w-0 max-w-[180px] justify-start gap-1.5 ![font-weight:500] group"
            data-action="prompt-agent"
            data-control-type="popover"
          >
            <span
              aria-hidden="true"
              class="size-2 shrink-0 rounded-full transition-transform duration-150 group-hover:scale-110"
              style={{
                background: activeMeta()?.accent ?? "#0284c7",
                "box-shadow": `0 0 0 2.5px color-mix(in srgb, ${activeMeta()?.accent ?? "#0284c7"} 22%, transparent)`,
              }}
            />
            <span class="truncate leading-4">{formatAgentLabel(activeName())}</span>
            <span class="-ml-0.5 -mr-0.5 flex shrink-0 opacity-70">
              <Icon name="chevron-down" />
            </span>
          </MenuV2.Trigger>
        </TooltipV2>
        <MenuV2.Portal>
          <MenuV2.Content class="prompt-agent-menu-content">
            <Show when={grouped().featured.length > 0}>
              <div class="px-2.5 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-v2-text-text-faint">
                Premade Specialists
              </div>
              <For each={grouped().featured}>{(name) => renderItem(name)}</For>
            </Show>
            <Show when={grouped().rest.length > 0}>
              <Show when={grouped().featured.length > 0}>
                <MenuV2.Separator class="my-1.5" />
              </Show>
              <div class="px-2.5 pt-1 pb-1 text-[10px] font-bold uppercase tracking-[0.12em] text-v2-text-text-faint">
                Workspace & Custom Agents
              </div>
              <For each={grouped().rest}>{(name) => renderItem(name)}</For>
            </Show>
          </MenuV2.Content>
        </MenuV2.Portal>
      </MenuV2>
    </Show>
  )
}

function PromptInputV2SkillSubPills() {
  const skills = useSkills()
  const selected = createMemo(() => skills.selected())

  return (
    <Show when={selected().length > 0}>
      <div class="prompt-skill-subpills" aria-label="Active skills and plugins">
        <For each={selected()}>
          {(item) => {
            const isPlugin = () => item.kind === "plugin"
            return (
              <TooltipV2
                placement="top"
                gutter={6}
                value={
                  <div class="flex max-w-[260px] flex-col gap-0.5">
                    <span class="font-semibold">
                      /{item.slash} · {isPlugin() ? "Plugin" : "Skill"}
                    </span>
                    <span class="text-[11px] opacity-85">{item.tagline}</span>
                  </div>
                }
              >
                <span class="prompt-skill-subpill" data-kind={isPlugin() ? "plugin" : "skill"}>
                  <span class="prompt-skill-subpill__dot" aria-hidden="true" />
                  <span class="prompt-skill-subpill__name">{item.name}</span>
                  <span class="prompt-skill-subpill__tag">{isPlugin() ? "PLUGIN" : "SKILL"}</span>
                  <button
                    type="button"
                    class="prompt-skill-subpill__remove"
                    aria-label={`Remove ${item.name}`}
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      skills.detach(item.id)
                    }}
                  >
                    ×
                  </button>
                </span>
              </TooltipV2>
            )
          }}
        </For>
      </div>
    </Show>
  )
}

function PromptInputV2ModelControl(props: {
  loading: boolean
  paid: boolean
  title: string
  keybind: string[]
  model: PromptInputV2ComposerController["model"]["selection"]
  providerID?: string
  modelName: string
  onClose: () => void
  onSync: () => Promise<void>
  onUnpaidClick: () => void
}) {
  const shouldAnimate = createMemo<boolean>((previous) => previous ?? props.loading)
  const activeVariantLabel = createMemo(() => {
    const current = props.model.variant?.current?.()
    if (!current || current === "default") return ""
    return current.charAt(0).toUpperCase() + current.slice(1)
  })
  const content = () => (
    <>
      <Show when={props.providerID}>
        {(providerID) => (
          <ProviderIcon
            id={providerID()}
            class="size-4 shrink-0 opacity-40 group-hover:opacity-100 transition-opacity duration-150"
          />
        )}
      </Show>
      <span class="truncate leading-4">{props.modelName}</span>
      <Show when={activeVariantLabel()}>
        {(label) => (
          <span class="shrink-0 rounded bg-black/[0.05] px-1 py-0.5 text-[10px] font-medium leading-none text-text-weak">
            {label()}
          </span>
        )}
      </Show>
      <span class="-ml-0.5 -mr-1 flex shrink-0">
        <Icon name="chevron-down" />
      </span>
    </>
  )
  return (
    <Show when={!props.loading}>
      <TooltipV2
        placement="top"
        gutter={4}
        value={
          <>
            {props.title}
            <KeybindV2 keys={props.keybind} variant="neutral" />
          </>
        }
      >
        <ModelSelectorPopoverV2
          model={props.model}
          trigger={(triggerProps) => (
            <ButtonV2
              {...triggerProps}
              variant="ghost-muted"
              size="normal"
              style={{ height: "28px" }}
              class="prompt-model-trigger min-w-0 max-w-[220px] shrink overflow-hidden justify-start ![font-weight:440] group"
              classList={{ "animate-in fade-in": shouldAnimate() }}
              data-action="prompt-model"
              data-control-type="popover"
            >
              {content()}
            </ButtonV2>
          )}
          onClose={props.onClose}
          onSync={props.onSync}
        />
      </TooltipV2>
    </Show>
  )
}

function openComment(
  item: { path: string; commentID?: string; commentOrigin?: "review" | "file" },
  props: PromptInputV2ControllerProps,
  sync: ReturnType<typeof useSync>,
  layout: ReturnType<typeof useLayout>,
  files: ReturnType<typeof useFile>,
  comments: ReturnType<typeof useComments>,
) {
  if (!item.commentID) return
  const focus = { file: item.path, id: item.commentID }
  comments.setActive(focus)
  const queueFocus = (attempts = 6) => {
    requestAnimationFrame(() => {
      comments.setFocus({ ...focus })
      if (attempts <= 0) return
      requestAnimationFrame(() => {
        const current = comments.focus()
        if (current?.file === focus.file && current.id === focus.id) queueFocus(attempts - 1)
      })
    })
  }
  const diffs = props.controls.session.id ? sync().data.session_diff[props.controls.session.id] : undefined
  const review =
    item.commentOrigin === "review" || (item.commentOrigin !== "file" && diffs?.some((diff) => diff.file === item.path))
  if (!props.controls.session.reviewPanel.opened()) props.controls.session.reviewPanel.open()
  if (review) {
    layout.fileTree.setTab("changes")
    props.controls.session.tabs.setActive("review")
    queueFocus()
    return
  }
  layout.fileTree.setTab("all")
  const tab = files.tab(item.path)
  void props.controls.session.tabs.open(tab)
  props.controls.session.tabs.setActive(tab)
  void Promise.resolve(files.load(item.path)).finally(() => queueFocus())
}
