import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { monthGrid, moveMonth, tokyoToday } from './calendar'
import { openDatabase } from './database'
import './style.css'

const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']

function App() {
  const [selected, setSelected] = useState(tokyoToday)
  const [month, setMonth] = useState(() => selected.slice(0, 7))
  const [storageError, setStorageError] = useState(false)
  const today = tokyoToday()
  const [year, monthNumber] = month.split('-')
  const [dayYear, dayMonth, day] = selected.split('-')

  useEffect(() => {
    openDatabase().then(db => db.close()).catch(() => setStorageError(true))
  }, [])

  function selectDate(date: string) {
    setSelected(date)
    setMonth(date.slice(0, 7))
  }

  return (
    <main>
      <header className="masthead">
        <div>
          <p className="brand">Cashflow Calendar</p>
          <h1>现金流日历</h1>
        </div>
        <button className="today" onClick={() => selectDate(tokyoToday())}>回到今天</button>
      </header>

      {storageError && <p role="alert">本地数据库初始化失败。</p>}
      <section className="calendar" aria-labelledby="month">
        <div className="toolbar">
          <h2 id="month" aria-live="polite">{year}年 {Number(monthNumber)}月</h2>
          <div className="navigation">
            <button aria-label="上个月" onClick={() => setMonth(moveMonth(month, -1))}>‹</button>
            <button aria-label="下个月" onClick={() => setMonth(moveMonth(month, 1))}>›</button>
          </div>
        </div>
        <div className="grid">
          {weekdays.map(label => <div className="weekday" key={label}>{label}</div>)}
          {monthGrid(month).map(date => (
            <button key={date} className={date.startsWith(month) ? 'day' : 'day outside'}
              aria-label={date} aria-pressed={date === selected}
              aria-current={date === today ? 'date' : undefined} onClick={() => selectDate(date)}>
              <span>{Number(date.slice(-2))}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="details" aria-labelledby="details-title" aria-live="polite">
        <h2 id="details-title">{dayYear}年{Number(dayMonth)}月{Number(day)}日</h2>
        <p>暂无事项</p>
      </section>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<App />)

if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(error => console.error('PWA 注册失败', error))
  })
}
