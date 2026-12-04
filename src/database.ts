import type { Baseline, Entry, Ledger } from './finance'

export function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('cashflow-calendar', 2)
    let abandoned = false
    function fail(error: unknown) {
      clearTimeout(timeout)
      abandoned = true
      reject(error)
    }
    const timeout = setTimeout(() => fail(new Error('本地数据库响应超时，请重试。')), 8000)
    request.onupgradeneeded = event => {
      const db = request.result
      if (event.oldVersion < 1) db.createObjectStore('preferences')
      if (event.oldVersion < 2) db.createObjectStore('entries', { keyPath: 'id' })
    }
    request.onblocked = () => fail(new Error('请关闭其他现金流日历页面，然后重试。'))
    request.onsuccess = () => {
      clearTimeout(timeout)
      const db = request.result
      db.onversionchange = () => db.close()
      if (abandoned) db.close()
      else resolve(db)
    }
    request.onerror = () => fail(request.error)
  })
}

async function transact<T>(
  stores: string[],
  mode: IDBTransactionMode,
  start: (transaction: IDBTransaction) => () => T,
): Promise<T> {
  const db = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(stores, mode)
      transaction.onabort = () => reject(transaction.error ?? new Error('本地数据库事务已中止。'))
      const result = start(transaction)
      transaction.oncomplete = () => resolve(result())
    })
  } finally {
    db.close()
  }
}

export function readLedger(): Promise<Ledger> {
  return transact(['preferences', 'entries'], 'readonly', transaction => {
    const baseline = transaction.objectStore('preferences').get('baseline')
    const entries = transaction.objectStore('entries').getAll()
    return () => ({ baseline: baseline.result as Baseline | undefined, entries: entries.result as Entry[] })
  })
}

export function saveBaseline(baseline: Baseline): Promise<void> {
  return transact(['preferences'], 'readwrite', transaction => {
    transaction.objectStore('preferences').put(baseline, 'baseline')
    return () => undefined
  })
}

export function saveEntry(entry: Entry): Promise<void> {
  return transact(['entries'], 'readwrite', transaction => {
    transaction.objectStore('entries').put(entry)
    return () => undefined
  })
}

export function deleteEntry(id: string): Promise<void> {
  return transact(['entries'], 'readwrite', transaction => {
    transaction.objectStore('entries').delete(id)
    return () => undefined
  })
}
