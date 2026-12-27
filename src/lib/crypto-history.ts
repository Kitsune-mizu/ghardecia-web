export interface CryptoMetadata {
  title: string
  author: string
  source: string
  copyright: string
}

export interface CryptoWorkflowSnapshot {
  id: string
  createdAt: string
  updatedAt: string
  stage: 'embed' | 'encrypt'
  originalName: string
  outputName: string
  hiddenText: string
  description: string
  metadata: CryptoMetadata
  originalBlob: Blob | null
  stegoBlob: Blob | null
  encryptedBlob: Blob | null
  analysis: {
    width: number
    height: number
    originalBytes: number
    stegoBytes: number
    payloadBytes: number
    capacityBytes: number
    mse: number
    psnr: number
    changedPixels: number
    totalPixels: number
    changedPixelPercent: number
    mae?: number
    maxDelta?: number
    changedChannels?: number
    sizeDeltaBytes?: number
    sizeDeltaPercent?: number
    hash: string
    encryptedHash?: string
  } | null
  driveAsset?: {
    id: string
    filename: string
    byte_size: number
    created_at: string
  } | null
}

export interface CryptoHistoryEntry {
  id: string
  createdAt: string
  updatedAt: string
  originalName: string
  outputName: string
  stage: 'embed' | 'encrypt'
  driveStored: boolean
  driveAssetId?: string
  hiddenText: string
  description: string
}

const DATABASE = 'ghardecia-crypto-lab'
const VERSION = 1
const STORE = 'records'

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('Browser tidak mendukung IndexedDB untuk menyimpan riwayat file.'))
      return
    }
    const request = indexedDB.open(DATABASE, VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Tidak dapat membuka penyimpanan lokal.'))
  })
}

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Operasi penyimpanan gagal.'))
  })
}

export async function loadCryptoWorkflow(): Promise<CryptoWorkflowSnapshot | null> {
  const db = await openDatabase()
  try {
    const record = await requestValue(db.transaction(STORE, 'readonly').objectStore(STORE).get('active'))
    return (record?.value as CryptoWorkflowSnapshot | undefined) ?? null
  } finally { db.close() }
}

export async function loadCryptoHistory(): Promise<CryptoHistoryEntry[]> {
  const db = await openDatabase()
  try {
    const record = await requestValue(db.transaction(STORE, 'readonly').objectStore(STORE).get('history'))
    return (record?.value as CryptoHistoryEntry[] | undefined) ?? []
  } finally { db.close() }
}

export async function saveCryptoWorkflow(snapshot: CryptoWorkflowSnapshot): Promise<void> {
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite')
      const store = transaction.objectStore(STORE)
      const historyRequest = store.get('history')
      historyRequest.onsuccess = () => {
        const current = (historyRequest.result?.value as CryptoHistoryEntry[] | undefined) ?? []
        const entry: CryptoHistoryEntry = {
          id: snapshot.id,
          createdAt: snapshot.createdAt,
          updatedAt: snapshot.updatedAt,
          originalName: snapshot.originalName,
          outputName: snapshot.outputName,
          stage: snapshot.stage,
          driveStored: Boolean(snapshot.driveAsset),
          driveAssetId: snapshot.driveAsset?.id,
          hiddenText: snapshot.hiddenText,
          description: snapshot.description,
        }
        const next = [entry, ...current.filter((item) => item.id !== snapshot.id)].slice(0, 40)
        store.put({ key: 'active', value: snapshot })
        store.put({ key: 'history', value: next })
      }
      historyRequest.onerror = () => transaction.abort()
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('Gagal menyimpan riwayat.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Penyimpanan dibatalkan.'))
    })
  } finally { db.close() }
}

export async function clearCryptoHistory(): Promise<void> {
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite')
      transaction.objectStore(STORE).clear()
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('Gagal menghapus riwayat.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Penghapusan riwayat dibatalkan.'))
    })
  } finally { db.close() }
}


export async function deleteCryptoHistoryEntry(entryId: string): Promise<void> {
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite')
      const store = transaction.objectStore(STORE)
      const historyRequest = store.get('history')
      const activeRequest = store.get('active')
      let historyReady = false
      let activeReady = false

      const commitChanges = () => {
        if (!historyReady || !activeReady) return
        const entries = (historyRequest.result?.value as CryptoHistoryEntry[] | undefined) ?? []
        store.put({ key: 'history', value: entries.filter((entry) => entry.id !== entryId) })
        const active = activeRequest.result?.value as CryptoWorkflowSnapshot | undefined
        if (active?.id === entryId) store.delete('active')
      }

      historyRequest.onsuccess = () => { historyReady = true; commitChanges() }
      activeRequest.onsuccess = () => { activeReady = true; commitChanges() }
      historyRequest.onerror = () => transaction.abort()
      activeRequest.onerror = () => transaction.abort()
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('Gagal menghapus catatan riwayat.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Penghapusan catatan riwayat dibatalkan.'))
    })
  } finally { db.close() }
}

export async function removeCryptoHistoryForAsset(assetId: string): Promise<void> {
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite')
      const store = transaction.objectStore(STORE)
      const historyRequest = store.get('history')
      const activeRequest = store.get('active')
      let historyReady = false
      let activeReady = false

      const commitChanges = () => {
        if (!historyReady || !activeReady) return
        const entries = (historyRequest.result?.value as CryptoHistoryEntry[] | undefined) ?? []
        store.put({ key: 'history', value: entries.filter((entry) => entry.driveAssetId !== assetId) })
        const active = activeRequest.result?.value as CryptoWorkflowSnapshot | undefined
        if (active?.driveAsset?.id === assetId) {
          store.put({
            key: 'active',
            value: { ...active, driveAsset: null, updatedAt: new Date().toISOString() },
          })
        }
      }

      historyRequest.onsuccess = () => { historyReady = true; commitChanges() }
      activeRequest.onsuccess = () => { activeReady = true; commitChanges() }
      historyRequest.onerror = () => transaction.abort()
      activeRequest.onerror = () => transaction.abort()
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('Gagal menyinkronkan riwayat aset.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Sinkronisasi riwayat aset dibatalkan.'))
    })
  } finally { db.close() }
}
