import { useState, type FormEvent } from 'react'
import { enqueue } from '../lib/queue'
import { QUEUE_CHANGED } from '../lib/sync'

export interface BoreLogData {
  projectName: string
  holeId: string
  depthMeters: number
  soilType: string
  notes: string
  recordedAt: string
}

const SOIL_TYPES = ['Clay', 'Silt', 'Sand', 'Gravel', 'Rock', 'Fill']

export default function BoreLogForm() {
  const [message, setMessage] = useState<string | null>(null)

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const fd = new FormData(form)

    const data: BoreLogData = {
      projectName: fd.get('projectName') as string,
      holeId: fd.get('holeId') as string,
      depthMeters: Number(fd.get('depthMeters')),
      soilType: fd.get('soilType') as string,
      notes: fd.get('notes') as string,
      recordedAt: new Date().toISOString(),
    }

    // Don't even attempt the network if the browser knows it's offline.
    // Otherwise try the POST — and treat ANY failure (dead server, 500,
    // timeout) the same as offline: into the queue. One unified path.
    if (!navigator.onLine) {
      await enqueue('form', data)
      window.dispatchEvent(new Event(QUEUE_CHANGED))
      setMessage(`Offline — ${data.holeId} queued as pending`)
    } else {
      try {
        const res = await fetch('/api/submissions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        })
        if (!res.ok) throw new Error(`Server responded ${res.status}`)
        setMessage(`${data.holeId} submitted directly to server`)
      } catch (err) {
        await enqueue('form', data)
        window.dispatchEvent(new Event(QUEUE_CHANGED))
        setMessage(
          `Submit failed (${err instanceof Error ? err.message : 'unknown'}) — ${data.holeId} queued as pending`,
        )
      }
    }

    form.reset()
  }

  return (
    <form className="bore-form" onSubmit={handleSubmit}>
      <h2>New Bore Log</h2>

      <label>
        Project name
        <input name="projectName" required placeholder="e.g. Riverside Site A" />
      </label>

      <label>
        Borelog ID
        <input name="holeId" required placeholder="e.g. BH-01" />
      </label>

      <label>
        Depth (m)
        <input name="depthMeters" type="number" step="0.1" min="0" required />
      </label>

      <label>
        Soil type
        <select name="soilType" required defaultValue="">
          <option value="" disabled>
            Select…
          </option>
          {SOIL_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>

      <label>
        Notes
        <textarea name="notes" rows={3} placeholder="Observations…" />
      </label>

      <button type="submit">Submit</button>

      {message && <p className="form-message">{message}</p>}
    </form>
  )
}
