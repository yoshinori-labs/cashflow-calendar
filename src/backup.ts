import { validateDate, validateBaseline } from './finance.ts'
import type { Baseline, Entry } from './finance.ts'
import { buildPayroll, payrollCycle, shiftPay, validateWorkplace } from './payroll.ts'
import { recurringKey, validateSeries } from './recurring.ts'
import type { Payroll, Receipt, Shift, Workplace } from './payroll.ts'

export type Snapshot = {
  preferences: [string, unknown][]
  entries: Entry[]
  workplaces: Workplace[]
  shifts: Shift[]
  receipts: Receipt[]
}

export const backupStores = ['preferences', 'entries', 'workplaces', 'shifts', 'receipts'] as const
const marker = '$cashflowBigInt'
export const maxBackupBytes = 20 * 1024 * 1024

export function canonical(value: unknown): string {
  if (typeof value === 'bigint') return JSON.stringify({ [marker]: String(value) })
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) invalid()
    const object = value as Record<string, unknown>
    if (Object.hasOwn(object, marker)) invalid()
    return '{' + Object.keys(object).sort().filter(key => object[key] !== undefined)
      .map(key => JSON.stringify(key) + ':' + canonical(object[key])).join(',') + '}'
  }
  if (value !== null && !['string', 'boolean', 'number'].includes(typeof value)) invalid()
  if (typeof value === 'number' && !Number.isFinite(value)) invalid()
  return JSON.stringify(value)
}

function invalid(): never {
  throw new Error('备份格式或账本数据无效。')
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  return value as Record<string, unknown>
}

function str(value: unknown): string {
  if (typeof value !== 'string') invalid()
  return value
}

function date(value: unknown): string {
  const day = str(value)
  validateDate(day)
  return day
}

function id(value: unknown): string {
  const name = str(value)
  if (!name.trim()) invalid()
  return name
}

function integer(value: unknown, min = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) invalid()
  return value
}

function money(value: unknown): bigint {
  if (typeof value !== 'bigint' || value < 0n) invalid()
  return value
}

function bool(value: unknown) {
  if (typeof value !== 'boolean') invalid()
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) invalid()
  return value
}

function unique(value: unknown, key: (row: unknown) => string) {
  const rows = list(value)
  if (new Set(rows.map(key)).size !== rows.length) invalid()
  return rows
}

function payroll(value: unknown): Payroll {
  const row = object(value)
  id(row.id); id(row.workplaceId); str(row.name)
  if (date(row.start) > date(row.end) || row.id !== row.workplaceId + ':' + row.end) invalid()
  date(row.payDate)
  for (const key of ['plannedDays', 'completedDays', 'minutes']) integer(row[key])
  const ids = unique(row.shiftIds, id)
  if (!ids.length) invalid()
  const total = money(row.total)
  let expected = money(row.base) + money(row.transport)
  if (money(row.completedPay) > total) invalid()
  if (row.breakdown !== undefined) {
    const detail = object(row.breakdown)
    expected += money(detail.nightPremium) + money(detail.holidayPremium)
    for (const key of ['ordinaryMinutes', 'nightMinutes']) {
      const range = object(detail[key])
      if (integer(range.min) > integer(range.max)) invalid()
    }
    for (const key of ['uncertainBreaks', 'missingScheduled', 'legacy']) bool(detail[key])
  }
  if (total !== expected) invalid()
  return row as unknown as Payroll
}

export function validateSnapshot(value: unknown): Snapshot {
  const data = object(value)
  if (Object.keys(data).length !== backupStores.length) invalid()
  const preferences = unique(data.preferences, value => {
    if (!Array.isArray(value) || value.length !== 2) invalid()
    const key = id(value[0])
    if (key === 'baseline') validateBaseline(object(value[1]) as Baseline)
    if (key === recurringKey) validateSeries(value[1])
    return key
  })
  const entries = unique(data.entries, value => {
    const entry = object(value)
    if (!['income', 'expense'].includes(str(entry.type))) invalid()
    id(entry.title); str(entry.note); date(entry.date); integer(entry.amount, 1); bool(entry.completed)
    return id(entry.id)
  })
  const workplaces = unique(data.workplaces, value => {
    const place = object(value) as unknown as Workplace
    bool(place.active)
    validateWorkplace(place)
    return id(place.id)
  }) as Workplace[]
  const byPlace = new Map(workplaces.map(place => [place.id, place]))
  const shifts = unique(data.shifts, value => {
    const shift = object(value) as unknown as Shift
    const place = byPlace.get(shift.workplaceId)
    if (!place) invalid()
    date(shift.date); str(shift.note); bool(shift.completed); integer(shift.rest)
    if (shift.rule !== undefined) validateWorkplace({...place, rule: shift.rule})
    if (shift.premiums !== undefined) {
      const premium = object(shift.premiums)
      bool(premium.holidayStart); bool(premium.holidayNext)
      if (premium.useTotalRest !== undefined) bool(premium.useTotalRest)
      for (const interval of list(premium.breaks)) {
        const breakTime = object(interval)
        str(breakTime.start); str(breakTime.end)
      }
      if (premium.scheduledMinutes !== undefined && integer(premium.scheduledMinutes, 1) > 1440) invalid()
    }
    payrollCycle(shift.date, shift.rule ?? place.rule)
    shiftPay(shift, place.rule)
    return id(shift.id)
  }) as Shift[]
  const paidShifts = new Set<string>()
  const receipts = unique(data.receipts, value => {
    const receipt = object(value)
    const expected = payroll(receipt.expected)
    if (receipt.id !== expected.id || !byPlace.has(expected.workplaceId)) invalid()
    for (const shiftId of expected.shiftIds) {
      if (paidShifts.has(shiftId)) invalid()
      paidShifts.add(shiftId)
    }
    integer(receipt.amount); date(receipt.date); str(receipt.note)
    return id(receipt.id)
  }) as Receipt[]
  return { preferences: preferences as Snapshot['preferences'], entries: entries as Entry[], workplaces, shifts, receipts }
}

async function digest(value: unknown) {
  if (!globalThis.crypto?.subtle) throw new Error('备份需要通过 HTTPS 或本机地址打开。')
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(value)))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function encodeBackup(snapshot: Snapshot, now = new Date()) {
  const payload = { format: 'cashflow-calendar', version: 1, exportedAt: now.toISOString(), snapshot }
  return canonical({ ...payload, sha256: await digest(payload) })
}

export async function decodeBackup(text: string) {
  if (new TextEncoder().encode(text).byteLength > maxBackupBytes) throw new Error('备份文件超过 20 MB。')
  let raw: unknown
  try {
    raw = JSON.parse(text, (_key, value: unknown) => {
      if (!value || typeof value !== 'object' || !Object.hasOwn(value, marker)) return value
      const encoded = object(value)
      const digits = str(encoded[marker])
      if (Object.keys(encoded).length !== 1 || !/^(0|-?[1-9]\d{0,79})$/.test(digits)) invalid()
      return BigInt(digits)
    })
  } catch { invalid() }
  const envelope = object(raw)
  if (envelope.format !== 'cashflow-calendar' || envelope.version !== 1 || Object.keys(envelope).length !== 5) {
    throw new Error('此文件不是支持的现金流日历备份。')
  }
  const exportedAt = str(envelope.exportedAt)
  if (!Number.isFinite(Date.parse(exportedAt))) invalid()
  const { sha256, ...payload } = envelope
  if (sha256 !== await digest(payload)) throw new Error('备份校验失败，文件可能已损坏。')
  return { exportedAt, snapshot: validateSnapshot(envelope.snapshot) }
}

export function describeSnapshot(snapshot: Snapshot) {
  let first = ''
  let last = ''
  const baseline = snapshot.preferences.find(([key]) => key === 'baseline')?.[1] as Baseline | undefined
  const dates = [
    ...(baseline ? [baseline.date] : []), ...snapshot.entries.map(row => row.date),
    ...snapshot.shifts.map(row => row.date),
    ...snapshot.receipts.flatMap(row => [row.date, row.expected.start, row.expected.end]),
  ]
  for (const day of dates) {
    if (!first || day < first) first = day
    if (day > last) last = day
  }
  const paid = new Set(snapshot.receipts.map(row => row.id))
  const projected = buildPayroll(snapshot.workplaces, snapshot.shifts, snapshot.receipts).filter(row => !paid.has(row.id)).length
  return { first, last, baseline, projected }
}
