import { useEffect, useState } from 'react'
import Toolbar from './components/Toolbar'
import LineRow from './components/LineRow'
import GenerateDialog from './components/GenerateDialog'
import NewProjectDialog from './components/NewProjectDialog'
import { DialogueLine, EditLineParams, Project, isDialogueLine } from './types'

export default function App(): JSX.Element {
  const [project, setProject] = useState<Project | null>(null)
  const [dirty, setDirty] = useState(false)
  const [showNewDialog, setShowNewDialog] = useState(false)
  const [showGenerateDialog, setShowGenerateDialog] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [rendering, setRendering] = useState(false)
  const [synthesizingLineId, setSynthesizingLineId] = useState<string | null>(null)
  const [status, setStatus] = useState('')

  useEffect(() => {
    window.api.setDirty(dirty)
  }, [dirty])

  useEffect(() => {
    return window.api.onProgress((evt) => {
      if (evt.method === 'render_project' && evt.lineId) {
        setStatus(`Synthesizing ${evt.lineId}…`)
      }
    })
  }, [])

  async function handleNewProject(title: string): Promise<void> {
    const created = await window.api.newProject(title)
    setShowNewDialog(false)
    if (created) {
      setProject(created as Project)
      setDirty(false)
      setStatus('')
    }
  }

  async function handleOpenProject(): Promise<void> {
    const opened = await window.api.openProject()
    if (opened) {
      setProject(opened as Project)
      setDirty(false)
      setStatus('')
    }
  }

  async function handleSave(): Promise<void> {
    await window.api.saveProject()
    setDirty(false)
  }

  async function handleGenerate(params: { model: string; topic: string }): Promise<void> {
    setGenerating(true)
    try {
      const updated = await window.api.generateScript(params)
      setProject(updated as Project)
      setDirty(true)
      setShowGenerateDialog(false)
    } finally {
      setGenerating(false)
    }
  }

  async function handleEditLine(lineId: string, patch: Omit<EditLineParams, 'lineId'>): Promise<void> {
    const updatedLine = (await window.api.editLine({ lineId, ...patch })) as DialogueLine
    setProject((prev) =>
      prev ? { ...prev, lines: prev.lines.map((l) => (l.id === lineId ? updatedLine : l)) } : prev
    )
    setDirty(true)
  }

  async function handleSynthesize(lineId: string): Promise<void> {
    setSynthesizingLineId(lineId)
    try {
      const updatedLine = (await window.api.synthesizeLine(lineId)) as DialogueLine
      setProject((prev) =>
        prev ? { ...prev, lines: prev.lines.map((l) => (l.id === lineId ? updatedLine : l)) } : prev
      )
    } finally {
      setSynthesizingLineId(null)
    }
  }

  async function handleRender(): Promise<void> {
    setRendering(true)
    setStatus('Rendering…')
    try {
      const result = (await window.api.renderProject()) as { path: string; linesSynthesized: number }
      setStatus(`Rendered -> ${result.path} (${result.linesSynthesized} line(s) re-synthesized)`)
    } catch (err) {
      setStatus(`Render failed: ${(err as Error).message}`)
    } finally {
      setRendering(false)
    }
  }

  return (
    <>
      <Toolbar
        title={project?.title ?? null}
        dirty={dirty}
        hasProject={!!project}
        rendering={rendering}
        onNew={() => setShowNewDialog(true)}
        onOpen={handleOpenProject}
        onSave={handleSave}
        onGenerateClick={() => setShowGenerateDialog(true)}
        onRender={handleRender}
      />

      <div className="script-list">
        {!project && <div className="empty-state">Create a New project or Open an existing one to get started.</div>}

        {project && project.lines.length === 0 && (
          <div className="empty-state">No script yet — click “Generate Script…” to write one.</div>
        )}

        {project?.lines.map((line) =>
          isDialogueLine(line) ? (
            <LineRow
              key={line.id}
              line={line}
              projectDir={project.dir}
              synthesizing={synthesizingLineId === line.id}
              onEdit={(patch) => handleEditLine(line.id, patch)}
              onSynthesize={() => handleSynthesize(line.id)}
            />
          ) : (
            <div key={line.id} className="laugh-row">
              😂 laugh cue
            </div>
          )
        )}
      </div>

      <div className="statusbar">{status || ' '}</div>

      {showNewDialog && (
        <NewProjectDialog onCreate={handleNewProject} onCancel={() => setShowNewDialog(false)} />
      )}

      {showGenerateDialog && (
        <GenerateDialog
          generating={generating}
          onGenerate={handleGenerate}
          onCancel={() => setShowGenerateDialog(false)}
        />
      )}
    </>
  )
}
