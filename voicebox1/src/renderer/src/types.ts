// Mirrors the project.json shape produced by voicebox1/backend/project_store.py

export interface CharacterSettings {
  refAudio: string
  refText: string
  speed: number
  seed: number
}

export interface AudioSettings {
  introFile: string
  enderFile: string
  dialogueDelaySec: number
  nfeStep: number
  cfgStrength: number
}

export interface DialogueLine {
  id: string
  type: 'dialogue'
  speaker: string
  text: string
  seed: number | null
  speed: number | null
  nfeStep: number | null
  cfgStrength: number | null
  takeFile: string | null
  takeUpdatedAt: number | null
  editedAt: number
}

export interface LaughLine {
  id: string
  type: 'laugh'
}

export type ScriptLine = DialogueLine | LaughLine

export interface Project {
  version: number
  title: string
  createdAt: number
  updatedAt: number
  characters: Record<string, CharacterSettings>
  audioSettings: AudioSettings
  lines: ScriptLine[]
  /** Absolute path to the project folder; attached by the main process at the IPC boundary, not part of project.json itself. */
  dir: string
}

export function isDialogueLine(line: ScriptLine): line is DialogueLine {
  return line.type === 'dialogue'
}

export function lineIsStale(line: DialogueLine): boolean {
  if (!line.takeFile) return true
  if (line.takeUpdatedAt === null) return true
  return line.editedAt > line.takeUpdatedAt
}

export interface ProgressEvent {
  event: 'progress'
  method: string
  lineId?: string
}

export interface EditLineParams {
  lineId: string
  text?: string
  speaker?: string
  seed?: number
  speed?: number
  nfeStep?: number
  cfgStrength?: number
}

export interface GenerateScriptParams {
  model: string
  topic: string
}

export type DiscardAction = 'saved' | 'discarded' | 'cancelled'
