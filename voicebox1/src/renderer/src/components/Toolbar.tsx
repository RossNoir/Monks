interface Props {
  title: string | null
  dirty: boolean
  hasProject: boolean
  rendering: boolean
  onNew: () => void
  onOpen: () => void
  onSave: () => void
  onGenerateClick: () => void
  onRender: () => void
}

export default function Toolbar({
  title,
  dirty,
  hasProject,
  rendering,
  onNew,
  onOpen,
  onSave,
  onGenerateClick,
  onRender
}: Props): JSX.Element {
  return (
    <div className="toolbar">
      <button onClick={onNew}>New</button>
      <button onClick={onOpen}>Open</button>
      <button onClick={onSave} disabled={!hasProject || !dirty}>
        Save
      </button>
      <button onClick={onGenerateClick} disabled={!hasProject}>
        Generate Script&hellip;
      </button>
      <button className="primary" onClick={onRender} disabled={!hasProject || rendering}>
        {rendering ? 'Rendering…' : 'Render Skit'}
      </button>

      <span className="title">
        {title ? `${title}${dirty ? ' *' : ''}` : 'No project open'}
      </span>

      <div className="spacer" />
    </div>
  )
}
