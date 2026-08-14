import { useCallback, useEffect, useState } from 'react'
import { getAllItems, deleteItem, type ImagePayload, type QueueItem } from '../lib/queue'
import { fmtSize } from './ImageUpload'
import { processQueue, QUEUE_CHANGED, retryItem } from '../lib/sync'
import type { BoreLogData } from './BoreLogForm'

export default function QueueList() {
  const [items, setItems] = useState<QueueItem[]>([])

  const refresh = useCallback(async () => {
    const all = await getAllItems()
    // newest first
    all.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    setItems(all)
  }, [])

  // Load on mount and re-read whenever the sync engine changes anything
  useEffect(() => {
    refresh()
    window.addEventListener(QUEUE_CHANGED, refresh)
    return () => window.removeEventListener(QUEUE_CHANGED, refresh)
  }, [refresh])

  const pending = items.filter((i) => i.status === 'pending').length
  const failed = items.filter((i) => i.status === 'failed').length

  return (
    <div className="queue-list">
      <div className="queue-header">
        <h2>Sync Queue</h2>
        <div className="queue-header-actions">
          <button onClick={() => processQueue()}>Sync now</button>
          <button onClick={refresh}>Refresh</button>
        </div>
      </div>

      <p className="queue-summary">
        {items.length === 0
          ? 'Queue is empty'
          : `${items.length} record(s) — ${pending} pending, ${failed} failed`}
      </p>

      <ul>
        {items.map((item) => (
          <li key={item.id} className={`queue-item status-${item.status}`}>
            <div className="queue-item-main">
              <span className={`badge badge-${item.status}`}>{item.status}</span>
              {item.type === 'image' && (
                <ImageThumb blob={(item.payload as ImagePayload).blob} />
              )}
              <strong>{item.type}</strong>
              <span>{describe(item)}</span>
            </div>
            <div className="queue-item-meta">
              created {new Date(item.createdAt).toLocaleTimeString()}
              {item.retryCount > 0 && ` · ${item.retryCount} attempt(s)`}
              {item.lastError && ` · last error: ${item.lastError}`}
            </div>
            <div className="queue-item-actions">
              {item.status === 'failed' && (
                <button className="queue-item-retry" onClick={() => retryItem(item)}>
                  Retry
                </button>
              )}
              <button className="queue-item-delete" onClick={() => deleteItem(item.id).then(refresh)}>
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Preview is regenerated from the Blob stored in IndexedDB — no separate
// copy, so it survives app close/reboot as long as the record exists.
function ImageThumb({ blob }: { blob: Blob }) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [blob])

  return url ? <img src={url} className="queue-thumb" alt="queued upload" /> : null
}

function describe(item: QueueItem): string {
  if (item.type === 'form') {
    const d = item.payload as BoreLogData
    return `${d.holeId} · ${d.soilType} · ${d.depthMeters} m`
  }
  if (item.type === 'image') {
    const p = item.payload as ImagePayload
    return `${p.fileName} · ${fmtSize(p.size)} · ${p.sha256.slice(0, 12)}…`
  }
  if (item.type === 'annotation') {
    const g = item.payload as GeoJSON.Feature
    return g.geometry.type
  }
  return ''
}
