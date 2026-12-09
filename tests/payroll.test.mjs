import assert from 'node:assert/strict'
import test from 'node:test'
import 'fake-indexeddb/auto'
import {actualBalance} from '../src/finance.ts'
import {buildPayroll, payrollCycle, payrollEntries, prepareShifts, shiftPay} from '../src/payroll.ts'
import {deleteShift, readLedger, saveReceipt, saveShifts, saveWorkplace} from '../src/database.ts'

const today = '2027-02-01'
const rule = {kind:'hourly', rate:1300, transport:200, close:0, payOffset:1, payDay:25, rounding:'nearest'}
const a = {id:'a', name:'餐厅', color:'#006041', active:true, start:'22:00', end:'06:00', rest:60, note:'', rule}
const b = {...a, id:'b', name:'书店', rule:{...rule, kind:'daily', rate:8000, close:15, payOffset:0}}
const shift = (id, extra={}) => ({
  id, workplaceId:'a', date:'2026-12-30', start:'22:00', end:'06:00', rest:60,
  completed:false, note:'', ...extra,
})

test('calculates overnight paid minutes, daily pay, transport and all integer rounding modes', () => {
  const {minutes, base, transport, total} = shiftPay(shift('night'), rule)
  assert.deepEqual({minutes, base, transport, total}, {minutes:420, base:9100n, transport:200n, total:9300n})
  assert.equal(shiftPay(shift('day'), b.rule).total, 8200n)
  const minute = shift('minute', {start:'09:00', end:'09:01', rest:0})
  assert.equal(shiftPay(minute, {...rule, rounding:'down'}).base, 21n)
  assert.equal(shiftPay(minute, rule).base, 22n)
  assert.equal(shiftPay(minute, {...rule, rate:1201, rounding:'up'}).base, 21n)
  assert.throws(() => shiftPay(shift('bad', {rest:480}), rule))
})

test('closes month-end and mid-month cycles across year, short months, and leap years', () => {
  assert.deepEqual(payrollCycle('2026-12-31', rule), {start:'2026-12-01', end:'2026-12-31', payDate:'2027-01-25'})
  assert.deepEqual(payrollCycle('2026-11-16', b.rule), {start:'2026-11-16', end:'2026-12-15', payDate:'2026-12-25'})
  assert.equal(payrollCycle('2026-12-16', b.rule).end, '2027-01-15')
  assert.equal(payrollCycle('2028-02-29', {...rule, close:31, payDay:31, payOffset:0}).payDate, '2028-02-29')
  assert.equal(payrollCycle('2027-12-30', {...rule, payOffset:2, payDay:31}).payDate, '2028-02-29')
  assert.equal(payrollCycle('2026-12-30', {...rule, payOffset:2, payDay:0}).payDate, '2027-02-28')
})

test('deduplicates workdays, rejects duplicate batches and snapshots completed rules', () => {
  const drafts = [shift('first', {completed:true}), shift('second', {start:'10:00', end:'12:00', rest:0, completed:true}),
    shift('third', {workplaceId:'b', date:'2026-12-14'})]
  const saved = prepareShifts(drafts, [], [a,b], today)
  const updated = [{...a, rule:{...rule, rate:2000}}, b]
  const rows = buildPayroll(updated, saved)
  assert.equal(rows.length, 2)
  assert.equal(rows.find(row => row.workplaceId === 'a').completedDays, 1)
  assert.equal(rows.find(row => row.workplaceId === 'a').total, 12100n)
  assert.equal(rows.find(row => row.workplaceId === 'b').total, 8200n)
  assert.throws(() => prepareShifts([shift('a'), shift('b')], [], [a], today), /相同/)
  assert.throws(() => prepareShifts([shift('a', {date:'2027-02-02', completed:true})], [], [a], today), /未来/)
})

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

test('upgrades v2 ledger, applies transactional batch edits, and settles one immutable income per cycle', async () => {
  const old = indexedDB.open('cashflow-calendar', 2)
  old.onupgradeneeded = () => {
    old.result.createObjectStore('preferences')
    old.result.createObjectStore('entries', {keyPath:'id'})
  }
  const oldDb = await requestResult(old)
  const write = oldDb.transaction(['preferences','entries'], 'readwrite')
  write.objectStore('preferences').put({date:'2026-11-01',amount:100},'baseline')
  write.objectStore('entries').put({id:'manual',type:'income',amount:50,date:'2026-12-01',completed:true,title:'凭据',note:''})
  await new Promise(resolve => {write.oncomplete = resolve})
  oldDb.close()

  await Promise.all([saveWorkplace(a), saveWorkplace(b)])
  await saveShifts([shift('a1', {completed:true}), shift('a2', {date:'2026-12-31'})], today)
  await assert.rejects(saveShifts([shift('copy', {date:'2027-01-01'}), shift('duplicate')], today), /相同/)
  let db = await readLedger()
  assert.equal(db.shifts.length, 2)
  const balance = (db, rows) => actualBalance({...db, entries:[...db.entries,...payrollEntries(rows,db.receipts)]}, today)
  const payroll = db => buildPayroll(db.workplaces, db.shifts, db.receipts)
  assert.equal(balance(db,payroll(db)),150n)
  assert.equal(payroll(db)[0].total,18600n)
  await saveShifts([{...db.shifts.find(row => row.id === 'a2'),date:'2027-01-01'}],today)
  db = await readLedger()
  assert.equal(payroll(db).length,2)
  await deleteShift('a2')
  db = await readLedger()
  const [expected] = payroll(db)
  assert.equal(expected.total,9300n)
  await saveReceipt(expected,{date:'2027-01-25',amount:9000,note:'差额'},today,false)
  await assert.rejects(saveReceipt(expected,{date:'2027-01-25',amount:1,note:''},today,false),/变化/)
  await saveWorkplace({...a, active:false, rule:{...rule, rate:2000}})
  await saveShifts([{...db.shifts[0],date:'2027-01-01'}], today)
  db = await readLedger()
  assert.equal(payroll(db).length, 0)
  assert.equal(db.shifts[0].rule.rate,1300)
  assert.equal(db.receipts[0].expected.total,9300n)
  assert.equal(balance(db,payroll(db)),9150n)
  await saveReceipt(expected,{date:'2027-01-26',amount:8750,note:'人工更正'},today,true)
  await deleteShift('a1')
  db = await readLedger()
  assert.equal(db.receipts[0].expected.total,9300n)
  assert.equal(balance(db,payroll(db)),8900n)
  assert.equal(db.entries[0].id,'manual')
})
