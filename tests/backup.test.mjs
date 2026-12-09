import assert from 'node:assert/strict'
import test from 'node:test'
import 'fake-indexeddb/auto'
import { encodeBackup, decodeBackup, describeSnapshot } from '../src/backup.ts'
import { readSnapshot, restoreSnapshot, saveBaseline, readLedger } from '../src/database.ts'
import { actualBalance } from '../src/finance.ts'
import { buildPayroll, payrollEntries } from '../src/payroll.ts'

const huge = 15000000000000000n
const rule = {kind:'daily',rate:8000,transport:0,close:0,payOffset:1,payDay:5,rounding:'nearest'}
const fixture = {
  preferences:[['baseline',{date:'2026-11-01',amount:1000}],['locale','ja-JP']],
  entries:[{id:'test-income',type:'income',title:'虚构记录',amount:125,date:'2026-11-01',completed:true,note:''}],
  workplaces:[{id:'test',name:'虚构打工场所',color:'#006047',active:false,note:'',start:'20:00',end:'01:00',rest:0,rule}],
  shifts:[
    {id:'paid',workplaceId:'test',date:'2026-11-20',start:'20:00',end:'01:00',rest:0,completed:true,note:'',rule},
    {id:'pending',workplaceId:'test',date:'2026-12-01',start:'22:00',end:'01:00',rest:30,completed:false,note:'',
      premiums:{holidayStart:true,holidayNext:false,breaks:[{start:'23:00',end:'23:30'}],scheduledMinutes:480}},
  ],
  receipts:[{id:'test:2026-11-30',date:'2026-12-05',amount:500,note:'虚构到账',expected:{
    id:'test:2026-11-30',workplaceId:'test',name:'虚构打工场所',start:'2026-11-01',end:'2026-11-30',payDate:'2026-12-05',
    plannedDays:0,completedDays:1,minutes:300,base:huge,transport:0n,total:huge,completedPay:huge,shiftIds:['paid'],
  }}],
}

test('versioned backup round trips full ledger and arbitrarily large integer yen', async () => {
  const file = await encodeBackup(fixture, new Date('2026-12-08T00:00:00Z'))
  assert.match(file, /"\$cashflowBigInt":"15000000000000000"/)
  const decoded = await decodeBackup(file)
  assert.deepEqual(decoded.snapshot, fixture)
  assert.equal(decoded.exportedAt, '2026-12-08T00:00:00.000Z')
  assert.deepEqual(describeSnapshot(decoded.snapshot), {
    first:'2026-11-01',last:'2026-12-05',baseline:{date:'2026-11-01',amount:1000},projected:1,
  })
})

test('rejects corrupted backups, unsupported versions, missing parents and duplicates', async () => {
  const file = await encodeBackup(fixture)
  await assert.rejects(decodeBackup(file.replace('15000000000000000','15000000000000001')), /校验/)
  await assert.rejects(decodeBackup(file.replace('"version":1','"version":2')), /不支持|不是支持/)
  await assert.rejects(decodeBackup(await encodeBackup({...fixture, workplaces:[]})), /无效/)
  await assert.rejects(decodeBackup(await encodeBackup({...fixture, entries:[...fixture.entries,...fixture.entries]})), /无效/)
})

test('restore is atomic, guards concurrent changes, and never duplicates payroll or the baseline', async () => {
  const initial = await readSnapshot()
  await restoreSnapshot(fixture, initial)
  const saved = await readSnapshot()
  assert.deepEqual(saved, fixture)
  const records = await readLedger()
  const projected = buildPayroll(records.workplaces,records.shifts,records.receipts)
  assert.equal(projected.length,1)
  assert.equal(actualBalance({...records,entries:[...records.entries,...payrollEntries(projected,records.receipts)]},'2026-12-09'),1625n)
  const broken = {...fixture, preferences:[...fixture.preferences,['uncloneable',() => {}]]}
  await assert.rejects(restoreSnapshot(broken, saved))
  assert.deepEqual(await readSnapshot(), saved)
  await saveBaseline({date:'2026-11-01',amount:2000})
  await assert.rejects(restoreSnapshot(fixture,saved),/发生变化/)
  assert.equal((await readLedger()).baseline.amount,2000)
})
