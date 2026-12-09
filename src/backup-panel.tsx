import { useEffect, useState } from 'react'
import type { ChangeEvent } from 'react'
import { decodeBackup, describeSnapshot, encodeBackup, maxBackupBytes } from './backup'
import type { Snapshot } from './backup'
import { readSnapshot, restoreSnapshot } from './database'

type Preview = { exportedAt: string; snapshot: Snapshot; current: Snapshot }

function BackupSummary({ snapshot }: { snapshot: Snapshot }) {
  const { first, last, baseline, projected } = describeSnapshot(snapshot)
  return <ul className="backup-summary">
    <li>基准余额 {baseline ? `¥${baseline.amount.toLocaleString('ja-JP')}（${baseline.date}）` : '未设置'}</li>
    <li>收支 {snapshot.entries.length} 笔，场所 {snapshot.workplaces.length} 个，排班 {snapshot.shifts.length} 笔</li>
    <li>已到账工资 {snapshot.receipts.length} 笔，预计工资 {projected} 笔，设置 {snapshot.preferences.length} 项</li>
    <li>日期范围 {first ? `${first} 至 ${last}` : '无日期记录'}</li>
  </ul>
}

export function BackupPanel({ busy, canRestore, mutate }: {
  busy: boolean
  canRestore: () => boolean
  mutate: (write: () => Promise<void>, onSuccess?: () => void) => Promise<void>
}) {
  const [preview, setPreview] = useState<Preview>()
  const [confirm, setConfirm] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [file, setFile] = useState<File>()
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!file) return
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])

  async function exportFile() {
    setWorking(true)
    setError('')
    try {
      const snapshot = await readSnapshot()
      const date = new Date()
      const text = await encodeBackup(snapshot, date)
      const bytes = new TextEncoder().encode(text)
      if (bytes.byteLength > maxBackupBytes) throw new Error('账本超过 20 MB，无法生成此格式的可恢复备份。')
      setFile(new File([bytes], `cashflow-calendar-${date.toISOString().replace(/[:.]/g, '-')}.json`, {type:'application/json'}))
      setStatus('备份已生成。请保存到“文件”、iCloud Drive 或电脑。')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '生成备份失败。')
    } finally { setWorking(false) }
  }

  async function select(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!selected) return
    setWorking(true)
    setError('')
    setStatus('')
    setPreview(undefined)
    setConfirm(false)
    try {
      if (selected.size > maxBackupBytes) throw new Error('备份文件超过 20 MB。')
      const backup = await decodeBackup(await selected.text())
      setPreview({ ...backup, current: await readSnapshot() })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法读取备份。')
    } finally { setWorking(false) }
  }

  async function share() {
    if (!file) return
    try { await navigator.share({ files: [file] }) }
    catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'AbortError')) setError('无法打开分享，请使用下载链接。')
    }
  }

  function restore() {
    if (!preview || !confirm || busy || working) return
    if (!canRestore()) {
      setError('请先保存或取消其他正在编辑的内容。')
      return
    }
    setError('')
    setStatus('')
    void mutate(() => restoreSnapshot(preview.snapshot, preview.current), () => {
      setPreview(undefined)
      setConfirm(false)
      setStatus('账本已完整恢复。')
    })
  }

  return <section className="work-panel" aria-labelledby="backup-title">
    <h2 id="backup-title">数据备份与恢复</h2>
    <p>账本目前保存在这台设备。请定期将 JSON 备份保存到应用之外，以便重新安装或更换设备后恢复。</p>
    <div className="actions"><button disabled={busy || working} onClick={() => void exportFile()}>导出备份</button></div>
    {file && url && <p>
      <a href={url} download={file.name}>下载 JSON 备份</a>
      {navigator.canShare?.({files:[file]}) &&
        <button className="backup-share" onClick={() => void share()}>分享或存储到“文件”</button>}
    </p>}
    <form className="editor" aria-label="从备份恢复" data-update-editor={preview || working ? '' : undefined}
      data-backup-form onSubmit={event => {event.preventDefault(); restore()}}>
      <fieldset disabled={busy || working}>
        <label>从备份恢复 <input type="file" accept=".json,application/json" onChange={event => void select(event)} /></label>
        {preview && <>
          <h3>待恢复的备份</h3>
          <p>导出时间 {new Date(preview.exportedAt).toLocaleString('zh-CN', {timeZone:'Asia/Tokyo'})}（东京时间）</p>
          <BackupSummary snapshot={preview.snapshot} />
          <h3>当前本地账本</h3>
          <BackupSummary snapshot={preview.current} />
          <p>恢复会整体替换当前账本。建议先导出当前账本备用。</p>
          <label><input type="checkbox" checked={confirm} onChange={event => setConfirm(event.target.checked)} /> 我确认用此备份替换当前账本</label>
          <div className="actions">
            <button className="danger" disabled={!confirm}>确认替换并恢复</button>
            <button type="button" onClick={() => {setPreview(undefined); setConfirm(false)}}>取消恢复</button>
          </div>
        </>}
      </fieldset>
    </form>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert" className="error">{error}</p>}
  </section>
}
