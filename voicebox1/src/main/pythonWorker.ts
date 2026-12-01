import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process'
import readline from 'node:readline'

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (reason: unknown) => void
}

export interface WorkerProgressEvent {
  event: string
  method?: string
  lineId?: string
  [key: string]: unknown
}

/**
 * Bridges to the long-lived Python worker (voicebox1/backend/worker.py) over
 * stdio, newline-delimited JSON. One request per line in, one response (or
 * unsolicited progress event) per line out. See worker.py's module docstring
 * for the exact protocol.
 */
export class PythonWorker {
  private proc: ChildProcessWithoutNullStreams
  private nextId = 1
  private pending = new Map<number, PendingRequest>()

  constructor(
    backendDir: string,
    pythonExecutable: string,
    private onProgress: (event: WorkerProgressEvent) => void
  ) {
    this.proc = spawn(pythonExecutable, ['worker.py'], { cwd: backendDir })

    const rl = readline.createInterface({ input: this.proc.stdout })
    rl.on('line', (line) => this.handleLine(line))

    this.proc.stderr.on('data', (chunk: Buffer) => {
      console.error('[python]', chunk.toString().trimEnd())
    })

    this.proc.on('exit', (code) => {
      const err = new Error(`Python worker exited unexpectedly (code ${code})`)
      for (const { reject } of this.pending.values()) reject(err)
      this.pending.clear()
    })
  }

  private handleLine(line: string): void {
    const trimmed = line.trim()
    if (!trimmed) return

    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(trimmed)
    } catch {
      console.error('[python] non-JSON line on stdout:', trimmed)
      return
    }

    if (msg.id === undefined || msg.id === null) {
      if (msg.event) this.onProgress(msg as WorkerProgressEvent)
      return
    }

    const pending = this.pending.get(msg.id as number)
    if (!pending) return
    this.pending.delete(msg.id as number)

    if (msg.error) {
      const error = msg.error as { message?: string }
      pending.reject(new Error(error.message ?? 'Unknown worker error'))
    } else {
      pending.resolve(msg.result)
    }
  }

  call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject })
      this.proc.stdin.write(JSON.stringify({ id, method, params }) + '\n')
    })
  }

  dispose(): void {
    this.proc.stdin.end()
    this.proc.kill()
  }
}
