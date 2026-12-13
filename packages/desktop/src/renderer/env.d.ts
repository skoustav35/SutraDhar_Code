import type { ElectronAPI } from "../preload/types"

declare global {
  interface Window {
    api: ElectronAPI
    adviverse?: {
      openExternal: (url: string) => Promise<void>
      fetchDisplayAd?: (req: Record<string, unknown>) => Promise<{
        ok: boolean
        status: number
        strategy?: "web" | "app" | "terminal"
        tokenUsed?: string
        noFillReason?: string
        contentType?: string
        body?: Record<string, unknown> | null
        html?: string
        attempts?: ReadonlyArray<{
          token: string
          strategy: string
          status: number
          noFillReason?: string
          error?: string
        }>
      }>
      beacon?: (url: string, refererOrigin?: string) => Promise<boolean>
    }
    __SUTRADHAR__?: {
      deepLinks?: string[]
    }
  }
}
