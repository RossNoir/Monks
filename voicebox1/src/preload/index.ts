import { contextBridge, ipcRenderer } from 'electron'

const api = {
  listOllamaModels: (): Promise<string[]> => ipcRenderer.invoke('ollama:models'),

  newProject: (title: string) => ipcRenderer.invoke('project:new', title),
  openProject: () => ipcRenderer.invoke('project:open'),
  saveProject: () => ipcRenderer.invoke('project:save'),
  getProject: () => ipcRenderer.invoke('project:get'),
  confirmDiscardIfDirty: () => ipcRenderer.invoke('project:confirmDiscardIfDirty'),
  setDirty: (dirty: boolean): void => ipcRenderer.send('app:setDirty', dirty),

  generateScript: (params: { model: string; topic: string }) =>
    ipcRenderer.invoke('script:generate', params),

  editLine: (params: {
    lineId: string
    text?: string
    speaker?: string
    seed?: number
    speed?: number
    nfeStep?: number
    cfgStrength?: number
  }) => ipcRenderer.invoke('line:edit', params),

  synthesizeLine: (lineId: string) => ipcRenderer.invoke('line:synthesize', lineId),

  renderProject: () => ipcRenderer.invoke('project:render'),

  onProgress: (callback: (event: Record<string, unknown>) => void): (() => void) => {
    const listener = (_e: Electron.IpcRendererEvent, data: Record<string, unknown>): void =>
      callback(data)
    ipcRenderer.on('worker:progress', listener)
    return () => ipcRenderer.removeListener('worker:progress', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type VoiceboxApi = typeof api
