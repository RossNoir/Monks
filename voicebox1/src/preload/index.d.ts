import type { VoiceboxApi } from './index'

declare global {
  interface Window {
    api: VoiceboxApi
  }
}
