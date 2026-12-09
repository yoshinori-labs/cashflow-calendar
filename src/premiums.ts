export type PremiumInput = {
  holidayStart: boolean
  holidayNext: boolean
  breaks: { start: string; end: string }[]
  useTotalRest?: boolean
  scheduledMinutes?: number
}
export type MinuteRange = { min: number; max: number }

export function clockMinute(time: string): number {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('请输入有效的时间。')
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
}

export function shiftTiming(startTime: string, endTime: string) {
  const start = clockMinute(startTime)
  const end = clockMinute(endTime)
  return { start, end: end < start ? end + 1440 : end }
}

export function workBreakdown(shift: {
  start: string; end: string; rest: number; premiums?: PremiumInput
}) {
  const {start, end} = shiftTiming(shift.start, shift.end)
  const recorded = shift.premiums?.useTotalRest ? [] : shift.premiums?.breaks ?? []
  const breaks = recorded.map(interval => {
    let from = clockMinute(interval.start)
    let to = clockMinute(interval.end)
    if (from < start) from += 1440
    if (to < from) to += 1440
    if (from >= to || to > end) throw new Error('休息时段必须在班次内，且结束时间须晚于开始。')
    return {from, to}
  }).sort((a,b) => a.from - b.from)
  if (breaks.some((interval,i) => i > 0 && interval.from < breaks[i-1].to)) {
    throw new Error('休息时段不可重叠。')
  }
  const detailedRest = breaks.reduce((sum, interval) => sum + interval.to - interval.from, 0)
  const rest = breaks.length ? detailedRest : shift.rest
  if (!Number.isInteger(rest) || rest < 0 || rest >= end - start) {
    throw new Error('上下班时间须不同，休息时间须小于班次总时长。')
  }
  const minutes = end - start - rest
  const unknownRest = breaks.length ? 0 : rest
  let night = 0
  let holiday = 0
  let pause = 0
  for (let minute = start; minute < end; minute++) {
    while (pause < breaks.length && breaks[pause].to <= minute) pause++
    if (pause < breaks.length && breaks[pause].from <= minute) continue
    const time = minute % 1440
    if (time >= 1320 || time < 300) night++
    if (minute < 1440 ? shift.premiums?.holidayStart : shift.premiums?.holidayNext) holiday++
  }
  const range = (count: number): MinuteRange => ({
    min: Math.max(0, count - unknownRest), max: Math.min(count, minutes),
  })
  const nightMinutes = range(night)
  return {
    minutes, rest, nightMinutes,
    ordinaryMinutes: {min: minutes - nightMinutes.max, max: minutes - nightMinutes.min},
    holidayMinutes: range(holiday),
  }
}
