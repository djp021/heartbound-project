type StoredChapter = {
  key: string // `${bookId}:${chapterId}`
  bookId: string
  chapterId: string
  order: number
  title: string
  html: string
  savedAt: number
}

const DB_NAME = 'romance-reader'
const STORE = 'bookChapters'
const DB_VERSION = 2

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      // keep existing stores if present
      if (!db.objectStoreNames.contains('bookFiles')) {
        db.createObjectStore('bookFiles', { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'key' })
        store.createIndex('byBook', 'bookId', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function run<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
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

export async function saveChapter(input: {
  bookId: string
  chapterId: string
  order: number
  title: string
  html: string
}) {
  const record: StoredChapter = {
    key: `${input.bookId}:${input.chapterId}`,
    bookId: input.bookId,
    chapterId: input.chapterId,
    order: input.order,
    title: input.title,
    html: input.html,
    savedAt: Date.now(),
  }
  await run('readwrite', (store) => store.put(record))
}

export async function loadChapter(bookId: string, chapterId: string): Promise<StoredChapter | null> {
  const record = await run<StoredChapter | undefined>('readonly', (store) =>
    store.get(`${bookId}:${chapterId}`),
  )
  return record ?? null
}

