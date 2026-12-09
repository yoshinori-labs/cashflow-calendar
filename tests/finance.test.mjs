import assert from 'node:assert/strict'
import test from 'node:test'
import 'fake-indexeddb/auto'
import { actualBalance, parseYen, summarize, validateBaseline, validateEntry } from '../src/finance.ts'
import { deleteEntry, openDatabase, readLedger, saveBaseline, saveEntry } from '../src/database.ts'

const today = '2026-12-04'
const baseline = { date: '2026-12-01', amount: 1000 }
const entry = (id, fields = {}) => ({
  id, type: 'income', title: '测试收款', amount: 500,
  date: baseline.date, completed: true, note: '', ...fields,
})

test('validates signed baseline, positive whole yen and calendar dates', () => {
  for (const value of ['0', '500', '-500']) {
    assert.equal(validateBaseline({ ...baseline, amount: parseYen(value, true) }).amount, Number(value))
  }
  for (const value of ['0', '-1', '', '1.5', '1e3', '9007199254740992']) {
    assert.throws(() => parseYen(value))
  }
  assert.throws(() => validateBaseline({ ...baseline, date: '2026-02-29' }))
  assert.throws(() => validateEntry(entry('future', { date: '2026-12-05' }), today))
  assert.throws(() => validateEntry(entry('blank', { title: '  ' }), today))
})

test('actual balance includes completed records on both boundaries and excludes earlier, future and pending rows', () => {
  const entries = [
    entry('income-1'),
    entry('income-2', { date: today, amount: 600 }),
    entry('expense', { date: today, type: 'expense', amount: 200 }),
    entry('before', { date: '2026-11-30' }),
    entry('after', { date: '2026-12-05' }),
    entry('pending', { completed: false }),
  ]
  assert.equal(actualBalance({ baseline, entries }, today), 1900n)
  assert.equal(actualBalance({ entries }, today), undefined)
})

test('month statistics stay independent of the baseline and use exact integers across years', () => {
  const entries = [
    entry('previous', { date: '2025-12-31' }),
    entry('december', { date: '2026-12-01', amount: Number.MAX_SAFE_INTEGER }),
    entry('december-2', { date: '2026-12-04', amount: Number.MAX_SAFE_INTEGER }),
    entry('expense', { date: '2026-12-04', type: 'expense', amount: 30, completed: false }),
    entry('january', { date: '2027-01-01' }),
  ]
  const monthly = month => summarize(entries.filter(row => row.date.startsWith(month)), today)
  assert.deepEqual(monthly('2026-12'), {
    completed: { income: 18014398509481982n, expense: 0n },
    pending: { income: 0n, expense: 30n },
  })
  assert.equal(monthly('2025-12').completed.income, 500n)
  assert.equal(monthly('2027-01').pending.income, 500n)
})

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

test('preserves V0.0.1 preferences and persists baseline and editable entries across connections', async () => {
  const oldRequest = indexedDB.open('cashflow-calendar', 1)
  oldRequest.onupgradeneeded = () => oldRequest.result.createObjectStore('preferences')
  const oldDb = await requestResult(oldRequest)
  await requestResult(oldDb.transaction('preferences', 'readwrite').objectStore('preferences').put('legacy', 'fixture'))
  oldDb.close()

  const db = await openDatabase()
  assert.equal(db.version, 3)
  assert.equal(await requestResult(db.transaction('preferences').objectStore('preferences').get('fixture')), 'legacy')
  db.close()
  assert.deepEqual(await readLedger(), { baseline: undefined, entries: [], workplaces: [], shifts: [], receipts: [] })

  await saveBaseline(baseline)
  await saveEntry(entry('manual', { completed: false }))
  await saveEntry(entry('expense', { type: 'expense', amount: 75 }))
  assert.equal(actualBalance(await readLedger(), today), 925n)

  await saveEntry(entry('manual'))
  assert.equal(actualBalance(await readLedger(), today), 1425n)
  await saveEntry(entry('manual', { amount: 250, note: '编辑后的备注' }))
  assert.equal(actualBalance(await readLedger(), today), 1175n)
  await saveBaseline({ ...baseline, amount: -100 })
  assert.equal(actualBalance(await readLedger(), today), 75n)
  await deleteEntry('manual')

  const reopened = await readLedger()
  assert.equal(actualBalance(reopened, today), -175n)
  assert.deepEqual(reopened.entries.map(row => row.id), ['expense'])
})
