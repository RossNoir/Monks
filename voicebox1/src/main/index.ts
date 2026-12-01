import { app, BrowserWindow, dialog, ipcMain, IpcMainInvokeEvent } from 'electron'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { PythonWorker, WorkerProgressEvent } from './pythonWorker'

// voicebox1/ is the app root when running `electron-vite dev`/`preview` from
// that directory; the backend lives alongside it at voicebox1/backend.
const APP_ROOT = process.cwd()
const BACKEND_DIR = join(APP_ROOT, 'backend')
const PYTHON_EXECUTABLE = process.env.VOICEBOX_PYTHON || 'python'

let mainWindow: BrowserWindow | null = null
let worker: PythonWorker | null = null

let currentProjectDir: string | null = null
let currentProjectTitle: string | null = null
let isDirty = false

function sanitizeFolderName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'Untitled'
}

function broadcastProgress(evt: WorkerProgressEvent): void {
  mainWindow?.webContents.send('worker:progress', evt)
}

function requireWorker(): PythonWorker {
  if (!worker) throw new Error('Python worker is not running')
  return worker
}

function requireProjectDir(): string {
  if (!currentProjectDir) throw new Error('No project is open')
  return currentProjectDir
}

/** Save/Don't Save/Cancel prompt, only shown if there are unsaved changes. */
async function confirmDiscardIfDirty(): Promise<'saved' | 'discarded' | 'cancelled'> {
  if (!isDirty || !mainWindow) return 'discarded'

  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    buttons: ['Save', "Don't Save", 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    message: `Save changes to "${currentProjectTitle}" before closing it?`,
    detail: 'Your changes will be lost if you don’t save them.'
  })

  if (response === 0) {
    await requireWorker().call('save_project', { dir: requireProjectDir() })
    isDirty = false
    return 'saved'
  }
  if (response === 1) {
    isDirty = false
    return 'discarded'
  }
  return 'cancelled'
}

function registerIpcHandlers(): void {
  ipcMain.handle('ollama:models', async () => {
    const result = await requireWorker().call<{ models: string[] }>('list_ollama_models')
    return result.models
  })

  ipcMain.handle('project:confirmDiscardIfDirty', () => confirmDiscardIfDirty())

  ipcMain.handle('project:new', async (_e: IpcMainInvokeEvent, title: string) => {
    const outcome = await confirmDiscardIfDirty()
    if (outcome === 'cancelled') return null

    const parent = await dialog.showOpenDialog(mainWindow!, {
      title: 'Choose a location for the new project',
      properties: ['openDirectory', 'createDirectory']
    })
    if (parent.canceled || parent.filePaths.length === 0) return null

    const dir = join(parent.filePaths[0], `${sanitizeFolderName(title)}.voicebox`)
    if (existsSync(dir)) {
      dialog.showErrorBox('Project already exists', `A project already exists at:\n${dir}`)
      return null
    }

    const project = await requireWorker().call<object>('new_project', { dir, title })
    currentProjectDir = dir
    currentProjectTitle = title
    isDirty = false
    return { ...project, dir }
  })

  ipcMain.handle('project:open', async () => {
    const outcome = await confirmDiscardIfDirty()
    if (outcome === 'cancelled') return null

    const picked = await dialog.showOpenDialog(mainWindow!, {
      title: 'Open a voicebox project',
      properties: ['openDirectory']
    })
    if (picked.canceled || picked.filePaths.length === 0) return null

    const dir = picked.filePaths[0]
    if (!existsSync(join(dir, 'project.json'))) {
      dialog.showErrorBox('Not a voicebox project', `No project.json found in:\n${dir}`)
      return null
    }

    const project = await requireWorker().call<{ title: string }>('open_project', { dir })
    currentProjectDir = dir
    currentProjectTitle = project.title
    isDirty = false
    return { ...project, dir }
  })

  ipcMain.handle('project:save', async () => {
    const dir = requireProjectDir()
    const result = await requireWorker().call('save_project', { dir })
    isDirty = false
    return result
  })

  ipcMain.handle('project:get', async () => {
    if (!currentProjectDir) return null
    const project = await requireWorker().call<object>('get_project', { dir: currentProjectDir })
    return { ...project, dir: currentProjectDir }
  })

  ipcMain.handle(
    'script:generate',
    async (_e: IpcMainInvokeEvent, params: { model: string; topic: string }) => {
      const dir = requireProjectDir()
      const project = await requireWorker().call<object>('generate_script', { dir, ...params })
      isDirty = true
      return { ...project, dir }
    }
  )

  ipcMain.handle(
    'line:edit',
    async (
      _e: IpcMainInvokeEvent,
      params: {
        lineId: string
        text?: string
        speaker?: string
        seed?: number
        speed?: number
        nfeStep?: number
        cfgStrength?: number
      }
    ) => {
      const dir = requireProjectDir()
      const line = await requireWorker().call('edit_line', { dir, ...params })
      isDirty = true
      return line
    }
  )

  // Take audio is written to disk immediately regardless of save state, so
  // this intentionally does not set isDirty.
  ipcMain.handle('line:synthesize', async (_e: IpcMainInvokeEvent, lineId: string) => {
    const dir = requireProjectDir()
    return requireWorker().call('synthesize_line', { dir, lineId })
  })

  ipcMain.handle('project:render', async () => {
    const dir = requireProjectDir()
    return requireWorker().call('render_project', { dir })
  })

  ipcMain.on('app:setDirty', (_e, dirty: boolean) => {
    isDirty = dirty
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('close', (e) => {
    if (!isDirty) return
    e.preventDefault()
    confirmDiscardIfDirty().then((outcome) => {
      if (outcome !== 'cancelled') {
        isDirty = false
        mainWindow?.destroy()
      }
    })
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  worker = new PythonWorker(BACKEND_DIR, PYTHON_EXECUTABLE, broadcastProgress)
  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  worker?.dispose()
  if (process.platform !== 'darwin') app.quit()
})
