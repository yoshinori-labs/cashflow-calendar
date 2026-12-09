import { useState } from 'react'
import type { FormEvent } from 'react'
import { deleteShift, saveReceipt, saveShifts, saveWorkplace } from './database'
import type { Records } from './database'
import { parseYen } from './finance'
import { payrollTitle, shiftMinutes, shiftPay } from './payroll'
import type { Payroll, Receipt, Rule, Shift, Workplace } from './payroll'

export type WorkProps = {
  records: Records
  today: string
  busy: boolean
  mutate: (write: () => Promise<void>, onSuccess?: () => void) => Promise<void>
}
type Formatter = Intl.NumberFormat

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
        {place && <p>已完成排班保留原工资规则，已到账工资也保留原确认记录。</p>}
        <div className="actions"><button className="primary">保存场所</button><button type="button" onClick={() => setEditing(undefined)}>取消</button></div>
      </fieldset>
    </form>}
  </details>
}

type ShiftEditor = { source?: Shift; copy?: boolean; date: string }

function ShiftForm({ editor, records, today, busy, mutate, close }: WorkProps & {
  editor: ShiftEditor; close: () => void
}) {
  const {source, copy, date} = editor
  const places = records.workplaces.filter(place => {
    if (!copy && source?.rule) return place.id === source.workplaceId
    return place.active || (!copy && place.id === source?.workplaceId)
  })
  const initial = places.find(place => place.id === source?.workplaceId) ?? places[0]
  const [place, setPlace] = useState(initial)
  const [hours, setHours] = useState({start: source?.start ?? initial?.start, end: source?.end ?? initial?.end, rest: source?.rest ?? initial?.rest})
  const [dates, setDates] = useState([date])
  const allPast = dates.every(value => value && value <= today)
  const [completed, setCompleted] = useState(!copy && (source?.completed ?? false))
  const editing = Boolean(source && !copy)
  function submit(event: FormEvent<HTMLFormElement>) {
    const get = formData(event)
    void mutate(() => saveShifts(dates.map(value => ({
      id: editing ? source!.id : id(), workplaceId: get('workplace'), date: value,
      start: get('start'), end: get('end'), rest: Number(get('rest')), completed: allPast && completed, note: get('note'),
    })), today), close)
  }
  return <form className="editor" data-update-editor onSubmit={submit} aria-label={editing ? '编辑排班' : copy ? '复制排班' : '添加排班'}>
    <fieldset disabled={busy}>
      <div className="form-pair">
        <label>打工场所<select name="workplace" value={place?.id ?? ''} required onChange={event => {
          const next = places.find(item => item.id === event.target.value)!
          setPlace(next)
          setHours({start: next.start, end: next.end, rest: next.rest})
        }}>{places.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {dates.map((value, index) => <label key={index}>{index ? `工作日期 ${index + 1}` : '工作日期'}
          <input type="date" required value={value} onChange={event => {
            const day = event.target.value
            setDates(dates.map((item, i) => i === index ? day : item))
            if (day > today) setCompleted(false)
          }} />
        </label>)}
        <label>上班时间<input name="start" type="time" value={hours.start} onChange={event => setHours({...hours, start: event.target.value})} required /></label>
        <label>下班时间<input name="end" type="time" value={hours.end} onChange={event => setHours({...hours, end: event.target.value})} required /></label>
        <label>休息（分钟）<input name="rest" type="number" min="0" step="1" value={hours.rest} onChange={event => setHours({...hours, rest: event.target.valueAsNumber || 0})} required /></label>
        <label>排班状态<select value={allPast && completed ? 'done' : 'planned'} disabled={!allPast} onChange={event => setCompleted(event.target.value === 'done')}>
          <option value="planned">计划中</option><option value="done">已完成</option>
        </select></label>
        <label>排班备注（选填）<input name="note" defaultValue={source?.note} /></label>
      </div>
      <p>下班早于上班时按跨午夜班次计算，归入上班日期所属的工资周期。已到账班次移动日期后仍属于原到账记录。</p>
      <div className="actions">
        {!editing && <button type="button" onClick={() => setDates([...dates, ''])}>再选一天</button>}
        {dates.length > 1 && <button type="button" onClick={() => setDates(dates.slice(0, -1))}>移除最后一天</button>}
        <button className="primary">保存排班</button>
        <button type="button" onClick={close}>取消</button>
      </div>
    </fieldset>
  </form>
}

export function DayShifts({ date, yen, ...props }: WorkProps & { date: string; yen: Formatter }) {
  const [editor, setEditor] = useState<ShiftEditor>()
  const {records, mutate, today, busy} = props
  const shifts = records.shifts.filter(shift => shift.date === date)
  const active = records.workplaces.some(place => place.active)
  return <section className="work-day" aria-label="当天排班">
    <div className="actions"><button disabled={busy || !active} onClick={() => setEditor({date})}>添加排班</button></div>
    {!active && <p>启用打工场所后即可添加排班。</p>}
    {editor && <ShiftForm key={(editor.source?.id ?? date) + String(editor.copy)} {...props} editor={editor} close={() => setEditor(undefined)} />}
    {!!shifts.length && <ul className="entries">{shifts.map(shift => {
      const place = records.workplaces.find(item => item.id === shift.workplaceId)!
      const pay = shiftPay(shift, place.rule)
      return <li key={shift.id}>
        <div className="entry-heading"><h3><i className="work-color" style={{background: place.color}} /> {place.name}</h3><strong>{yen.format(pay.total)}</strong></div>
        <p>{shift.start}–{shift.end}{shift.end < shift.start && '（次日）'} · {shift.completed ? '已完成' : '计划中'}</p>
        <p>工作 {pay.minutes} 分钟 · 基础 {yen.format(pay.base)} · 交通 {yen.format(pay.transport)}</p>
        {shift.note && <p>{shift.note}</p>}
        <div className="actions">
          <button disabled={busy} onClick={() => setEditor({source: shift, date})}>编辑排班</button>
          <button disabled={busy || !place.active} onClick={() => setEditor({source: shift, copy: true, date: ''})}>复制到其他日期</button>
          {date <= today && <button disabled={busy} onClick={() => void mutate(() => saveShifts([{...shift, completed: !shift.completed}], today))}>
            {shift.completed ? '改为计划中' : '完成排班'}
          </button>}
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
      <p>计划 {row.plannedDays} 天 · 完成 {row.completedDays} 天 · 工作 {row.minutes} 分钟</p>
      <p>基础 {yen.format(row.base)} · 交通 {yen.format(row.transport)} · 已完成报酬 {yen.format(row.completedPay)}</p>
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
