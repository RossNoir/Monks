import { useState } from 'react'

interface Props {
  onCreate: (title: string) => void
  onCancel: () => void
}

export default function NewProjectDialog({ onCreate, onCancel }: Props): JSX.Element {
  const [title, setTitle] = useState('')

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>New Project</h2>
        <label>
          Title
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. My Bit About Parking"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && title.trim()) onCreate(title.trim())
            }}
          />
        </label>
        <div className="modal-actions">
          <button onClick={onCancel}>Cancel</button>
          <button className="primary" disabled={!title.trim()} onClick={() => onCreate(title.trim())}>
            Choose Location&hellip;
          </button>
        </div>
      </div>
    </div>
  )
}
