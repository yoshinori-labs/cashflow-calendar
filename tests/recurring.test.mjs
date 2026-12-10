import assert from 'node:assert/strict'
import test from 'node:test'
import 'fake-indexeddb/auto'
import { actualBalance, summarize } from '../src/finance.ts'
import { changeSeries, monthDate, newSeries, occurrences, validateMonthly } from '../src/recurring.ts'
import { editSeries, readLedger, readSnapshot, saveEntry, saveNewSeries } from '../src/database.ts'
import { encodeBackup, decodeBackup } from '../src/backup.ts'

const entry = { id:'rent', type:'expense', title:'虚构房租', amount:55000, date:'2027-12-31', completed:false, note:'' }
const months = ['2027-12','2028-01','2028-02','2028-03','2028-04','2028-05']

test('repeats fixed amounts including leap days, without moving the original anchor', () => {
  const initial = newSeries('rent', entry, true)
  const rows = occurrences([initial], months)
  assert.deepEqual(rows.map(row => row.date), ['2027-12-31','2028-01-31','2028-02-29','2028-03-31','2028-04-30','2028-05-31'])
  assert.equal(monthDate('2027-02',31),'2027-02-28')
  assert.equal(rows.every(row => row.amount === 55000 && !row.completed),true)
  const after = changeSeries(initial,'2028-02','future',{...entry,date:'2028-02-29',amount:56000},true,true)
  assert.equal(occurrences([after],['2028-03']).find(row=>row.slot==='2028-03').date,'2028-03-31')
})

test('nullable bills are independent, and one-time deletion persists while stopping retains completed history', () => {
  let series = newSeries('card',entry,false)
  let rows = occurrences([series],months)
  assert.equal(rows[1].amount,null)
  assert.throws(()=>validateMonthly({...entry,amount:null,completed:true},'2028-01-31'),/填写金额/)
  series = changeSeries(series,'2028-01','one',{...entry,date:'2028-01-31',amount:4000,completed:true},true,false)
  series = changeSeries(series,'2028-02','one',null,true,false)
  rows = occurrences([series],months)
  assert.equal(rows.some(row=>row.slot==='2028-02'),false)
  assert.equal(rows.find(row=>row.slot==='2028-03').amount,null)
  series = changeSeries(series,'2028-03','future',null,true,false)
  rows = occurrences([series],months)
  const amounts = rows.flatMap(row=>row.amount===null?[]:[{...row,amount:row.amount}])
  assert.equal(rows.some(row=>row.slot==='2028-04'),false)
  assert.equal(actualBalance({baseline:{date:'2027-12-01',amount:10000},entries:amounts},'2028-04-01'),6000n)
  assert.equal(summarize(amounts,'2028-04-01').pending.expense,55000n)
})

test('atomic conversion and backup retain one series and monthly exceptions', async () => {
  await saveEntry(entry)
  await saveNewSeries({...entry,id:'unique'},false,entry.id)
  await editSeries('unique','2028-01','one',null)
  const db = await readLedger()
  assert.equal(db.entries.length,0)
  assert.equal(occurrences(db.recurring,['2028-01']).some(row=>row.slot==='2028-01'),false)
  const saved = await readSnapshot()
  assert.deepEqual((await decodeBackup(await encodeBackup(saved))).snapshot,saved)
})
