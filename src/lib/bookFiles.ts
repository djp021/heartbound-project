type StoredBookFile = {
  key: string
  blob: Blob
  mime: string
  fileName: string
  savedAt: number
}

const DB_NAME = 'romance-reader'
const STORE = 'bookFiles'
const DB_VERSION = 2

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains('bookChapters')) {
        const store = db.createObjectStore('bookChapters', { keyPath: 'key' })
        store.createIndex('byBook', 'bookId', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode)
        const store = tx.objectStore(STORE)
        const req = fn(store)
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
        tx.oncomplete = () => db.close()
        tx.onerror = () => reject(tx.error)
      }),
  )
}

export async function saveBookFile(file: File): Promise<{ fileKey: string; fileMime: string; originalFileName: string }> {
  const key = crypto.randomUUID()
  const record: StoredBookFile = {
    key,
    blob: file,
    mime: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/epub+zip'),
    fileName: file.name,
    savedAt: Date.now(),
  }
  await run('readwrite', (store) => store.put(record))
  return { fileKey: key, fileMime: record.mime, originalFileName: record.fileName }
}

export async function loadBookFile(fileKey: string): Promise<{ blob: Blob; mime: string; fileName: string } | null> {
  const record = await run<StoredBookFile | undefined>('readonly', (store) => store.get(fileKey))
  if (!record) return null
  return { blob: record.blob, mime: record.mime, fileName: record.fileName }
}

