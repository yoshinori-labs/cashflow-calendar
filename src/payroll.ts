import { validateDate } from './finance.ts'
import type { CashEntry } from './finance.ts'
import { shiftTiming, workBreakdown } from './premiums.ts'
import type { MinuteRange, PremiumInput } from './premiums.ts'

export type Rule = {
  kind: 'hourly' | 'daily'
  rate: number
  transport: number
  close: number
  payOffset: 0 | 1 | 2
  payDay: number
  rounding: 'nearest' | 'down' | 'up'
}
export type Workplace = {
  id: string; name: string; color: string; active: boolean; note: string
  start: string; end: string; rest: number; rule: Rule
}
export type Shift = {
  id: string; workplaceId: string; date: string; start: string; end: string
  rest: number; completed: boolean; note: string; rule?: Rule
  premiums?: PremiumInput
}
export type PayBreakdown = {
  ordinaryMinutes: MinuteRange; nightMinutes: MinuteRange
  nightPremium: bigint; holidayPremium: bigint
  uncertainBreaks: boolean; missingScheduled: boolean; legacy: boolean
}
export type Payroll = {
  id: string; workplaceId: string; name: string; start: string; end: string; payDate: string
  plannedDays: number; completedDays: number; minutes: number
  base: bigint; transport: bigint; total: bigint; completedPay: bigint
  shiftIds: string[]
  breakdown?: PayBreakdown
}
export type Receipt = {
  id: string; expected: Payroll; amount: number; date: string; note: string
}

export function editShiftTiming(
  source: Shift, workplaceId: string, timing: Pick<Shift, 'start' | 'end' | 'rest'>,
): Shift {
  const draft = {...source, ...timing, workplaceId}
  if (!source.premiums?.breaks.length || source.premiums.useTotalRest) return draft
  if (timing.rest === source.rest) {
    try {
      workBreakdown(draft)
      return draft
    } catch { /* The previous break times no longer fit the revised shift. */ }
  }
  return {...draft, premiums:{...source.premiums, useTotalRest:true}}
}

export function shiftMinutes({start, end, rest}: Pick<Shift, 'start' | 'end' | 'rest'>) {
  const timing = shiftTiming(start, end)
  const elapsed = timing.end - timing.start
  if (!elapsed || !Number.isInteger(rest) || rest < 0 || rest >= elapsed) {
    throw new Error('上下班时间须不同，休息时间须小于班次总时长。')
  }
  return elapsed - rest
}

export function validateWorkplace(workplace: Workplace): Workplace {
  const {rule} = workplace
  const name = workplace.name.trim()
  if (!name || !/^#[0-9a-f]{6}$/i.test(workplace.color)) throw new Error('请输入场所名称及有效颜色。')
  shiftMinutes(workplace)
  if (!Number.isSafeInteger(rule.rate) || rule.rate <= 0 ||
      !Number.isSafeInteger(rule.transport) || rule.transport < 0 ||
      ![rule.close, rule.payDay].every(day => Number.isInteger(day) && day >= 0 && day <= 31) ||
      ![0, 1, 2].includes(rule.payOffset) || !['nearest', 'down', 'up'].includes(rule.rounding) ||
      !['hourly', 'daily'].includes(rule.kind)) throw new Error('请检查工资规则。')
  return {...workplace, name, note: workplace.note.trim()}
}

export function prepareShifts(drafts: Shift[], existing: Shift[], workplaces: Workplace[], today: string): Shift[] {
  const ids = new Set(drafts.map(shift => shift.id))
  const key = (s: Shift) => JSON.stringify([s.workplaceId, s.date, s.start, s.end])
  const keys = new Set(existing.filter(shift => !ids.has(shift.id)).map(key))
  return drafts.map(draft => {
    validateDate(draft.date)
    const {rest} = workBreakdown(draft)
    const scheduled = draft.premiums?.scheduledMinutes
    if (scheduled !== undefined && (!Number.isInteger(scheduled) || scheduled <= 0 || scheduled > 1440)) {
      throw new Error('请输入合同规定的每日所定劳动分钟数。')
    }
    if (draft.completed && draft.date > today) throw new Error('未来排班只能设置为计划中。')
    const workplace = workplaces.find(place => place.id === draft.workplaceId)
    const previous = existing.find(shift => shift.id === draft.id)
    if (previous?.rule && previous.workplaceId !== draft.workplaceId) {
      throw new Error('已保存历史工资规则的排班不能更换场所。')
    }
    if (!workplace || (!workplace.active && !previous)) throw new Error('请选择启用中的打工场所。')
    if (keys.has(key(draft))) throw new Error(`${draft.date} 已有相同场所和时段的排班，本次未保存。`)
    keys.add(key(draft))
    payrollCycle(draft.date, previous?.rule ?? workplace.rule)
    return {
      ...draft, rest, note: draft.note.trim(),
      rule: previous?.rule ?? (draft.completed ? {...workplace.rule} : undefined),
    }
  })
}

export function shiftPay(shift: Shift, current: Rule) {
  const rule = shift.rule ?? current
  const work = workBreakdown(shift)
  const {minutes, nightMinutes, ordinaryMinutes, holidayMinutes} = work
  const numerator = BigInt(rule.rate) * BigInt(minutes)
  const adjustment = rule.rounding === 'up' ? 59n : rule.rounding === 'nearest' ? 30n : 0n
  const base = rule.kind === 'daily' ? BigInt(rule.rate) : (numerator + adjustment) / 60n
  const transport = BigInt(rule.transport)
  const divisor = rule.kind === 'hourly' ? 60 : shift.premiums?.scheduledMinutes
  const missingScheduled = !!shift.premiums && !divisor && (nightMinutes.max > 0 || holidayMinutes.max > 0)
  function premium(minutesWorked: number, rate: bigint) {
    if (!shift.premiums || !divisor) return 0n
    const denominator = BigInt(divisor) * 100n
    return (BigInt(rule.rate) * BigInt(minutesWorked) * rate + denominator / 2n) / denominator
  }
  const breakdown: PayBreakdown = {
    nightMinutes, ordinaryMinutes,
    nightPremium: premium(nightMinutes.min, 25n),
    holidayPremium: premium(holidayMinutes.min, 35n),
    uncertainBreaks: nightMinutes.min !== nightMinutes.max || holidayMinutes.min !== holidayMinutes.max,
    missingScheduled, legacy: !shift.premiums,
  }
  return { minutes, base, transport, breakdown, total: base + transport + breakdown.nightPremium + breakdown.holidayPremium }
}

function monthDay(date: string, offset: number, day: number) {
  const start = new Date(date.slice(0, 7) + '-01T00:00:00Z')
  start.setUTCMonth(start.getUTCMonth() + offset)
  const last = new Date(start)
  last.setUTCMonth(last.getUTCMonth() + 1, 0)
  start.setUTCDate(day ? Math.min(day, last.getUTCDate()) : last.getUTCDate())
  const iso = start.toISOString().slice(0, 10)
  validateDate(iso)
  return iso
}

export function payrollCycle(date: string, rule: Rule) {
  const end = monthDay(date, date > monthDay(date, 0, rule.close) ? 1 : 0, rule.close)
  const start = new Date(monthDay(end, -1, rule.close))
  start.setUTCDate(start.getUTCDate() + 1)
  return { start: start.toISOString().slice(0, 10), end, payDate: monthDay(end, rule.payOffset, rule.payDay) }
}

export function buildPayroll(workplaces: Workplace[], shifts: Shift[], receipts: Receipt[] = []): Payroll[] {
  const byId = new Map(workplaces.map(place => [place.id, place]))
  const cycles = new Map<string, {row: Payroll; planned: Set<string>; completed: Set<string>}>()
  const locked = new Set(receipts.flatMap(receipt => receipt.expected.shiftIds))
  const ordered = [...shifts].sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.id.localeCompare(b.id))
  for (const shift of ordered) {
    if (locked.has(shift.id)) continue
    const place = byId.get(shift.workplaceId)
    if (!place) continue
    const cycle = payrollCycle(shift.date, shift.rule ?? place.rule)
    const id = `${place.id}:${cycle.end}`
    let group = cycles.get(id)
    if (!group) {
      group = {
        row: {id, workplaceId: place.id, name: place.name, ...cycle, plannedDays: 0, completedDays: 0,
          minutes: 0, base: 0n, transport: 0n, total: 0n, completedPay: 0n, shiftIds: []},
        planned: new Set(), completed: new Set(),
      }
      cycles.set(id, group)
    }
    const {row, planned, completed} = group
    const pay = shiftPay(shift, place.rule)
    if (cycle.start < row.start) row.start = cycle.start
    const days = shift.completed ? completed : planned
    days.add(shift.date)
    row.shiftIds.push(shift.id)
    row.minutes += pay.minutes
    row.base += pay.base
    row.transport += pay.transport
    row.total += pay.total
    if (!row.breakdown) {
      row.breakdown = pay.breakdown
    } else {
      for (const segment of ['ordinaryMinutes', 'nightMinutes'] as const) {
        row.breakdown[segment].min += pay.breakdown[segment].min
        row.breakdown[segment].max += pay.breakdown[segment].max
      }
      row.breakdown.nightPremium += pay.breakdown.nightPremium
      row.breakdown.holidayPremium += pay.breakdown.holidayPremium
      row.breakdown.uncertainBreaks ||= pay.breakdown.uncertainBreaks
      row.breakdown.missingScheduled ||= pay.breakdown.missingScheduled
      row.breakdown.legacy ||= pay.breakdown.legacy
    }
    if (shift.completed) row.completedPay += pay.total
  }
  return [...cycles.values()].map(({row, planned, completed}) => ({
    ...row, plannedDays: planned.size, completedDays: completed.size,
  }))
}

export function payrollTitle(payroll: Payroll): string {
  return `${payroll.name} — ${Number(payroll.end.slice(5, 7))}月工资`
}

export function payrollEntries(payroll: Payroll[], receipts: Receipt[]): CashEntry[] {
  const paid = new Set(receipts.map(receipt => receipt.id))
  return [
    ...payroll.filter(row => !paid.has(row.id)).map(row => ({
      id: 'payroll:' + row.id, title: payrollTitle(row), type: 'income' as const,
      date: row.payDate, amount: row.total, completed: false, note: '',
    })),
    ...receipts.map(receipt => ({
      id: 'payroll:' + receipt.id, title: payrollTitle(receipt.expected), type: 'income' as const,
      date: receipt.date, amount: receipt.amount, completed: true, note: receipt.note,
    })),
  ]
}
