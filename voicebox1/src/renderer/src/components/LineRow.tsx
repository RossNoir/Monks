import { useEffect, useState } from 'react'
import { DialogueLine, EditLineParams, lineIsStale } from '../types'
import { toFileUrl } from '../fileUrl'

const CHARACTERS = ['JERRY', 'GEORGE', 'ELAINE', 'KRAMER']

interface Props {
  line: DialogueLine
  projectDir: string
  synthesizing: boolean
  onEdit: (patch: Omit<EditLineParams, 'lineId'>) => Promise<void>
  onSynthesize: () => void
}

export default function LineRow({ line, projectDir, synthesizing, onEdit, onSynthesize }: Props): JSX.Element {
  const [text, setText] = useState(line.text)
  const [seed, setSeed] = useState(String(line.seed ?? ''))
  const [speed, setSpeed] = useState(String(line.speed ?? ''))
  const [nfeStep, setNfeStep] = useState(String(line.nfeStep ?? ''))
  const [cfgStrength, setCfgStrength] = useState(String(line.cfgStrength ?? ''))

  // Keep local editing state in sync if the line changes from outside
  // (e.g. a fresh script generation replaced it).
  useEffect(() => {
    setText(line.text)
    setSeed(String(line.seed ?? ''))
    setSpeed(String(line.speed ?? ''))
    setNfeStep(String(line.nfeStep ?? ''))
    setCfgStrength(String(line.cfgStrength ?? ''))
  }, [line.id, line.editedAt])

  const stale = lineIsStale(line)
  const takeUrl = line.takeFile ? toFileUrl(`${projectDir}/${line.takeFile}`) : null

  async function randomizeSeed(): Promise<void> {
    const next = Math.floor(Math.random() * 2_147_483_647)
    setSeed(String(next))
    await onEdit({ seed: next })
    onSynthesize()
  }

  return (
    <div className="line-row">
      <div className="speaker">
        <select value={line.speaker} onChange={(e) => onEdit({ speaker: e.target.value })}>
          {CHARACTERS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div className="text-col">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            if (text !== line.text) onEdit({ text })
          }}
        />
        <div className="params">
          <span>
            seed{' '}
            <input
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
              onBlur={() => {
                const n = Number(seed)
                if (!Number.isNaN(n) && n !== line.seed) onEdit({ seed: n })
              }}
            />
          </span>
          <span>
            speed{' '}
            <input
              value={speed}
              onChange={(e) => setSpeed(e.target.value)}
              onBlur={() => {
                const n = Number(speed)
                if (!Number.isNaN(n) && n !== line.speed) onEdit({ speed: n })
              }}
            />
          </span>
          <span>
            nfe{' '}
            <input
              value={nfeStep}
              onChange={(e) => setNfeStep(e.target.value)}
              onBlur={() => {
                const n = Number(nfeStep)
                if (!Number.isNaN(n) && n !== line.nfeStep) onEdit({ nfeStep: n })
              }}
            />
          </span>
          <span>
            cfg{' '}
            <input
              value={cfgStrength}
              onChange={(e) => setCfgStrength(e.target.value)}
              onBlur={() => {
                const n = Number(cfgStrength)
                if (!Number.isNaN(n) && n !== line.cfgStrength) onEdit({ cfgStrength: n })
              }}
            />
          </span>
          <span className={`badge ${stale ? 'stale' : 'fresh'}`}>{stale ? 'Stale' : 'Fresh'}</span>
        </div>
      </div>

      <div className="actions">
        <button onClick={onSynthesize} disabled={synthesizing}>
          {synthesizing ? 'Voicing…' : 'Re-voice'}
        </button>
        <button onClick={randomizeSeed} disabled={synthesizing}>
          🎲 New take
        </button>
        {takeUrl && <audio controls src={takeUrl} style={{ width: '100%', height: 30 }} />}
      </div>
    </div>
  )
}
