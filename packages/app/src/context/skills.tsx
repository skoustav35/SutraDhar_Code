import { createSimpleContext } from "@sutradhar/ui/context"
import { createMemo, createSignal } from "solid-js"
import { createStore } from "solid-js/store"
import { Persist, persisted } from "@/utils/persist"
import {
  PREINSTALLED_SKILL_IDS,
  SKILLS_CATALOG,
  isPreinstalledSkill,
  skillActivationPrompt,
  skillByID,
  skillBySlash,
  type SkillCatalogItem,
} from "@/components/skills/catalog"

type SkillsState = {
  /** Catalog id -> install timestamp (ms). */
  installed: Record<string, number>
}

const DefaultState: SkillsState = { installed: {} }

export const { use: useSkills, provider: SkillsProvider } = createSimpleContext({
  name: "Skills",
  init: () => {
    const [store, setStore] = persisted(
      Persist.global("skills.marketplace"),
      createStore<SkillsState>({ ...DefaultState, installed: { ...DefaultState.installed } }),
    )
    const [selectedIds, setSelectedIds] = createSignal<string[]>([])

    const enabled = createMemo(() => new Set([...PREINSTALLED_SKILL_IDS, ...Object.keys(store.installed)]))

    const isInstalled = (id: string) => enabled().has(id)

    const installed = createMemo(() => SKILLS_CATALOG.filter((skill) => enabled().has(skill.id)))

    const available = createMemo(() => SKILLS_CATALOG.filter((skill) => !enabled().has(skill.id)))

    const selected = createMemo(() =>
      selectedIds()
        .map((id) => skillByID(id))
        .filter((item): item is SkillCatalogItem => Boolean(item && enabled().has(item.id))),
    )

    const isSelected = (id: string) => selectedIds().includes(id)

    const attach = (id: string) => {
      if (!enabled().has(id)) return
      setSelectedIds((prev) => (prev.includes(id) ? prev : [...prev, id]))
    }

    const detach = (id: string) => {
      setSelectedIds((prev) => prev.filter((item) => item !== id))
    }

    const toggleAttach = (id: string) => {
      if (!enabled().has(id)) return
      setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
    }

    const clearSelected = () => setSelectedIds([])

    return {
      catalog: () => SKILLS_CATALOG,
      installed,
      available,
      selected,
      selectedIds,
      isSelected,
      attach,
      detach,
      toggleAttach,
      clearSelected,
      isInstalled,
      isBuiltin: isPreinstalledSkill,
      byID: skillByID,
      bySlash: skillBySlash,
      prompt: (skill: SkillCatalogItem) => skillActivationPrompt(skill),
      install(id: string) {
        if (!skillByID(id) || isPreinstalledSkill(id)) return
        setStore("installed", id, Date.now())
      },
      uninstall(id: string) {
        if (!skillByID(id) || isPreinstalledSkill(id)) return
        detach(id)
        setStore("installed", (current) => {
          const next = { ...current }
          delete next[id]
          return next
        })
      },
    }
  },
})
