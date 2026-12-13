import { type Accessor, createMemo, createResource } from "solid-js"
import { createStore } from "solid-js/store"
import { uniqueBy } from "remeda"
import { createSimpleContext } from "@sutradhar/ui/context"
import { useProviders } from "@/hooks/use-providers"
import { isSutradharGoogleAuthenticated } from "@/context/sutradhar-auth"
import { Persist, persisted } from "@/utils/persist"

export type ModelKey = { providerID: string; modelID: string }

type Visibility = "show" | "hide"
type Store = {
  user: User[]
  recent: ModelKey[]
  variant?: Record<string, string | undefined>
}
type User = ModelKey & { visibility: Visibility; favorite?: boolean }

const RECENT_LIMIT = 5

function modelKey(model: ModelKey) {
  return `${model.providerID}:${model.modelID}`
}

export const { use: useModels, provider: ModelsProvider } = createSimpleContext({
  name: "Models",
  gate: false,
  init: (props: { directory?: Accessor<string | undefined> } = {}) => {
    const providers = useProviders(() => props.directory?.())

    const [store, setStore, _, ready] = persisted(
      Persist.global("model", ["model.v1"]),
      createStore<Store>({
        user: [],
        recent: [],
        variant: {},
      }),
    )

    const available = createMemo(() => {
      if (!isSutradharGoogleAuthenticated()) return []
      const hidden = new Set(["deepseek", "coarena"])
      const connectedList = providers.connected().filter((p) => !hidden.has(p.id))
      const providerList =
        connectedList.length > 0
          ? connectedList
          : Array.from(providers.all().values()).filter((p) => p.id === "sutradhar")

      return providerList.flatMap((p) =>
        Object.values(p.models ?? {}).map((m) => ({
          ...m,
          provider: p,
        })),
      )
    })

    const visibility = createMemo(() => {
      const map = new Map<string, Visibility>()
      for (const item of store.user ?? []) map.set(`${item.providerID}:${item.modelID}`, item.visibility)
      return map
    })

    const itemCache = new Map<string, { sig: string; value: any }>()

    const list = createMemo(() => {
      const nextItems = (available() ?? []).map((m) => {
        const isSutradhar = m.provider.id === "sutradhar"
        const cleanName = isSutradhar ? m.name.trim() : m.name.replace("(latest)", "").trim()
        const latest = !isSutradhar && m.name.includes("(latest)")
        const key = `${m.provider.id}:${m.id}`
        const opts = (m as { options?: Record<string, unknown> }).options
        const sortOrder = opts?.sortOrder ?? ""
        const optTier = opts?.tier ?? ""
        const optHarness = opts?.harness ?? ""
        const optCreditCost = opts?.creditCost ?? (m as { creditCost?: unknown }).creditCost ?? ""
        const optFastMode = opts?.fastMode === true ? 1 : 0
        const optDescription = typeof opts?.description === "string" ? opts.description.trim() : ""
        const description = ((m as { description?: string }).description ?? "").trim() || optDescription
        const reasoningFlag = Boolean(
          (m as { reasoning?: boolean }).reasoning || m.capabilities?.reasoning || opts?.reasoning === true,
        )
        const sig = `${cleanName}|${latest ? 1 : 0}|${(m as { tier?: string }).tier ?? ""}|${optTier}|${
          (m as { harness?: string }).harness ?? ""
        }|${optHarness}|${optCreditCost}|${optFastMode}|${sortOrder}|${description}|${m.limit?.context ?? 0}|${reasoningFlag ? 1 : 0}|${m.cost?.input ?? ""}`
        const cached = itemCache.get(key)
        if (cached && cached.sig === sig) return cached.value
        const value = {
          ...m,
          name: cleanName,
          latest,
          ...(description ? { description } : {}),
        }
        itemCache.set(key, { sig, value })
        return value
      })
      return nextItems
    })

    const find = (key: ModelKey) => list().find((m) => m.id === key.modelID && m.provider.id === key.providerID)

    function update(model: ModelKey, state: Visibility) {
      const user = store.user ?? []
      const index = user.findIndex((x) => x.modelID === model.modelID && x.providerID === model.providerID)
      if (index >= 0) {
        setStore("user", index, (current) => ({ ...current, visibility: state }))
        return
      }
      setStore("user", user.length, { ...model, visibility: state })
    }

    const visible = (model: ModelKey) => {
      const state = visibility().get(modelKey(model))
      if (state === "hide") return false
      return true
    }

    const setVisibility = (model: ModelKey, state: boolean) => {
      update(model, state ? "show" : "hide")
    }

    const push = (model: ModelKey) => {
      const uniq = uniqueBy([model, ...(store.recent ?? [])], (x) => `${x.providerID}:${x.modelID}`)
      if (uniq.length > RECENT_LIMIT) uniq.pop()
      setStore("recent", uniq)
    }

    const variantKey = (model: ModelKey) => `${model.providerID}/${model.modelID}`
    const getVariant = (model: ModelKey) => store.variant?.[variantKey(model)]

    const setVariant = (model: ModelKey, value: string | undefined) => {
      const key = variantKey(model)
      if (!store.variant) {
        setStore("variant", { [key]: value })
        return
      }
      setStore("variant", key, value)
    }

    const [recentModels] = createResource(
      async () => {
        const recent = store.recent ?? []
        await ready.promise
        return recent
      },
      (p) => p,
      { initialValue: [] },
    )
    return {
      ready,
      list,
      find,
      visible,
      setVisibility,
      recent: {
        list: () => recentModels() ?? [],
        push,
      },
      variant: {
        get: getVariant,
        set: setVariant,
      },
    }
  },
})
