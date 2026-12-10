import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { monthGrid, monthsThrough, moveMonth, tokyoToday } from './calendar'
import { deleteEntry, editSeries, readLedger, saveBaseline, saveEntry, saveNewSeries } from './database'
import type { Records } from './database'
import { actualBalance, isCompleted, monthBalance, parseYen, summarize, validateBaseline, validateEntry } from './finance'
import type { Baseline, CashEntry, Entry, EntryType } from './finance'
import { buildPayroll, payrollEntries } from './payroll'
import type { Shift } from './payroll'
import { DayShifts, PayrollRows, WorkMonth, WorkSettings } from './work'
import { appVersion, useAppUpdate } from './app-update'
import { BackupPanel } from './backup-panel'
import { occurrences, validateMonthly } from './recurring'
import type { MonthlyEntry, Occurrence, Scope } from './recurring'
import './style.css'

const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const types = [
  { key: 'income', label: '收入', sign: '+' },
  { key: 'expense', label: '支出', sign: '−' },
] as const
const yen = new Intl.NumberFormat('ja-JP', {
  style: 'currency', currency: 'JPY', maximumFractionDigits: 0,
})

type Draft = Omit<Entry, 'amount'> & { amount: string; repeat: boolean; fixed: boolean; scope: Scope; occurrence?: Occurrence }

function dateLabel(date: string) {
  const [year, month, day] = date.split('-').map(Number)
  return `${year}年${month}月${day}日`
}

function newEntry(date: string): Draft {
  return { id: '', type: 'expense', title: '', amount: '', date, completed: false, note: '', repeat: false, fixed: true, scope: 'one' }
}

function createEntryId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, '0')).join('')
}

function BaselineForm({ baseline, today, busy, onSave, onCancel }: {
  baseline?: Baseline
  today: string
  busy: boolean
  onSave: (event: FormEvent<HTMLFormElement>) => void
  onCancel?: () => void
}) {
  return (
    <form className="editor" onSubmit={onSave} aria-label="余额基准设置" data-update-editor={baseline ? '' : undefined}
      onChange={event => { event.currentTarget.dataset.updateEditor = '' }}>
      <p id="baseline-guide">填写基准日期开始时的实际可用资金。基准日前的收支已反映在这笔余额中。基准日当天起的已完成收支会另行计算，请勿重复计入。</p>
      <fieldset disabled={busy} aria-describedby="baseline-guide">
        <div className="form-pair">
          <label>初始可用余额（日元）
            <input name="amount" inputMode="text" defaultValue={baseline?.amount} required placeholder="例如 50000 或 -2000" />
          </label>
          <label>余额基准日期
            <input name="date" type="date" defaultValue={baseline?.date ?? today} required />
          </label>
        </div>
        <div className="actions">
          <button className="primary" type="submit">保存初始余额</button>
          {onCancel && <button type="button" onClick={onCancel}>取消</button>}
        </div>
      </fieldset>
    </form>
  )
}

function EntryForm({ draft, today, busy, onChange, onSave, onCancel }: {
  draft: Draft
  today: string
  busy: boolean
  onChange: (draft: Draft) => void
  onSave: (event: FormEvent<HTMLFormElement>) => void
  onCancel: () => void
}) {
  const future = draft.date > today
  const optional = (draft.repeat && !draft.fixed) || (!!draft.occurrence && (draft.scope === 'one' || !draft.repeat))
  return (
    <form className="editor" data-update-editor onSubmit={onSave} aria-label={draft.id ? '编辑收支' : '添加收支'}>
      <fieldset disabled={busy}>
        <div className="form-pair">
          <label>类型
            <select value={draft.type} onChange={event => onChange({ ...draft, type: event.target.value as EntryType })}>
              {types.map(type => <option key={type.key} value={type.key}>{type.label}</option>)}
            </select>
          </label>
          <label>收付款日期
            <input type="date" value={draft.date} required onChange={event => {
              const date = event.target.value
              onChange({ ...draft, date, completed: date > tokyoToday() ? false : draft.completed })
            }} />
          </label>
          <label>名目
            <input value={draft.title} required onChange={event => onChange({ ...draft, title: event.target.value })} />
          </label>
          <label>金额（日元）
            <input value={draft.amount} inputMode="numeric" required={!optional}
              onChange={event => onChange({ ...draft, amount: event.target.value, completed: !!event.target.value.trim() && draft.completed })} />
          </label>
          <label>状态
            <select value={draft.completed && !future ? 'completed' : 'pending'} disabled={future || !draft.amount.trim()}
              onChange={event => onChange({ ...draft, completed: event.target.value === 'completed' })}>
              <option value="pending">未完成</option>
              <option value="completed">已完成</option>
            </select>
          </label>
          <label>备注（选填）
            <input value={draft.note} onChange={event => onChange({ ...draft, note: event.target.value })} />
          </label>
        </div>
        <div className="actions">
          <label><input type="checkbox" checked={draft.repeat} onChange={event =>
            onChange({ ...draft, repeat: event.target.checked, fixed: event.target.checked ? true : draft.fixed })} /> 每月执行</label>
          {draft.repeat && <label><input type="checkbox" checked={draft.fixed} onChange={event =>
            onChange({ ...draft, fixed: event.target.checked })} /> 金额一致</label>}
          {draft.occurrence && <label>修改范围 <select value={draft.scope} onChange={event =>
            onChange({ ...draft, scope: event.target.value as Scope })}>
            <option value="one">仅本次</option><option value="future">本次及以后</option>
          </select></label>}
        </div>
        {future && <p>未来日期的记录将在发生后由你确认完成。</p>}
        <div className="actions">
          <button className="primary" type="submit">保存记录</button>
          <button type="button" onClick={onCancel}>取消</button>
        </div>
      </fieldset>
    </form>
  )
}

function App() {
  const [today, setToday] = useState(tokyoToday)
  const [selected, setSelected] = useState(today)
  const [month, setMonth] = useState(() => selected.slice(0, 7))
  const [ledger, setLedger] = useState<Records>()
  const [loadError, setLoadError] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingBaseline, setEditingBaseline] = useState(false)
  const [draft, setDraft] = useState<Draft>()
  const [deleting, setDeleting] = useState<string>()
  const saving = useRef(0)
  const update = useAppUpdate(() => !saving.current && !document.querySelector('form[data-update-editor]'))

  async function load() {
    try {
      setLedger(await readLedger())
      setLoadError('')
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : '请检查浏览器的本地存储权限。')
    }
  }

  useEffect(() => {
    window.dispatchEvent(new Event('cashflow:ready'))
    void load()
    const updateToday = () => setToday(tokyoToday())
    const timer = window.setInterval(updateToday, 30000)
    window.addEventListener('focus', updateToday)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', updateToday)
    }
  }, [])

  const [year, monthNumber] = month.split('-')
  const receipts = ledger?.receipts ?? []
  const projected = ledger ? buildPayroll(ledger.workplaces, ledger.shifts, receipts) : []
  const paid = new Map(receipts.map(receipt => [receipt.id, receipt]))
  const payroll = [...projected.filter(row => !paid.has(row.id)), ...receipts.map(receipt => receipt.expected)]
    .sort((a, b) => b.end.localeCompare(a.end))
  const dailyPayroll = payroll.filter(row => (paid.get(row.id)?.date ?? row.payDate) === selected)
  const gridDates = monthGrid(month)
  const months = [...new Set([
    ...[...gridDates, selected].map(date => date.slice(0, 7)),
    ...(ledger?.baseline ? monthsThrough(ledger.baseline.date.slice(0, 7), month) : []),
  ])]
  const recurring = occurrences(ledger?.recurring ?? [], months)
  const missing = new Set(recurring.filter(row => row.amount === null).map(row => row.date))
  const entries = [...(ledger?.entries ?? []), ...payrollEntries(projected, receipts),
    ...recurring.flatMap(row => row.amount === null ? [] : [{ ...row, amount: row.amount }])]
  const entriesByDate = new Map<string, CashEntry[]>()
  for (const entry of entries) {
    const entries = entriesByDate.get(entry.date) ?? []
    entries.push(entry)
    entriesByDate.set(entry.date, entries)
  }
  const dayEntries = [...(ledger?.entries ?? []), ...recurring].filter(entry => entry.date === selected)
  const monthly = monthBalance(ledger?.baseline,
    [...entries, ...recurring.filter(row => row.amount === null).map(row => ({ ...row, amount: null }))], month, today)
  const balance = ledger && actualBalance({baseline: ledger.baseline, entries}, today)
  const showBaseline = ledger && (!ledger.baseline || editingBaseline)

  function selectDate(date: string) {
    if (date !== selected) {
      setDraft(undefined)
      setDeleting(undefined)
      setFormError('')
    }
    setSelected(date)
    setMonth(date.slice(0, 7))
  }

  async function mutate(write: () => Promise<void>, onSuccess: () => void = () => {}) {
    saving.current += 1
    setBusy(true)
    setFormError('')
    try {
      await write()
      setLedger(await readLedger())
      onSuccess()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '无法保存，请重试。')
      requestAnimationFrame(() => document.querySelector('.error')?.scrollIntoView({ block: 'nearest' }))
    } finally {
      saving.current -= 1
      setBusy(saving.current > 0)
    }
  }

  function submitBaseline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void mutate(async () => {
      const baseline = validateBaseline({
        amount: parseYen(String(data.get('amount')), true),
        date: String(data.get('date')),
      })
      await saveBaseline(baseline)
    }, () => setEditingBaseline(false))
  }

  function submitEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft) return
    void mutate(async () => {
      const { id, type, title, date, completed, note, amount, occurrence, repeat, fixed, scope } = draft
      const entry = validateMonthly({ id: occurrence?.id ?? (repeat ? createEntryId() : id || createEntryId()),
        type, title, date, completed, note, amount: amount.trim() ? parseYen(amount) : null }, tokyoToday())
      if (occurrence) await editSeries(occurrence.seriesId, occurrence.slot, scope, entry, repeat, fixed)
      else if (repeat) await saveNewSeries(entry, fixed, id || undefined)
      else {
        if (entry.amount === null) throw new Error('请填写金额。')
        await saveEntry({ ...entry, amount: entry.amount })
      }
    }, () => {
      setDraft(undefined)
      selectDate(draft.date)
    })
  }

  function toggle(entry: MonthlyEntry | Occurrence) {
    void mutate(async () => {
      if (entry.amount === null) throw new Error('请先填写金额。')
      const updated = validateEntry({ id: entry.id, date: entry.date, title: entry.title, type: entry.type,
        note: entry.note, amount: entry.amount, completed: !entry.completed }, tokyoToday())
      if ('seriesId' in entry) await editSeries(entry.seriesId, entry.slot, 'one', updated)
      else await saveEntry(updated)
    })
  }

  const work = ledger && { records: ledger, today, busy, mutate }
  const workplacesById = new Map(ledger?.workplaces.map(place => [place.id, place]))
  const shiftsByDate = new Map<string, Shift[]>()
  for (const shift of ledger?.shifts ?? []) {
    const dayShifts = shiftsByDate.get(shift.date) ?? []
    dayShifts.push(shift)
    shiftsByDate.set(shift.date, dayShifts)
  }

  return (
    <main>
      <header className="masthead">
        <div>
          <p className="brand">Cashflow Calendar</p>
          <h1>现金流日历</h1>
        </div>
        <button className="today" onClick={() => {
          const date = tokyoToday()
          setToday(date)
          selectDate(date)
        }}>回到今天</button>
      </header>

      {loadError && <p role="alert">无法读取本地数据库。{loadError} <button onClick={load}>重试</button></p>}
      {!ledger && !loadError && <p role="status">正在读取本地记录…</p>}
      <section className="balance" aria-labelledby="balance-title">
        <div className="toolbar">
          <div>
            <h2 id="balance-title">当前实际余额</h2>
            <p className="balance-value" data-testid="balance">{balance === undefined ? '—' : yen.format(balance)}</p>
            {ledger?.baseline && <p className="muted">基准日期 {dateLabel(ledger.baseline.date)}</p>}
          </div>
          {ledger?.baseline && !editingBaseline &&
            <button disabled={busy} onClick={() => { setEditingBaseline(true); setFormError('') }}>编辑初始余额</button>}
        </div>
        {showBaseline && (
          <div className="balance-setup">
            {!ledger.baseline && <h3>设置初始余额</h3>}
            <BaselineForm baseline={ledger.baseline} today={today} busy={busy} onSave={submitBaseline}
              onCancel={ledger.baseline ? () => { setEditingBaseline(false); setFormError('') } : undefined} />
          </div>
        )}
      </section>
      {formError && <p role="alert" className="error">{formError}</p>}

      <section className="calendar" aria-labelledby="month">
        <div className="toolbar">
          <h2 id="month" aria-live="polite">{year}年 {Number(monthNumber)}月</h2>
          <div className="navigation">
            <button aria-label="上个月" onClick={() => setMonth(moveMonth(month, -1))}>‹</button>
            <button aria-label="下个月" onClick={() => setMonth(moveMonth(month, 1))}>›</button>
          </div>
        </div>
        {ledger && <WorkMonth records={ledger} month={month} yen={yen} />}
        <div className="grid">
          {weekdays.map(label => <div className="weekday" key={label}>{label}</div>)}
          {gridDates.map(date => {
            const totals = summarize(entriesByDate.get(date) ?? [], today)
            const shifts = shiftsByDate.get(date)?.sort((a,b) => a.start.localeCompare(b.start)) ?? []
            return (
              <button key={date} className={date.startsWith(month) ? 'day' : 'day outside'}
                aria-label={date} aria-pressed={date === selected}
                aria-description={shifts.length ? shifts.map(shift =>
                  `${workplacesById.get(shift.workplaceId)?.name ?? ''} ${shift.start}–${shift.end}，休息 ${shift.rest} 分钟`).join('；') : undefined}
                aria-current={date === today ? 'date' : undefined} onClick={() => selectDate(date)}>
                <span className="day-number">{Number(date.slice(-2))}</span>
                {shifts.map(shift =>
                  <span key={shift.id} className="day-work" title={workplacesById.get(shift.workplaceId)?.name}
                    style={{borderColor: workplacesById.get(shift.workplaceId)?.color}}>
                    <time>{shift.start}</time><span className="day-work-separator">–</span><time>{shift.end}</time>
                    <span className="day-work-rest">休 {shift.rest} 分</span>
                  </span>
                )}
                {missing.has(date) && <span className="day-total">待填</span>}
                {types.map(type => {
                  const done = totals.completed[type.key]
                  const pending = totals.pending[type.key]
                  const total = done + pending
                  if (!total) return null
                  const description = `${type.label}合计 ${yen.format(total)}，已完成 ${yen.format(done)}，未完成 ${yen.format(pending)}`
                  return (
                    <span key={type.key} className={`day-total ${type.key}`} title={description}>
                      {done > 0n && <i className="dot solid" />}
                      {pending > 0n && <i className="dot" />}
                      <span className="day-amount">{type.sign}{yen.format(total).replace('￥', '')}</span>
                    </span>
                  )
                })}
              </button>
            )
          })}
        </div>
        <p className="legend"><i className="dot solid" /> 已完成 <i className="dot" /> 未完成</p>
        {ledger && <section className="forecast" aria-label="月底余额预测">
          {monthly ? <>
            <dl className="forecast-summary">
              <div><dt>月初余额</dt><dd>{yen.format(monthly.opening)}</dd></div>
              <div><dt>本月收入合计</dt><dd>{yen.format(monthly.income)}</dd></div>
              <div><dt>本月支出合计</dt><dd>{yen.format(monthly.expense)}</dd></div>
            </dl>
            <p className="forecast-closing">月底预计余额 <strong data-testid="month-closing"
              className={monthly.closing < 0n ? 'expense' : monthly.closing > 0n ? 'income' : undefined}>
              {yen.format(monthly.closing)}
            </strong></p>
            {monthly.missing > 0 && <p>有 {monthly.missing} 笔账单金额待填写</p>}
            {monthly.overdue > 0 && <p>有 {monthly.overdue} 笔逾期未完成，仅按预计处理。</p>}
            {ledger.baseline?.date.startsWith(month) && <p>从基准日 {ledger.baseline.date} 起算。</p>}
          </> : <p>暂无余额数据</p>}
        </section>}
      </section>

      <section className="details" aria-labelledby="details-title">
        <div className="details-header">
          <h2 id="details-title" aria-live="polite">{dateLabel(selected)}</h2>
          <button className="primary" disabled={!ledger || busy}
            onClick={() => { setDraft(newEntry(selected)); setFormError('') }}>添加收支</button>
        </div>
        {work && <DayShifts key={selected} {...work} date={selected} yen={yen} />}
        {draft && <EntryForm draft={draft} today={today} busy={busy} onChange={setDraft} onSave={submitEntry}
          onCancel={() => { setDraft(undefined); setFormError('') }} />}
        {ledger && !dayEntries.length && !dailyPayroll.length && !ledger.shifts.some(shift => shift.date === selected) && !draft && <p>暂无事项</p>}
        {work && dailyPayroll.length > 0 &&
          <PayrollRows key={selected} {...work} payroll={dailyPayroll} receipts={receipts} yen={yen} />}
        {dayEntries.length > 0 && (
          <ul className="entries">
            {dayEntries.map(entry => {
              const type = types[entry.type === 'income' ? 0 : 1]
              const completed = entry.amount !== null && isCompleted({ ...entry, amount: entry.amount }, today)
              const occurrence = 'seriesId' in entry ? entry : undefined
              return (
                <li key={entry.id}>
                  <div className="entry-heading">
                    <h3>{entry.title}</h3>
                    <strong className={type.key}>{entry.amount === null ? '待填' : type.sign + yen.format(entry.amount)}</strong>
                  </div>
                  <p>{type.label} · {completed ? '已完成' : '未完成'}</p>
                  {entry.note && <p>{entry.note}</p>}
                  <div className="actions">
                    <button disabled={busy} onClick={() => {
                      setDraft({ ...entry, amount: entry.amount === null ? '' : String(entry.amount),
                        repeat: !!occurrence, fixed: occurrence?.fixed ?? true, scope: 'one', occurrence })
                      setFormError('')
                      requestAnimationFrame(() => document.querySelector('[aria-label="编辑收支"]')?.scrollIntoView({ block: 'nearest' }))
                    }}>{entry.amount === null ? '填写金额' : '编辑'}</button>
                    {entry.amount !== null && entry.date <= today && <button disabled={busy} onClick={() => toggle(entry)}>
                      {completed ? '标记未完成' : '标记已完成'}
                    </button>}
                    <button className="danger" disabled={busy} onClick={() => {
                      if (occurrence) setDeleting(entry.id)
                      else if (window.confirm(`删除「${entry.title}」？`)) {
                        void mutate(() => deleteEntry(entry.id), () => {
                          if (draft?.id === entry.id) setDraft(undefined)
                        })
                      }
                    }}>删除</button>
                  </div>
                  {occurrence && deleting === entry.id && <div className="actions" aria-label="删除范围">
                    {(['one', 'future'] as const).map(scope =>
                      <button key={scope} disabled={busy} onClick={() => void mutate(
                        () => editSeries(occurrence.seriesId, occurrence.slot, scope, null),
                        () => { setDeleting(undefined); if (draft?.id === entry.id) setDraft(undefined) },
                      )}>{scope === 'one' ? '仅本次' : '本次及以后'}</button>)}
                    <button onClick={() => setDeleting(undefined)}>取消</button>
                  </div>}
                </li>
              )
            })}
          </ul>
        )}
      </section>
      {work && <WorkSettings {...work} />}
      {work && <details className="work-panel">
        <summary>工资结算</summary>
        <p>工资按各场所的结算周期汇总。已到账记录保留确认时的预计金额。</p>
        {payroll.length ? <PayrollRows {...work} payroll={payroll} receipts={receipts} yen={yen} /> : <p>暂无工资周期</p>}
      </details>}
      {ledger && <BackupPanel busy={busy} mutate={mutate}
        canRestore={() => !saving.current && !document.querySelector('form[data-update-editor]:not([data-backup-form])')} />}
      <footer className="work-panel" aria-label="版本管理">
        <p>当前运行版本 <strong>V{appVersion}</strong></p>
        <div className="actions">
          {update.supported && <button disabled={update.busy} onClick={() => void update.check()}>检查更新</button>}
          {update.available && <button className="primary" disabled={update.busy} onClick={() => void update.apply()}>立即更新</button>}
          {update.available && !update.deferred &&
            <button disabled={update.busy} onClick={update.defer}>稍后更新</button>}
        </div>
        {update.available && !update.deferred && <p role="status">发现新版本 V{update.available.version}，已下载并校验。</p>}
        {update.available && update.deferred && <p>待更新版本 V{update.available.version}</p>}
        {update.busy && <p role="status">正在切换版本……</p>}
        {update.message && <p role="status">{update.message}</p>}
      </footer>
    </main>
  )
}

createRoot(document.getElementById('root')!, {
  onUncaughtError(error) {
    console.error(error)
    window.dispatchEvent(new Event('cashflow:failed'))
  },
}).render(<App />)
