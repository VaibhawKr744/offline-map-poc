import { openDB, type DBSchema, type IDBPDatabase } from 'idb'

// One queue for every kind of offline write — forms now, images and
// map annotations later. `type` tells the sync engine which endpoint to use.
export type QueueItemType = 'form' | 'image' | 'annotation'

export type QueueStatus = 'pending' | 'syncing' | 'synced' | 'failed'

// Payload for type 'image': the Blob itself lives in IndexedDB alongside
// the metadata. sha256 is computed at enqueue time so we can verify the
// bytes survive storage + upload unchanged.
export interface ImagePayload {
  fileName: string
  mimeType: string
  size: number
  sha256: string
  blob: Blob
}

export interface QueueItem {
  id: string
  type: QueueItemType
  payload: unknown // form JSON / GeoJSON; images will carry a Blob separately
  status: QueueStatus
  retryCount: number
  createdAt: string
  lastAttemptAt: string | null
  lastError: string | null
}

interface PocDB extends DBSchema {
  queue: {
    key: string
    value: QueueItem
    indexes: { 'by-status': QueueStatus }
  }
}

let dbPromise: Promise<IDBPDatabase<PocDB>> | null = null

function getDB() {
  dbPromise ??= openDB<PocDB>('offline-poc', 1, {
    // Runs once when the browser creates (or upgrades) the database
    upgrade(db) {
      const store = db.createObjectStore('queue', { keyPath: 'id' })
      store.createIndex('by-status', 'status')
    },
  })
  return dbPromise
}

export async function enqueue(type: QueueItemType, payload: unknown): Promise<QueueItem> {
  const item: QueueItem = {
    id: crypto.randomUUID(),
    type,
    payload,
    status: 'pending',
    retryCount: 0,
    createdAt: new Date().toISOString(),
    lastAttemptAt: null,
    lastError: null,
  }
  const db = await getDB()
  await db.put('queue', item)
  return item
}

export async function updateItem(item: QueueItem): Promise<void> {
  const db = await getDB()
  await db.put('queue', item)
}

export async function getAllItems(): Promise<QueueItem[]> {
  const db = await getDB()
  return db.getAll('queue')
}

export async function getItemsByStatus(status: QueueStatus): Promise<QueueItem[]> {
  const db = await getDB()
  return db.getAllFromIndex('queue', 'by-status', status)
}

export async function deleteItem(id: string): Promise<void> {
  const db = await getDB()
  await db.delete('queue', id)
}
