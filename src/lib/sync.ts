import { getItemsByStatus, updateItem, type ImagePayload, type QueueItem } from './queue'

const MAX_ATTEMPTS = 5
const BASE_DELAY_MS = 2000 // backoff: 2s, 4s, 8s, 16s between attempts

// UI components listen for this to re-read the queue after any change.
export const QUEUE_CHANGED = 'queue-changed'

function notifyQueueChanged() {
  window.dispatchEvent(new Event(QUEUE_CHANGED))
}

function endpointFor(item: QueueItem): string {
  switch (item.type) {
    case 'form':
      return '/api/submissions'
    case 'annotation':
      return '/api/annotations'
    case 'image':
      return '/api/uploads' // wired properly in the image-upload step
  }
}

async function attemptUpload(item: QueueItem): Promise<void> {
  // Images: send the stored blob as the raw request body, then verify the
  // server received the exact bytes we queued (sha256 + size compare).
  if (item.type === 'image') {
    const p = item.payload as ImagePayload
    const res = await fetch('/api/uploads', {
      method: 'POST',
      headers: { 'Content-Type': p.mimeType, 'X-File-Name': encodeURIComponent(p.fileName) },
      body: p.blob,
    })
    if (!res.ok) throw new Error(`Server responded ${res.status}`)
    const received = await res.json()
    if (received.sha256 !== p.sha256 || received.size !== p.size) {
      throw new Error('Checksum mismatch — bytes corrupted between queue and server')
    }
    return
  }

  // Everything else is JSON
  const res = await fetch(endpointFor(item), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(item.payload),
  })
  if (!res.ok) throw new Error(`Server responded ${res.status}`)
}

let syncing = false
let retryTimer: ReturnType<typeof setTimeout> | null = null

// Sync every pending item, one at a time. A failing item doesn't block the
// rest — each gets its own try/catch. If anything is left pending afterwards,
// schedule another pass with exponential backoff.
export async function processQueue(): Promise<void> {
  if (syncing) return // don't run two passes at once
  if (!navigator.onLine) return
  syncing = true

  try {
    const pending = await getItemsByStatus('pending')
    let anyLeft = false
    let maxRetryCount = 0

    for (const item of pending) {
      item.status = 'syncing'
      item.lastAttemptAt = new Date().toISOString()
      await updateItem(item)
      notifyQueueChanged()

      try {
        await attemptUpload(item)
        item.status = 'synced'
        item.lastError = null
        console.log(`[sync] ${item.type} ${item.id} synced`)
      } catch (err) {
        item.retryCount++
        item.lastError = err instanceof Error ? err.message : String(err)

        if (item.retryCount >= MAX_ATTEMPTS) {
          // Give up — stays failed until the user hits Retry in the UI
          item.status = 'failed'
          console.log(`[sync] ${item.type} ${item.id} FAILED permanently: ${item.lastError}`)
        } else {
          item.status = 'pending'
          anyLeft = true
          maxRetryCount = Math.max(maxRetryCount, item.retryCount)
          console.log(`[sync] ${item.type} ${item.id} attempt ${item.retryCount} failed, will retry`)
        }
      }

      await updateItem(item)
      notifyQueueChanged()
    }

    if (anyLeft) {
      const delay = BASE_DELAY_MS * 2 ** (maxRetryCount - 1)
      console.log(`[sync] retrying in ${delay / 1000}s`)
      if (retryTimer) clearTimeout(retryTimer)
      retryTimer = setTimeout(processQueue, delay)
    }
  } finally {
    syncing = false
  }
}

// Manual retry for a permanently-failed item: reset and re-run.
export async function retryItem(item: QueueItem): Promise<void> {
  item.status = 'pending'
  item.retryCount = 0
  item.lastError = null
  await updateItem(item)
  notifyQueueChanged()
  processQueue()
}

// Call once at app startup. Multiple sync triggers because no single one is
// reliable everywhere (the 'online' event in particular can silently not fire):
//   1. app startup   2. 'online' event   3. periodic safety-net   4. manual button
export function startSyncEngine(): void {
  window.addEventListener('online', () => {
    console.log('[sync] back online — processing queue')
    processQueue()
  })
  setInterval(() => {
    processQueue() // no-op when offline, mid-sync, or queue is empty
  }, 30_000)
  processQueue() // catch anything queued before the last reload
}
