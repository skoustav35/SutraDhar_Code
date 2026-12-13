import type { ElectronAPI } from "../preload/types"

declare global {
  interface Window {
    api: ElectronAPI
    adviverse?: {
      openExternal: (url: string) => Promise<void>
    }
    __SUTRADHAR__?: {
      deepLinks?: string[]
    }
  }
}
