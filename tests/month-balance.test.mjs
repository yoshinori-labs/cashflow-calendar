import assert from 'node:assert/strict'
import test from 'node:test'
import { monthsThrough } from '../src/calendar.ts'
import { actualBalance, monthBalance } from '../src/finance.ts'
import { buildPayroll, payrollEntries } from '../src/payroll.ts'
import { newSeries, occurrences } from '../src/recurring.ts'

const baseline = { date:'2026-12-10',amount:10000 }
const today = '2026-12-20'
const row = (id,date,type,amount,completed=false)=>({id,date,type,amount,completed,title:id,note:''})

test('carries projected balances across years and ignores transactions before the baseline', () => {
  const rent = newSeries('rent',row('rent','2026-12-15','expense',6000),true)
  const bills = newSeries('bills',row('bills','2026-12-16','expense',1000),false)
  const recurring = occurrences([rent,bills],monthsThrough('2026-12','2027-02'))
  const entries = [row('before','2026-12-09','income',10000,true),row('paid','2026-12-11','income',5000,true),...recurring]
  const dec = monthBalance(baseline,entries,'2026-12',today)
  assert.deepEqual(dec,{opening:10000n,income:5000n,expense:7000n,closing:8000n,missing:0,overdue:2})
  assert.deepEqual(monthBalance(baseline,entries,'2027-01',today),
    {opening:8000n,income:0n,expense:6000n,closing:2000n,missing:1,overdue:2})
  assert.equal(monthBalance(baseline,entries,'2027-02',today).closing,-4000n)
  assert.equal(monthBalance(baseline,entries,'2026-11',today),undefined)
  assert.equal(monthBalance(undefined,entries,'2026-12',today),undefined)
  entries[1].amount=6000
  assert.equal(monthBalance(baseline,entries,'2027-02',today).closing,-3000n)
  assert.equal(actualBalance({baseline,entries:entries.filter(item=>item.amount!==null)},today),16000n)
})

test('a wage receipt replaces its forecast and moves the income to its actual date', () => {
  const rule={kind:'daily',rate:8000,transport:0,close:0,payOffset:1,payDay:5,rounding:'nearest'}
  const workplace={id:'work',name:'虚构打工场所',rule}
  const shift={id:'shift',workplaceId:'work',date:'2026-12-14',start:'09:00',end:'17:00',rest:60,completed:false}
  const [expected]=buildPayroll([workplace],[shift])
  assert.equal(monthBalance(baseline,payrollEntries([expected],[]),'2026-12',today).income,0n)
  assert.equal(monthBalance(baseline,payrollEntries([expected],[]),'2027-01',today).income,8000n)
  const receipts=[{id:expected.id,expected,amount:7600,date:'2026-12-19',note:''}]
  const entries=payrollEntries([expected],receipts)
  assert.equal(entries.length,1)
  assert.equal(monthBalance(baseline,entries,'2027-01',today).opening,17600n)
  assert.equal(monthBalance(baseline,entries,'2027-01',today).income,0n)
  assert.equal(actualBalance({baseline,entries},today),17600n)
})
