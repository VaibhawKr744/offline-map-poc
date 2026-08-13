import { useState, type ChangeEvent } from 'react'
import { enqueue, type ImagePayload } from '../lib/queue'
import { sha256 } from '../lib/hash'
import { QUEUE_CHANGED } from '../lib/sync'

export default function ImageUpload() {
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = '' // allow re-picking the same file
    if (!file) return

    setBusy(true)
    try {
      // Hash before anything else — this is the fingerprint we'll compare
      // against the server's after upload, however delayed that upload is.
      const hash = await sha256(file)
      const payload: ImagePayload = {
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        sha256: hash,
        blob: file,
      }

      if (!navigator.onLine) {
        await enqueue('image', payload)
        window.dispatchEvent(new Event(QUEUE_CHANGED))
        setMessage(`Offline — ${file.name} (${fmtSize(file.size)}) queued with blob in IndexedDB`)
      } else {
        try {
          const res = await fetch('/api/uploads', {
            method: 'POST',
            // Headers only allow Latin-1 — URI-encode so any Unicode filename
            // (e.g. macOS screenshots' narrow no-break space) survives
            headers: {
              'Content-Type': payload.mimeType,
              'X-File-Name': encodeURIComponent(payload.fileName),
            },
            body: file,
          })
          if (!res.ok) throw new Error(`Server responded ${res.status}`)
          const received = await res.json()
          const ok = received.sha256 === hash && received.size === file.size
          setMessage(
            ok
              ? `${file.name} uploaded — checksum verified (${hash.slice(0, 12)}…)`
              : `${file.name} uploaded but CHECKSUM MISMATCH — corrupted in transit!`,
          )
        } catch (err) {
          await enqueue('image', payload)
          window.dispatchEvent(new Event(QUEUE_CHANGED))
          setMessage(
            `Upload failed (${err instanceof Error ? err.message : 'unknown'}) — ${file.name} queued`,
          )
        }
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="image-upload">
      <h2>Photo Upload</h2>
      <p className="hint">
        Pick an image. Online: uploads immediately and verifies the server-side sha256 matches.
        Offline or on failure: the blob itself is stored in the IndexedDB queue and uploaded on
        reconnect, where the checksum is verified again.
      </p>
      <label className="file-label">
        {busy ? 'Hashing…' : 'Choose image'}
        <input type="file" accept="image/*" onChange={handleFile} disabled={busy} hidden />
      </label>
      {message && <p className="form-message">{message}</p>}
    </div>
  )
}

export function fmtSize(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${bytes} B`
}
