export type EntryType = 'income' | 'expense'
export type Baseline = { date: string; amount: number }
export type Entry = {
  id: string
  type: EntryType
  title: string
  amount: number
  date: string
  completed: boolean
  note: string
}
export type Ledger = { baseline?: Baseline; entries: Entry[] }
export type CashEntry = Omit<Entry, 'amount'> & { amount: number | bigint }

export function validateDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) {
    throw new Error('请输入有效的日期。')
  }
  const parsed = new Date(date)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error('请输入有效的日期。')
  }
}

export function parseYen(value: string, signed = false): number {
  const text = value.trim()
  const amount = Number(text)
  if (!(signed ? /^-?\d+$/ : /^\d+$/).test(text) ||
      !Number.isSafeInteger(amount) || (!signed && amount <= 0)) {
    throw new Error(signed ? '请输入可精确保存的整数日元。' : '金额必须是可精确保存的正整数日元。')
  }
  return amount === 0 ? 0 : amount
}

export function validateBaseline(baseline: Baseline): Baseline {
  validateDate(baseline.date)
  if (!Number.isSafeInteger(baseline.amount)) throw new Error('请输入可精确保存的整数日元。')
  return baseline
}

export function validateEntry(entry: Entry, today: string): Entry {
  validateDate(entry.date)
  const title = entry.title.trim()
  if (!title) throw new Error('请输入名目。')
  if (!Number.isSafeInteger(entry.amount) || entry.amount <= 0) throw new Error('金额必须是正整数日元。')
  if (entry.completed && entry.date > today) throw new Error('未来日期的收支只能标记为未完成。')
  return { ...entry, title, note: entry.note.trim() }
}

export function isCompleted(entry: CashEntry, today: string): boolean {
  return entry.completed && entry.date <= today
}

export function actualBalance({ baseline, entries }: { baseline?: Baseline; entries: CashEntry[] }, today: string): bigint | undefined {
  if (!baseline) return undefined
  let balance = BigInt(baseline.amount)
  for (const entry of entries) {
    if (entry.date >= baseline.date && isCompleted(entry, today)) {
      const amount = BigInt(entry.amount)
      balance += entry.type === 'income' ? amount : -amount
    }
  }
  return balance
}

export function summarize(entries: CashEntry[], today: string) {
  const totals = {
    completed: { income: 0n, expense: 0n },
    pending: { income: 0n, expense: 0n },
  }
  for (const entry of entries) {
    const status = isCompleted(entry, today) ? 'completed' : 'pending'
    totals[status][entry.type] += BigInt(entry.amount)
  }
  return totals
}

export function monthBalance(
  baseline: Baseline | undefined,
  entries: readonly (Omit<CashEntry, 'amount'> & { amount: CashEntry['amount'] | null })[],
  month: string,
  today: string,
) {
  if (!baseline || month < baseline.date.slice(0, 7)) return undefined
  let opening = BigInt(baseline.amount)
  let income = 0n
  let expense = 0n
  let missing = 0
  let overdue = 0
  for (const entry of entries) {
    const entryMonth = entry.date.slice(0, 7)
    if (entry.date < baseline.date || entryMonth > month) continue
    if (!entry.completed && entry.date < today) overdue++
    if (entry.amount === null) {
      missing++
      continue
    }
    const amount = BigInt(entry.amount)
    if (entryMonth < month) opening += entry.type === 'income' ? amount : -amount
    else if (entry.type === 'income') income += amount
    else expense += amount
  }
  return { opening, income, expense, closing: opening + income - expense, missing, overdue }
}
