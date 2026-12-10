import { validateDate, validateEntry } from './finance.ts'
import type { Entry } from './finance.ts'

export const recurringKey = 'monthly-entries'
export type MonthlyEntry = Omit<Entry, 'amount'> & { amount: number | null }
type Template = Pick<MonthlyEntry, 'type' | 'title' | 'amount' | 'note'> & { day: number }
type Segment = { month: string; rule: Template | null }
export type Series = { id: string; segments: Segment[]; overrides: { month: string; entry: MonthlyEntry | null; keep?: boolean }[] }
export type Occurrence = MonthlyEntry & { seriesId: string; slot: string; fixed: boolean }
export type Scope = 'one' | 'future'

export function monthDate(month: string, day: number) {
  const last = new Date(month + '-01T00:00:00Z')
  last.setUTCMonth(last.getUTCMonth() + 1, 0)
  return month + '-' + String(Math.min(day, last.getUTCDate())).padStart(2, '0')
}

function template(series: Series, month: string) {
  return [...series.segments].reverse().find(segment => segment.month <= month)?.rule
}

export function occurrences(series: Series[], months: string[]): Occurrence[] {
  const requested = new Set(months)
  return series.flatMap(item => {
    const overrides = new Map(item.overrides.map(row => [row.month, row]))
    return [...new Set([...months, ...overrides.keys()])].flatMap(slot => {
      const rule = template(item, slot)
      const saved = overrides.get(slot)
      const override = saved?.entry
      if (override === null || (!rule && !override?.completed && !saved?.keep)) return []
      if (!override && !requested.has(slot)) return []
      const id = `monthly:${item.id}:${slot}`
      const entry = override ?? (rule && { id, type: rule.type, title: rule.title, note: rule.note,
        amount: rule.amount, date: monthDate(slot, rule.day), completed: false })
      return entry ? [{ ...entry, id, seriesId: item.id, slot, fixed: rule?.amount != null }] : []
    })
  })
}

export function validateMonthly(entry: MonthlyEntry, today: string): MonthlyEntry {
  if (entry.amount !== null) return validateEntry({ ...entry, amount: entry.amount }, today)
  if (entry.completed) throw new Error('请先填写金额。')
  const { amount: _validated, ...checked } = validateEntry({ ...entry, amount: 1 }, today)
  return { ...checked, amount: null }
}

function ruleFor(entry: MonthlyEntry, fixed: boolean, day = Number(entry.date.slice(8))): Template {
  if (fixed && entry.amount === null) throw new Error('金额一致的周期需要填写金额。')
  return { type: entry.type, title: entry.title, note: entry.note, amount: fixed ? entry.amount : null, day }
}

export function newSeries(id: string, entry: MonthlyEntry, fixed: boolean): Series {
  const month = entry.date.slice(0, 7)
  return { id, segments: [{ month, rule: ruleFor(entry, fixed) }], overrides: [{ month, entry }] }
}

export function changeSeries(
  series: Series, slot: string, scope: Scope, entry: MonthlyEntry | null, repeat: boolean, fixed: boolean,
): Series {
  const current = occurrences([series], [slot]).find(row => row.slot === slot)
  if (!current) throw new Error('这笔收支已变更，请刷新后重试。')
  let segments = series.segments
  let next = entry
  if (scope === 'future') {
    const active = template(series, slot)
    if (entry && repeat && entry.date.slice(0, 7) !== slot) {
      throw new Error('修改本次及以后时，请在本月内选择执行日期。跨月改期可选仅本次。')
    }
    const day = active && entry?.date === monthDate(slot, active.day) ? active.day : undefined
    segments = [...segments.filter(segment => segment.month < slot), {
      month: slot, rule: entry && repeat ? ruleFor(entry, fixed, day) : null,
    }]
    if (!entry && current.completed) next = current
  }
  const overrides = series.overrides.filter(row => row.month !== slot)
  if (next) {
    overrides.push({ month: slot, entry: next, keep: scope === 'future' && !repeat || undefined })
  } else {
    overrides.push({ month: slot, entry: null })
  }
  return { ...series, segments, overrides }
}

export function validateSeries(value: unknown): void {
  if (!Array.isArray(value)) throw new Error('重复收支备份无效。')
  const ids = new Set<string>()
  const month = (value: string) => validateDate(value + '-01')
  for (const item of value as Series[]) {
    if (typeof item?.id !== 'string' || !item.id || ids.has(item.id) ||
        !Array.isArray(item.segments) || !item.segments.length || !Array.isArray(item.overrides)) {
      throw new Error('重复收支备份无效。')
    }
    ids.add(item.id)
    let previous = ''
    for (const segment of item.segments) {
      month(segment.month)
      if (segment.month <= previous) throw new Error('重复收支周期顺序无效。')
      previous = segment.month
      if (segment.rule === null) continue
      const rule = segment.rule
      if (!Number.isInteger(rule.day) || rule.day < 1 || rule.day > 31) throw new Error('重复日期无效。')
      checkEntry({ ...rule, id: item.id, date: monthDate(segment.month, rule.day), completed: false })
    }
    const slots = new Set<string>()
    for (const row of item.overrides) {
      month(row.month)
      if (slots.has(row.month)) throw new Error('存在重复收支月份。')
      if (row.keep !== undefined && typeof row.keep !== 'boolean') throw new Error('重复收支备份无效。')
      slots.add(row.month)
      if (row.entry !== null) checkEntry(row.entry)
    }
  }
}

function checkEntry(entry: MonthlyEntry) {
  if (typeof entry?.id !== 'string' || !['income', 'expense'].includes(entry.type) ||
      typeof entry.completed !== 'boolean' || typeof entry.note !== 'string') throw new Error('重复收支记录无效。')
  validateMonthly(entry, '9999-12-31')
}
