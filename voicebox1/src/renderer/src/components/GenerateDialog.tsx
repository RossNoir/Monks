import { useEffect, useState } from 'react'

interface Props {
  onGenerate: (params: { model: string; topic: string }) => void
  onCancel: () => void
  generating: boolean
}

export default function GenerateDialog({ onGenerate, onCancel, generating }: Props): JSX.Element {
  const [models, setModels] = useState<string[]>([])
  const [model, setModel] = useState('')
  const [topic, setTopic] = useState('')
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    window.api
      .listOllamaModels()
      .then((names) => {
        setModels(names)
        if (names.length > 0) setModel(names[0])
      })
      .catch((err: Error) => setLoadError(err.message))
  }, [])

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Generate Script</h2>

        {loadError && <div style={{ color: 'var(--danger)', fontSize: 12 }}>{loadError}</div>}

        <label>
          Model
          <select value={model} onChange={(e) => setModel(e.target.value)} disabled={generating}>
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>

        <label>
          Topic (optional)
          <textarea
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="What should the skit be about?"
            disabled={generating}
          />
        </label>

        <div className="modal-actions">
          <button onClick={onCancel} disabled={generating}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={!model || generating}
            onClick={() => onGenerate({ model, topic })}
          >
            {generating ? 'Generating…' : 'Generate'}
          </button>
        </div>
      </div>
    </div>
  )
}
