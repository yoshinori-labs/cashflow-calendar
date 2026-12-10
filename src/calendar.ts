export function tokyoToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now)
  const get = (type: string) => parts.find(part => part.type === type)?.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function moveMonth(month: string, offset: number): string {
  const [year, number] = month.split('-').map(Number)
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7)
}

export function monthGrid(month: string): string[] {
  const [year, number] = month.split('-').map(Number)
  const first = new Date(Date.UTC(year, number - 1, 1))
  const leading = (first.getUTCDay() + 6) % 7
  return Array.from({ length: 42 }, (_, index) =>
    new Date(Date.UTC(year, number - 1, index - leading + 1)).toISOString().slice(0, 10),
  )
}

export function monthsThrough(first: string, last: string): string[] {
  const months: string[] = []
  const cursor = new Date(first + '-01T00:00:00Z')
  for (let month = first; month <= last; ) {
    months.push(month)
    if (month === last) break
    cursor.setUTCMonth(cursor.getUTCMonth() + 1)
    month = cursor.toISOString().slice(0, 7)
  }
  return months
}
