import type { Baseline, Entry, Ledger } from './finance'
import { validateDate } from './finance.ts'
import { buildPayroll, prepareShifts, validateWorkplace } from './payroll.ts'
import type { Payroll, Receipt, Shift, Workplace } from './payroll'
import { backupStores, canonical, validateSnapshot } from './backup.ts'
import type { Snapshot } from './backup'
import { changeSeries, newSeries, recurringKey } from './recurring.ts'
import type { MonthlyEntry, Scope, Series } from './recurring'

const workStores = ['workplaces', 'shifts', 'receipts']
export type Records = Ledger & { workplaces: Workplace[]; shifts: Shift[]; receipts: Receipt[]; recurring?: Series[] }

export function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('cashflow-calendar', 3)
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
      if (event.oldVersion < 3) {
        for (const name of workStores) db.createObjectStore(name, { keyPath: 'id' })
      }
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
  start: (transaction: IDBTransaction, abort: (error: unknown) => void) => () => T,
): Promise<T> {
  const db = await openDatabase()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(stores, mode)
      transaction.onabort = () => reject(transaction.error ?? new Error('本地数据库事务已中止。'))
      const result = start(transaction, error => {
        reject(error)
        transaction.abort()
      })
      transaction.oncomplete = () => resolve(result())
    })
  } finally {
    db.close()
  }
}

export function readLedger(): Promise<Records> {
  return transact(['preferences', 'entries', ...workStores], 'readonly', transaction => {
    const baseline = transaction.objectStore('preferences').get('baseline')
    const recurring = transaction.objectStore('preferences').get(recurringKey)
    const entries = transaction.objectStore('entries').getAll()
    const workplaces = transaction.objectStore('workplaces').getAll()
    const shifts = transaction.objectStore('shifts').getAll()
    const receipts = transaction.objectStore('receipts').getAll()
    return () => ({
      baseline: baseline.result as Baseline | undefined, entries: entries.result as Entry[],
      workplaces: workplaces.result as Workplace[], shifts: shifts.result as Shift[], receipts: receipts.result as Receipt[],
      ...(recurring.result ? { recurring: recurring.result as Series[] } : {}),
    })
  })
}

function readSnapshotRequests(transaction: IDBTransaction) {
  const settings = transaction.objectStore('preferences')
  const keys = settings.getAllKeys()
  const preferences = settings.getAll()
  const entries = transaction.objectStore('entries').getAll()
  const workplaces = transaction.objectStore('workplaces').getAll()
  const shifts = transaction.objectStore('shifts').getAll()
  const receipts = transaction.objectStore('receipts').getAll()
  return {
    last: receipts,
    snapshot: (): Snapshot => ({
      preferences: keys.result.map((key, index) => [key as string, preferences.result[index]]),
      entries: entries.result, workplaces: workplaces.result, shifts: shifts.result, receipts: receipts.result,
    }),
  }
}

export function readSnapshot(): Promise<Snapshot> {
  return transact([...backupStores], 'readonly', transaction => readSnapshotRequests(transaction).snapshot)
}

export function restoreSnapshot(snapshot: Snapshot, previous: Snapshot): Promise<void> {
  const incoming = validateSnapshot(snapshot)
  const expected = canonical(previous)
  return transact([...backupStores], 'readwrite', (transaction, abort) => {
    const read = readSnapshotRequests(transaction)
    read.last.onsuccess = () => {
      try {
        if (canonical(read.snapshot()) !== expected) {
          throw new Error('本地账本在预览后发生变化，请重新选择备份文件。')
        }
        for (const name of backupStores) {
          const store = transaction.objectStore(name)
          store.clear()
          if (name === 'preferences') {
            for (const [key, value] of incoming.preferences) store.add(value, key)
          } else {
            for (const row of incoming[name]) store.add(row)
          }
        }
      } catch (error) { abort(error) }
    }
    return () => undefined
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

function writeSeries(update: (rows: Series[], transaction: IDBTransaction) => Series[]): Promise<void> {
  return transact(['preferences', 'entries'], 'readwrite', (transaction, abort) => {
    const settings = transaction.objectStore('preferences')
    const read = settings.get(recurringKey)
    read.onsuccess = () => {
      try { settings.put(update(read.result ?? [], transaction), recurringKey) }
      catch (error) { abort(error) }
    }
    return () => undefined
  })
}

export function saveNewSeries(entry: MonthlyEntry, fixed: boolean, originalId?: string): Promise<void> {
  return writeSeries((rows, transaction) => {
    if (originalId) transaction.objectStore('entries').delete(originalId)
    return [...rows, newSeries(entry.id, entry, fixed)]
  })
}

export function editSeries(id: string, slot: string, scope: Scope, entry: MonthlyEntry | null, repeat = true, fixed = false) {
  return writeSeries(rows => {
    if (!rows.some(row => row.id === id)) throw new Error('重复收支已变更，请刷新后重试。')
    return rows.map(row => row.id === id ? changeSeries(row, slot, scope, entry, repeat, fixed) : row)
  })
}

export function saveWorkplace(workplace: Workplace): Promise<void> {
  return transact(['workplaces'], 'readwrite', transaction => {
    transaction.objectStore('workplaces').put(validateWorkplace(workplace))
    return () => undefined
  })
}

export function saveShifts(drafts: Shift[], today: string): Promise<void> {
  return transact(workStores, 'readwrite', (transaction, abort) => {
    const store = transaction.objectStore('shifts')
    const workplaces = transaction.objectStore('workplaces').getAll()
    const existing = store.getAll()
    const receipts = transaction.objectStore('receipts').getAll()
    receipts.onsuccess = () => {
      try {
        const paid = new Set((receipts.result as Receipt[]).flatMap(receipt => receipt.expected.shiftIds))
        if (drafts.some(draft => paid.has(draft.id) && draft.premiums && !existing.result.find(row => row.id === draft.id)?.premiums)) {
          throw new Error('该班次已到账，不能采用新版预计工资。可在工资结算中更正实际到账。')
        }
        for (const shift of prepareShifts(drafts, existing.result, workplaces.result, today)) store.put(shift)
      } catch (error) { abort(error) }
    }
    return () => undefined
  })
}

export function deleteShift(id: string): Promise<void> {
  return transact(['shifts'], 'readwrite', transaction => {
    transaction.objectStore('shifts').delete(id)
    return () => undefined
  })
}

export function saveReceipt(
  expected: Payroll, change: Omit<Receipt, 'id' | 'expected'>, today: string, correction: boolean,
): Promise<void> {
  return transact(workStores, 'readwrite', (transaction, abort) => {
    const store = transaction.objectStore('receipts')
    const workplaces = transaction.objectStore('workplaces').getAll()
    const shifts = transaction.objectStore('shifts').getAll()
    const saved = store.getAll()
    saved.onsuccess = () => {
      try {
        validateDate(change.date)
        if (change.date > today || !Number.isSafeInteger(change.amount) || change.amount < 0) {
          throw new Error('到账日期不能在未来，金额须为非负整数日元。')
        }
        const receipts = saved.result as Receipt[]
        const existing = receipts.find(receipt => receipt.id === expected.id)
        const current = existing?.expected ?? buildPayroll(workplaces.result, shifts.result, receipts).find(row => row.id === expected.id)
        if (Boolean(existing) !== correction || !current || current.total !== expected.total ||
            current.payDate !== expected.payDate || current.shiftIds.join() !== expected.shiftIds.join()) {
          throw new Error('工资记录已变化，请刷新并重新核对后提交。')
        }
        store.put({ ...change, note: change.note.trim(), id: current.id, expected: current })
      } catch (error) { abort(error) }
    }
    return () => undefined
  })
}
