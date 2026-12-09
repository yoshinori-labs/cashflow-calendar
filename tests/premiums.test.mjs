import assert from 'node:assert/strict'
import test from 'node:test'
import 'fake-indexeddb/auto'
import { actualBalance } from '../src/finance.ts'
import { buildPayroll, editShiftTiming, payrollEntries, prepareShifts, shiftPay } from '../src/payroll.ts'
import { readLedger, saveBaseline, saveReceipt, saveShifts, saveWorkplace } from '../src/database.ts'

const rule = {kind:'hourly',rate:1200,transport:200,close:0,payOffset:1,payDay:25,rounding:'nearest'}
const options = {holidayStart:false,holidayNext:false,breaks:[]}
const shift = (start,end,change={}) => ({
  id:'s',workplaceId:'w',date:'2026-12-31',start,end,rest:0,completed:true,note:'',premiums:options,...change,
})
const today = '2027-02-01'
const workplace = {id:'w',name:'虚构场所',color:'#006041',active:true,start:'18:00',end:'02:00',rest:0,note:'',rule}

test('simplified editing keeps historical fields and uses total rest when exact intervals no longer apply', () => {
  const prior = shift('21:00','06:00',{
    note:'历史备注', rule, rest:30,
    premiums:{...options,holidayNext:true,breaks:[{start:'23:45',end:'00:15'}]},
  })
  assert.deepEqual(editShiftTiming(prior,'w',{start:'21:00',end:'06:00',rest:30}),prior)
  const changed = editShiftTiming(prior,'w',{start:'21:00',end:'06:00',rest:60})
  assert.equal(changed.note,prior.note)
  assert.equal(changed.completed,prior.completed)
  assert.equal(changed.rule,prior.rule)
  assert.equal(changed.premiums.holidayNext,true)
  assert.deepEqual(changed.premiums.breaks,prior.premiums.breaks)
  assert.equal(changed.premiums.useTotalRest,true)
  const [saved] = prepareShifts([changed],[prior],[workplace],today)
  assert.equal(saved.rest,60)
  assert.equal(shiftPay(saved,rule).breakdown.nightPremium,1800n)
})

test('counts Tokyo night minutes including 22:00 and excluding 05:00', () => {
  for (const [start,end,expected] of [
    ['08:00','16:00',0],['22:00','23:00',60],['03:00','05:00',120],
    ['21:30','01:30',210],['21:00','06:00',420],['04:30','05:30',30],['05:00','06:00',0],
  ]) {
    const pay=shiftPay(shift(start,end),rule)
    assert.deepEqual(pay.breakdown.nightMinutes,{min:expected,max:expected})
    assert.equal(pay.breakdown.nightPremium,BigInt(expected)*5n)
    assert.equal(pay.breakdown.ordinaryMinutes.min,pay.minutes-expected)
  }
})

test('deducts exact daytime, nighttime, and cross-midnight breaks and flags unknown allocation', () => {
  const exact=shiftPay(shift('21:00','06:00',{premiums:{...options,breaks:[
    {start:'21:15',end:'21:45'},{start:'23:45',end:'00:15'},{start:'04:45',end:'05:15'},
  ]}}),rule)
  assert.equal(exact.minutes,450)
  assert.deepEqual(exact.breakdown.nightMinutes,{min:375,max:375})
  assert.deepEqual(exact.breakdown.ordinaryMinutes,{min:75,max:75})
  assert.equal(exact.breakdown.uncertainBreaks,false)
  const uncertain=shiftPay(shift('21:00','06:00',{rest:60}),rule)
  assert.deepEqual(uncertain.breakdown.nightMinutes,{min:360,max:420})
  assert.equal(uncertain.breakdown.nightPremium,1800n)
  assert.equal(uncertain.breakdown.uncertainBreaks,true)
  for (const breaks of [
    [{start:'18:00',end:'19:00'}],
    [{start:'22:00',end:'23:00'},{start:'22:30',end:'23:15'}],
  ]) assert.throws(()=>shiftPay(shift('21:00','06:00',{premiums:{...options,breaks}}),rule))
})

test('applies 35% holiday and additive 60% overlap only to explicitly selected civil dates', () => {
  const day=shiftPay(shift('09:00','10:00',{premiums:{...options,holidayStart:true}}),rule)
  assert.equal(day.base+day.breakdown.holidayPremium,1620n)
  const night=shiftPay(shift('22:00','23:00',{premiums:{...options,holidayStart:true}}),rule)
  assert.equal(night.total-night.transport,1920n)
  const into=shiftPay(shift('23:00','02:00',{premiums:{...options,holidayNext:true}}),rule)
  const out=shiftPay(shift('23:00','02:00',{premiums:{...options,holidayStart:true}}),rule)
  assert.equal(into.breakdown.holidayPremium,840n)
  assert.equal(out.breakdown.holidayPremium,420n)
  for (const date of ['2027-01-01','2027-01-02','2027-01-03']) {
    assert.equal(shiftPay(shift('09:00','10:00',{date}),rule).breakdown.holidayPremium,0n)
  }
})

test('daily wages require the contractual divisor and preserve integer yen', () => {
  const daily={...rule,kind:'daily',rate:9600}
  const missing=shiftPay(shift('22:00','23:00'),daily)
  assert.equal(missing.total,9800n)
  assert.equal(missing.breakdown.missingScheduled,true)
  const listed=shiftPay(shift('22:00','23:00',{premiums:{...options,scheduledMinutes:480,holidayStart:true}}),daily)
  assert.equal(listed.total,10520n)
  assert.equal(listed.breakdown.missingScheduled,false)
  assert.throws(()=>prepareShifts([shift('22:00','23:00',{premiums:{...options,scheduledMinutes:0}})],[],[workplace],today))
})

test('requires an explicit adoption for existing estimates and preserves paid balances and receipt snapshots', async () => {
  await saveBaseline({date:'2026-12-01',amount:1000})
  await saveWorkplace(workplace)
  const legacy=shift('22:00','01:00',{premiums:undefined})
  await saveShifts([legacy],today)
  let records=await readLedger()
  let rows=buildPayroll(records.workplaces,records.shifts,records.receipts)
  assert.equal(rows[0].total,3800n)
  assert.equal(rows[0].breakdown.legacy,true)
  const money=(rows,records)=>actualBalance({...records,entries:payrollEntries(rows,records.receipts)},today)
  assert.equal(money(rows,records),1000n)
  await saveShifts([{...legacy,premiums:options}],today)
  records=await readLedger()
  rows=buildPayroll(records.workplaces,records.shifts,records.receipts)
  assert.equal(rows[0].total,4700n)
  assert.equal(rows[0].end,'2026-12-31')
  assert.equal(rows[0].payDate,'2027-01-25')
  assert.equal(rows[0].breakdown.nightPremium,900n)
  await saveReceipt(rows[0],{amount:4500,date:'2027-01-25',note:'手动调整'},today,false)
  await saveShifts([{...legacy,end:'02:00',premiums:options}],today)
  records=await readLedger()
  assert.equal(records.receipts[0].expected.total,4700n)
  assert.equal(records.receipts[0].expected.breakdown.nightPremium,900n)
  assert.equal(money(buildPayroll(records.workplaces,records.shifts,records.receipts),records),5500n)
})
