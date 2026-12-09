import { useState } from 'react'
import type { FormEvent } from 'react'
import { deleteShift, saveReceipt, saveShifts, saveWorkplace } from './database'
import type { Records } from './database'
import { parseYen } from './finance'
import { editShiftTiming, payrollTitle, shiftMinutes, shiftPay } from './payroll'
import type { PayBreakdown, Payroll, Receipt, Rule, Shift, Workplace } from './payroll'
import type { MinuteRange } from './premiums'

export type WorkProps = {
  records: Records
  today: string
  busy: boolean
  mutate: (write: () => Promise<void>, onSuccess?: () => void) => Promise<void>
}
type Formatter = Intl.NumberFormat

function minuteLabel(minutes: MinuteRange) {
  return minutes.min === minutes.max ? minutes.min : `${minutes.min}–${minutes.max}`
}

function PremiumDetails({ details, yen }: { details?: PayBreakdown; yen: Formatter }) {
  if (!details) return <p>历史预计快照未记录普通、深夜时长及加成明细。</p>
  return <>
    <p>普通 {minuteLabel(details.ordinaryMinutes)} 分钟 · 深夜 {minuteLabel(details.nightMinutes)} 分钟</p>
    <p>深夜加成 {yen.format(details.nightPremium)}
      {details.holidayPremium > 0n && ` · 历史法定休日加成 ${yen.format(details.holidayPremium)}`}</p>
    {details.uncertainBreaks && <p>估算：休息优先从深夜时段扣除，最多扣至该时段为零。</p>}
    {details.missingScheduled && <p>估算不完整：日薪缺少所定劳动时间，相关班次的法定加成暂未计入。</p>}
    {details.legacy && <p>旧排班按原规则计算。</p>}
  </>
}

function id() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

function formData(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  const data = new FormData(event.currentTarget)
  return (name: string) => String(data.get(name) ?? '')
}

function DayRule({ name, label, value }: { name: string; label: string; value: number }) {
  return <label>{label}<select name={name} defaultValue={value}>
    <option value="0">月末</option>
    {Array.from({length: 31}, (_, index) => <option key={index} value={index + 1}>{index + 1} 日</option>)}
  </select></label>
}

export function WorkSettings({ records, busy, mutate }: WorkProps) {
  const [editing, setEditing] = useState<Workplace | 'new'>()
  const place = typeof editing === 'object' ? editing : undefined
  function submit(event: FormEvent<HTMLFormElement>) {
    const get = formData(event)
    void mutate(async () => {
      await saveWorkplace({
        id: place?.id ?? id(), name: get('name'), color: get('color'), active: place?.active ?? true,
        start: get('start'), end: get('end'), rest: Number(get('rest')), note: get('note'),
        rule: {
          kind: get('kind') as Rule['kind'], rate: parseYen(get('rate')), transport: parseYen(get('transport'), true),
          close: Number(get('close')), payOffset: Number(get('offset')) as Rule['payOffset'],
          payDay: Number(get('payDay')), rounding: get('rounding') as Rule['rounding'],
        },
      })
    }, () => setEditing(undefined))
  }
  return <details className="work-panel">
    <summary>打工场所管理</summary>
    <ul className="entries">{records.workplaces.map(item => <li key={item.id}>
      <div className="entry-heading"><h3><i className="work-color" style={{background: item.color}} /> {item.name}</h3>
        <span>{item.active ? '启用中' : '已停用'}</span></div>
      <p>{item.rule.kind === 'hourly' ? '时薪' : '日薪'} {item.rule.rate} 日元</p>
      {item.note && <p>{item.note}</p>}
      <div className="actions">
        <button disabled={busy} onClick={() => setEditing(item)}>编辑场所</button>
        <button disabled={busy} onClick={() => void mutate(() => saveWorkplace({...item, active: !item.active}), () => setEditing(undefined))}>
          {item.active ? '停用场所' : '重新启用'}
        </button>
      </div>
    </li>)}</ul>
    {!editing && <div className="actions"><button className="primary" disabled={busy} onClick={() => setEditing('new')}>新增场所</button></div>}
    {editing && <form key={place?.id ?? 'new'} className="editor" data-update-editor onSubmit={submit} aria-label="打工场所设置">
      <fieldset disabled={busy}>
        <div className="form-pair">
          <label>场所名称<input name="name" defaultValue={place?.name} required /></label>
          <label>显示颜色<input name="color" type="color" defaultValue={place?.color ?? '#006047'} /></label>
          <label>工资类型<select name="kind" defaultValue={place?.rule.kind ?? 'hourly'}><option value="hourly">时薪</option><option value="daily">日薪</option></select></label>
          <label>基础工资（日元）<input name="rate" inputMode="numeric" defaultValue={place?.rule.rate} required /></label>
          <label>默认上班<input name="start" type="time" defaultValue={place?.start ?? '09:00'} required /></label>
          <label>默认下班<input name="end" type="time" defaultValue={place?.end ?? '17:00'} required /></label>
          <label>默认休息（分钟）<input name="rest" type="number" min="0" step="1" defaultValue={place?.rest ?? 60} required /></label>
          <label>每班交通补贴（日元）<input name="transport" inputMode="numeric" defaultValue={place?.rule.transport ?? 0} required /></label>
          <DayRule name="close" label="结算日" value={place?.rule.close ?? 0} />
          <label>发薪月份<select name="offset" defaultValue={place?.rule.payOffset ?? 1}>
            <option value="0">结算当月</option><option value="1">次月</option><option value="2">次次月</option>
          </select></label>
          <DayRule name="payDay" label="发薪日" value={place?.rule.payDay ?? 25} />
          <label>工资取整<select name="rounding" defaultValue={place?.rule.rounding ?? 'nearest'}>
            <option value="nearest">四舍五入</option><option value="down">向下取整</option><option value="up">向上取整</option>
          </select></label>
          <label>场所备注（选填）<input name="note" defaultValue={place?.note} /></label>
        </div>
        <p>基础工资请填写未包含深夜或法定休日加成的通常工资。</p>
        {place && <p>已完成排班保留原工资规则，已到账工资也保留原确认记录。</p>}
        <div className="actions"><button className="primary">保存场所</button><button type="button" onClick={() => setEditing(undefined)}>取消</button></div>
      </fieldset>
    </form>}
  </details>
}

const restOptions = [0, 30, 45, 60]

function ShiftForm({ source, date, records, today, busy, mutate, close, yen }: WorkProps & {
  source?: Shift; date: string; close: () => void; yen: Formatter
}) {
  const places = records.workplaces.filter(place =>
    source?.rule ? place.id === source.workplaceId : place.active || place.id === source?.workplaceId)
  const initial = places.find(place => place.id === source?.workplaceId) ?? (places.length === 1 ? places[0] : undefined)
  const [place, setPlace] = useState(initial)
  const [start, setStart] = useState(source?.start ?? initial?.start ?? '')
  const [end, setEnd] = useState(source?.end ?? initial?.end ?? '')
  const [rest, setRest] = useState(String(source?.rest ?? initial?.rest ?? ''))
  const timing = {start, end, rest: rest === '' ? NaN : Number(rest)}
  const draft = place && (source ? editShiftTiming(source, place.id, timing) : {
    ...timing, id:'', workplaceId:place.id, date, completed:false, note:'',
    premiums:{holidayStart:false, holidayNext:false, breaks:[]},
  })
  let preview: ReturnType<typeof shiftPay> | undefined
  if (draft && place) {
    try { preview = shiftPay(draft, place.rule) } catch { /* Partial or invalid input. */ }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (draft && preview) void mutate(() => saveShifts([{...draft, id:source?.id ?? id()}], today), close)
  }

  return <form className="editor shift-editor" data-update-editor onSubmit={submit} aria-label={source ? '编辑排班' : '添加排班'}>
    <fieldset disabled={busy}>
      {places.length === 1 ? <p className="shift-place">{place?.name}</p> : <label>打工场所
        <select value={place?.id ?? ''} required onChange={event => {
          const choice = places.find(item => item.id === event.target.value)
          setPlace(choice)
          setStart(choice?.start ?? '')
          setEnd(choice?.end ?? '')
          setRest(choice ? String(choice.rest) : '')
        }}>
          <option value="" disabled>选择打工场所</option>
          {places.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>}
      <div className="shift-times">
        <label>上班时间<input type="time" value={start} onChange={event => setStart(event.target.value)} required /></label>
        <label>下班时间<input type="time" value={end} onChange={event => setEnd(event.target.value)} required /></label>
      </div>
      <label>休息（分钟）<input type="number" inputMode="numeric" min="0" step="1"
        value={rest} onChange={event => setRest(event.target.value)} required /></label>
      <div className="actions rest-options" aria-label="休息快捷选项">
        {restOptions.map(minutes => <button key={minutes} type="button" aria-pressed={rest === String(minutes)}
          onClick={() => setRest(String(minutes))}>{minutes} 分钟</button>)}
      </div>
      {preview ? <p aria-live="polite">工作 {preview.minutes} 分钟 · 预计 {yen.format(preview.total)}</p>
        : place && start && end && rest !== '' && <p>上下班时间须不同，休息时间须小于班次时长。</p>}
      {draft?.premiums?.useTotalRest && !source?.premiums?.useTotalRest &&
        <p>本次改动按休息总时长估算，原休息时段保留。</p>}
      {preview?.breakdown.missingScheduled && <p>缺少日薪换算工时，加成暂未计入。</p>}
      <div className="actions">
        <button className="primary" disabled={!preview}>保存排班</button>
        <button type="button" onClick={close}>取消</button>
      </div>
    </fieldset>
  </form>
}

export function DayShifts({ date, yen, ...props }: WorkProps & { date: string; yen: Formatter }) {
  const [editor, setEditor] = useState<Shift | 'new'>()
  const {records, mutate, busy} = props
  const shifts = records.shifts.filter(shift => shift.date === date).sort((a,b) => a.start.localeCompare(b.start))
  const active = records.workplaces.some(place => place.active)
  return <section className="work-day" aria-label="当天排班">
    <div className="actions"><button disabled={busy || !active} onClick={() => setEditor('new')}>添加排班</button></div>
    {!active && <p>启用打工场所后即可添加排班。</p>}
    {editor && <ShiftForm key={typeof editor === 'string' ? editor : editor.id} {...props} date={date}
      source={typeof editor === 'string' ? undefined : editor} yen={yen} close={() => setEditor(undefined)} />}
    {!!shifts.length && <ul className="entries">{shifts.map(shift => {
      const place = records.workplaces.find(item => item.id === shift.workplaceId)!
      const pay = shiftPay(shift, place.rule)
      return <li key={shift.id}>
        <div className="entry-heading"><h3><i className="work-color" style={{background: place.color}} /> {place.name}</h3><strong>{yen.format(pay.total)}</strong></div>
        <p>{shift.start}–{shift.end}{shift.end < shift.start && '（次日）'} · 工作 {pay.minutes} 分钟</p>
        <div className="actions">
          <button disabled={busy} onClick={() => setEditor(shift)}>编辑排班</button>
          <button className="danger" disabled={busy} onClick={() => {
            if (window.confirm('删除此排班？未到账工资将重新计算。')) void mutate(() => deleteShift(shift.id), () => setEditor(undefined))
          }}>删除排班</button>
        </div>
      </li>
    })}</ul>}
  </section>
}

function ReceiptForm({ expected, existing, today, busy, mutate, yen, close }: WorkProps & {
  expected: Payroll; existing?: Receipt; yen: Formatter; close: () => void
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    const get = formData(event)
    void mutate(() => saveReceipt(expected, {
      amount: parseYen(get('amount'), true), date: get('date'), note: get('note'),
    }, today, Boolean(existing)), close)
  }
  return <form className="editor" data-update-editor aria-label={existing ? '更正到账' : '确认工资到账'} onSubmit={submit}>
    <fieldset disabled={busy}>
      {existing && <p role="note">更正将更新实际余额。原预计金额 {yen.format(expected.total)} 将保留。</p>}
      <div className="form-pair">
        <label>实际到账金额（日元）<input name="amount" inputMode="numeric" defaultValue={String(existing?.amount ?? expected.total)} required /></label>
        <label>实际到账日期<input type="date" name="date" max={today} required defaultValue={existing?.date ?? (expected.payDate < today ? expected.payDate : today)} /></label>
        <label>到账备注（选填）<input name="note" defaultValue={existing?.note} /></label>
      </div>
      <div className="actions">
        <button className="primary">{existing ? '保存到账更正' : '保存到账确认'}</button>
        <button type="button" onClick={close}>取消</button>
      </div>
    </fieldset>
  </form>
}

export function PayrollRows({ payroll, receipts, yen, ...props }: WorkProps & {
  payroll: Payroll[]; receipts: Receipt[]; yen: Formatter
}) {
  const [editing, setEditing] = useState<string>()
  return <ul className="entries">{payroll.map(row => {
    const receipt = receipts.find(item => item.id === row.id)
    return <li key={row.id}>
      <div className="entry-heading"><h3>{payrollTitle(row)}</h3><strong className="income">+{yen.format(receipt?.amount ?? row.total)}</strong></div>
      <p>结算周期 {row.start} 至 {row.end}</p>
      <p>工作 {row.minutes} 分钟 · 基础 {yen.format(row.base)} · 交通 {yen.format(row.transport)}</p>
      <PremiumDetails details={row.breakdown} yen={yen} />
      <p>预计 {yen.format(row.total)} · 发薪日 {row.payDate} · {receipt ? `已到账 ${receipt.date}` : '未到账'}</p>
      {receipt && <p>到账差额 {yen.format(BigInt(receipt.amount) - row.total)}{receipt.note && ` · ${receipt.note}`}</p>}
      {editing === row.id
        ? <ReceiptForm {...props} expected={row} existing={receipt} yen={yen} close={() => setEditing(undefined)} />
        : <div className="actions"><button disabled={props.busy} onClick={() => setEditing(row.id)}>{receipt ? '更正到账' : '确认到账'}</button></div>}
    </li>
  })}</ul>
}

export function WorkMonth({ records, month, yen }: { records: Records; month: string; yen: Formatter }) {
  const shifts = records.shifts.filter(shift => shift.date.startsWith(month))
  const days = new Set(shifts.map(shift => shift.date)).size
  const minutes = shifts.reduce((total, shift) => total + shiftMinutes(shift), 0)
  const pay = shifts.reduce((total, shift) =>
    total + shiftPay(shift, records.workplaces.find(place => place.id === shift.workplaceId)!.rule).total, 0n)
  return <p className="work-month">本月排班 {days} 天 · {minutes} 分钟 · 劳动报酬 {yen.format(pay)}</p>
}
