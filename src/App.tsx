import { useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { BarChart3, Check, ChevronRight, Home, Plus, Settings as SettingsIcon, Target, Trash2, X } from 'lucide-react'
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts'
import { db, ensureDefaults } from './db'
import { ATTRIBUTES, type ActionItem, type AttributeName, type ActionKind } from './types'
import { addDays, awardPoints, clampDayDecrease, lvFromExp, splitPoints, toDateKey } from './rules'
import { judgeWithGemini } from './gemini'
import { SURVEY_QUESTIONS, suggestedWeight, adjustedWeightByCompletion, needsFollowupByCompletion, completionRateForPeriod } from './survey'

const uid = () => crypto.randomUUID()

type Tab = 'home' | 'actions' | 'todo' | 'status' | 'settings'

const ATTRIBUTE_DESCRIPTIONS: Record<AttributeName, string> = {
  '力': '運動・体力づくり',
  '知性': '読書・学習',
  '性格': '思いやり・感謝',
  '端麗さ': '身だしなみ・自己管理',
  'カリスマ性': '生活習慣・環境づくり',
  '将来性': '資産管理・キャリア',
}

export default function App() {
  const [tab, setTab] = useState<Tab>('home')
  const [ready, setReady] = useState(false)
  const actions = useLiveQuery(() => db.actions.toArray(), []) ?? []
  const records = useLiveQuery(() => db.records.toArray(), []) ?? []
  const expChanges = useLiveQuery(() => db.expChanges.toArray(), []) ?? []
  const lvHistory = useLiveQuery(() => db.lvHistory.toArray(), []) ?? []
  const settingsRows = useLiveQuery(() => db.settings.toArray(), []) ?? []
  const settings = settingsRows[0]
  const fileRef = useRef<HTMLInputElement>(null)
  const [setupOpen, setSetupOpen] = useState(false)

  useEffect(() => {
    ensureDefaults().then(async () => {
      await processMissedYesterday()
      const row = await db.settings.get('settings')
      setSetupOpen(!row?.initialSetupComplete)
      setReady(true)
    })
  }, [])

  async function processMissedYesterday() {
    await ensureDefaults()
    const row = await db.settings.get('settings')
    if (!row) return
    const today = toDateKey()
    const yesterday = addDays(today, -1)
    if (row.lastMissCheckDate === yesterday) return

    const yesterdayDate = new Date(`${yesterday}T12:00:00`)
    if (row.restWeekday !== null && yesterdayDate.getDay() === row.restWeekday) {
      await db.settings.update('settings', { lastMissCheckDate: yesterday })
      return
    }

    const allActions = await db.actions.toArray()
    const yesterdayRecords = await db.records.where('date').equals(yesterday).toArray()
    const checkedIds = new Set(yesterdayRecords.map(r => r.actionId))
    const missed = allActions.filter(a => {
      if (!a.active || a.kind !== '継続' || checkedIds.has(a.id)) return false
      if (a.createdAt.slice(0, 10) > yesterday) return false
      if (a.frequency === '曜日指定' && a.weekday !== yesterdayDate.getDay()) return false
      return true
    })

    const byAttribute: Record<AttributeName, number> = Object.fromEntries(ATTRIBUTES.map(n => [n, 0])) as Record<AttributeName, number>
    await db.transaction('rw', db.records, db.expChanges, db.lvHistory, db.settings, async () => {
      for (const action of missed) {
        const recordId = uid()
        await db.records.add({ id: recordId, actionId: action.id, date: yesterday, result: '未達成' })
        const total = awardPoints(action.weight, action.amount)
        for (const split of splitPoints(total, action.allocations)) {
          const delta = split.delta
          byAttribute[split.name] -= delta
        }
      }
      for (const name of ATTRIBUTES) {
        const raw = byAttribute[name]
        const delta = clampDayDecrease(raw)
        if (delta !== 0) {
          await db.expChanges.add({ id: uid(), date: yesterday, attribute: name, delta, recordId: '' })
        }
      }
      await db.settings.update('settings', { lastMissCheckDate: yesterday })
    })
    await saveLvHistories(yesterday)
  }

  async function saveLvHistories(date: string) {
    const row = await db.settings.get('settings')
    if (!row) return
    const changes = await db.expChanges.toArray()
    for (const name of ATTRIBUTES) {
      const exp = changes.filter(c => c.attribute === name && c.date <= date).reduce((n, c) => n + c.delta, 0)
      await db.lvHistory.put({ id: `${date}-${name}`, date, attribute: name, lv: lvFromExp(row.initialLv[name], exp) })
    }
  }

  const expByAttribute = useMemo(() => {
    const result = Object.fromEntries(ATTRIBUTES.map(n => [n, 0])) as Record<AttributeName, number>
    for (const change of expChanges) result[change.attribute] += change.delta
    return result
  }, [expChanges])

  const currentLv = useMemo(() => {
    const initial = settings?.initialLv ?? Object.fromEntries(ATTRIBUTES.map(n => [n, 30])) as Record<AttributeName, number>
    return Object.fromEntries(ATTRIBUTES.map(n => [n, lvFromExp(initial[n], expByAttribute[n])])) as Record<AttributeName, number>
  }, [settings, expByAttribute])

  async function awardAction(action: ActionItem, kind: '達成' | '実行してしまった') {
    const today = toDateKey()
    const recordId = uid()
    await db.records.add({ id: recordId, actionId: action.id, date: today, result: kind === '達成' ? '達成' : '実行してしまった' })
    await db.transaction('rw', db.expChanges, async () => {
      if (action.kind === '継続' && kind === '達成') {
        const total = awardPoints(action.weight, action.amount)
        for (const split of splitPoints(total, action.allocations)) {
          if (split.delta) await db.expChanges.add({ id: uid(), date: today, attribute: split.name, delta: split.delta, recordId })
        }
      } else if (action.kind === '逆アクション' && kind === '実行してしまった') {
        const total = 10 * action.weight
        for (const split of splitPoints(total, action.allocations)) {
          if (split.delta) await db.expChanges.add({ id: uid(), date: today, attribute: split.name, delta: -split.delta, recordId })
        }
      } else if (action.kind === 'Todo' && kind === '達成') {
        const total = 5 * awardPoints(action.weight, action.amount)
        for (const split of splitPoints(total, action.allocations)) {
          if (split.delta) await db.expChanges.add({ id: uid(), date: today, attribute: split.name, delta: split.delta, recordId })
        }
      }
    })
    await saveLvHistories(today)
  }

  if (!ready) return <div className="loading">読み込み中…</div>

  return (
    <div className="app-shell">
      <main>
        {tab === 'home' && <HomePage actions={actions} records={records} lv={currentLv} exp={expByAttribute} onAward={awardAction} />}
        {tab === 'actions' && <ActionPage actions={actions.filter(a => a.kind !== 'Todo')} kind="action" />}
        {tab === 'todo' && <ActionPage actions={actions.filter(a => a.kind === 'Todo')} kind="todo" onTodoAward={action => awardAction(action, '達成')} />}
        {tab === 'status' && <StatusPage lv={currentLv} exp={expByAttribute} history={lvHistory} />}
        {tab === 'settings' && <SettingsPage settings={settings} fileRef={fileRef} onSetup={() => setSetupOpen(true)} />}
      </main>
      {setupOpen && <InitialSetup onClose={() => setSetupOpen(false)} />}
      <nav className="tabbar">
        <TabButton icon={<Home />} label="ホーム" active={tab === 'home'} onClick={() => setTab('home')} />
        <TabButton icon={<Target />} label="行動" active={tab === 'actions'} onClick={() => setTab('actions')} />
        <TabButton icon={<Check />} label="Todo" active={tab === 'todo'} onClick={() => setTab('todo')} />
        <TabButton icon={<BarChart3 />} label="ステータス" active={tab === 'status'} onClick={() => setTab('status')} />
        <TabButton icon={<SettingsIcon />} label="設定" active={tab === 'settings'} onClick={() => setTab('settings')} />
      </nav>
    </div>
  )
}

function TabButton({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void }) {
  return <button className={`tab ${active ? 'active' : ''}`} onClick={onClick}>{icon}<span>{label}</span></button>
}

function HomePage({ actions, records, lv, exp, onAward }: { actions: ActionItem[]; records: any[]; lv: Record<AttributeName, number>; exp: Record<AttributeName, number>; onAward: (a: ActionItem, k: '達成' | '実行してしまった') => void }) {
  const today = toDateKey()
  const todayRecords = records.filter(r => r.date === today)
  const checked = new Set(todayRecords.filter(r => r.result === '達成').map(r => r.actionId))
  const repeated = actions.filter(a => a.active && a.kind === '継続')
  const bad = actions.filter(a => a.active && a.kind === '逆アクション')

  return <>
    <header className="page-header"><div><p className="eyebrow">TODAY</p><h1>今日の記録</h1></div></header>
    <section className="status-strip">
      {ATTRIBUTES.map(name => <div className="mini-status" key={name}><span>{name}</span><strong>Lv.{lv[name]}</strong><small>{ATTRIBUTE_DESCRIPTIONS[name]}</small></div>)}
    </section>
    <section>
      <h2>継続項目</h2>
      {repeated.length === 0 ? <Empty text="継続項目を登録しましょう" /> : repeated.map(a => {
        const done = checked.has(a.id)
        return <div className="record-card" key={a.id}><button className={`check ${done ? 'done' : ''}`} onClick={() => !done && onAward(a, '達成')}><Check /></button><div className="card-main"><strong>{a.name}</strong><span>{a.frequency}{a.weekday !== undefined ? `（${['日','月','火','水','木','金','土'][a.weekday]}）` : ''}</span></div></div>
      })}
    </section>
    <section>
      <h2>逆アクション</h2>
      {bad.length === 0 ? <Empty text="逆アクションはまだありません" /> : bad.map(a => <div className="record-card" key={a.id}><div className="card-main"><strong>{a.name}</strong><span>実行したら記録</span></div><button className="small-danger" onClick={() => onAward(a, '実行してしまった')}>実行した</button></div>)}
    </section>
  </>
}

function Empty({ text }: { text: string }) { return <div className="empty">{text}</div> }

function ActionPage({ actions, kind, onTodoAward }: { actions: ActionItem[]; kind: 'action' | 'todo'; onTodoAward?: (action: ActionItem) => void }) {
  const [editing, setEditing] = useState<ActionItem | null>(null)
  const [open, setOpen] = useState(false)
  return <>
    <header className="page-header"><div><p className="eyebrow">{kind === 'todo' ? 'LONG TERM' : 'DAILY ACTION'}</p><h1>{kind === 'todo' ? 'Todo' : '行動'}</h1></div><button className="icon-button" onClick={() => { setEditing(null); setOpen(true) }}><Plus /></button></header>
    {kind === 'todo' && <div className="notice">日常のTodoではなく、期限のない大きな長期目標を登録してください。</div>}
    <section>{actions.length === 0 ? <Empty text={kind === 'todo' ? '長期目標がありません' : '行動がありません'} /> : actions.map(a => <ActionCard key={a.id} action={a} kind={kind} onEdit={() => { setEditing(a); setOpen(true) }} onAward={onTodoAward} />)}</section>
    {open && <ActionModal initial={editing} kind={kind} onClose={() => setOpen(false)} />}
  </>
}

function ActionCard({ action, kind, onEdit, onAward }: { action: ActionItem; kind: 'action' | 'todo'; onEdit: () => void; onAward?: (action: ActionItem) => void }) {
  return <div className="action-card" onClick={onEdit}><div><strong>{action.name}</strong><span>{action.kind} · 重み{action.weight} · {action.allocations.map(a => `${a.name}${Math.round(a.ratio * 100)}%`).join(' / ')}</span></div>{kind === 'todo' && onAward ? <button className="small-danger" onClick={e => { e.stopPropagation(); onAward(action) }}>達成</button> : <ChevronRight />}</div>
}

function ActionModal({ initial, kind, onClose }: { initial: ActionItem | null; kind: 'action' | 'todo'; onClose: () => void }) {
  const [draftId] = useState(initial?.id ?? uid())
  const [name, setName] = useState(initial?.name ?? '')
  const [actionKind, setActionKind] = useState<ActionKind>(initial?.kind ?? (kind === 'todo' ? 'Todo' : '継続'))
  const [frequency, setFrequency] = useState<'毎日' | '曜日指定'>(initial?.frequency ?? '毎日')
  const [weekday, setWeekday] = useState(initial?.weekday ?? 1)
  const [weight, setWeight] = useState(initial?.weight ?? 3)
  const [amount, setAmount] = useState<1 | 2 | 3>(initial?.amount ?? 1)
  const [selected, setSelected] = useState<AttributeName[]>(initial?.allocations.map(a => a.name) ?? ['力'])
  const [judgementStatus, setJudgementStatus] = useState('未判定')
  const [followupQuestion, setFollowupQuestion] = useState<string | null>(null)
  const [followupAnswer, setFollowupAnswer] = useState('')
  const [followupCount, setFollowupCount] = useState(0)

  function toggleName(name: AttributeName) {
    setSelected(prev => prev.includes(name) ? (prev.length > 1 ? prev.filter(n => n !== name) : prev) : [...prev, name])
  }

  async function save() {
    if (!name.trim()) return
    const ratio = 1 / selected.length
    const item: ActionItem = {
      id: draftId, name: name.trim(), kind: kind === 'todo' ? 'Todo' : actionKind,
      frequency: actionKind === '継続' ? frequency : '毎日', weekday: frequency === '曜日指定' ? weekday : undefined,
      allocations: selected.map(name => ({ name, ratio })), weight, amount, active: initial?.active ?? true,
      createdAt: initial?.createdAt ?? new Date().toISOString(),
    }
    await db.actions.put(item)
    onClose()
  }

  async function remove() {
    if (initial) await db.actions.delete(initial.id)
    onClose()
  }

  async function judgeAction() {
    const answers = await db.surveyAnswers.toArray()
    const survey: Record<string, number[]> = Object.fromEntries([...ATTRIBUTES, '共通'].map(name => [
      name,
      answers.filter(a => SURVEY_QUESTIONS.find(q => q.id === a.questionId)?.attribute === name).map(a => a.answer),
    ]))

    const priorFollowups = await db.followups.where('actionId').equals(draftId).toArray()
    const settings = await db.settings.get('settings')
    const completionRecords = initial ? await db.records.where('actionId').equals(draftId).toArray() : []
    const completionRate = initial ? completionRateForPeriod({
      actionCreatedAt: initial.createdAt,
      frequency: initial.frequency,
      weekday: initial.weekday,
      restWeekday: settings?.restWeekday ?? null,
      records: completionRecords,
      today: toDateKey(),
    }) : null

    if (!settings?.apiKey) {
      const selectedAnswers = [...selected.flatMap(name => survey[name] ?? []), ...(survey['共通'] ?? [])]
      const suggested = suggestedWeight(selectedAnswers)
      setWeight(completionRate === null ? suggested : adjustedWeightByCompletion(suggested, completionRate))
      if (completionRate !== null && needsFollowupByCompletion(completionRate) && priorFollowups.length < 2) {
        setFollowupQuestion('この行動の達成率が低めです。続けにくかった理由や障害を教えてください')
        setJudgementStatus('APIキーなしの手動モードです。回答は端末内に保存され、属性・重み・量は手動で調整できます')
      } else {
        setJudgementStatus('APIキーなしのため、アンケート回答から手動の重みを提案しました。属性・重み・量は手動で選択できます')
      }
      return
    }

    try {
      const judgement = await judgeWithGemini({
        action: name,
        type: kind === 'todo' ? 'Todo' : actionKind,
        frequency,
        survey,
        followups: priorFollowups.map(f => ({ question: f.question, answer: f.answer })),
        apiKey: settings.apiKey,
      })
      setSelected(judgement.attributes.map(a => a.name))
      setWeight(completionRate === null ? judgement.weight : adjustedWeightByCompletion(judgement.weight, completionRate))
      setAmount(judgement.amount)
      setJudgementStatus(judgement.reason)
      if ((judgement.needs_question || (completionRate !== null && needsFollowupByCompletion(completionRate))) && priorFollowups.length < 2) {
        setFollowupQuestion(judgement.question ?? '達成率が低い内容ですが、行動のしやすさや障害について教えてください')
      }
    } catch {
      const selectedAnswers = [...selected.flatMap(name => survey[name] ?? []), ...(survey['共通'] ?? [])]
      setWeight(completionRate === null ? suggestedWeight(selectedAnswers) : adjustedWeightByCompletion(suggestedWeight(selectedAnswers), completionRate))
      setJudgementStatus('通信エラーまたは応答形式エラーのため、手動選択モードに切り替えました')
    }
  }

  async function answerFollowup() {
    if (!followupQuestion || !followupAnswer.trim()) return
    const actionId = draftId
    await db.followups.put({
      id: uid(), actionId, question: followupQuestion,
      answer: followupAnswer.trim(), answeredAt: new Date().toISOString(),
    })
    setFollowupAnswer('')
    setFollowupQuestion(null)
    const nextCount = followupCount + 1
    setFollowupCount(nextCount)
    const settings = await db.settings.get('settings')
    if (settings?.apiKey) await judgeAction()
    else setJudgementStatus('追加QAを端末内に保存しました。属性・重み・量は引き続き手動で変更できます')
  }

  return <div className="modal-backdrop"><div className="modal">
    <div className="modal-title"><h2>{initial ? '行動を編集' : '行動を登録'}</h2><button className="text-icon" onClick={onClose}><X /></button></div>
    <label>名前<input value={name} onChange={e => setName(e.target.value)} placeholder="例：筋トレ30分" /></label>
    {kind === 'action' && <label>種類<select value={actionKind} onChange={e => setActionKind(e.target.value as ActionKind)}><option>継続</option><option>逆アクション</option></select></label>}
    {actionKind === '継続' && <label>頻度<select value={frequency} onChange={e => setFrequency(e.target.value as '毎日' | '曜日指定')}><option>毎日</option><option>曜日指定</option></select></label>}
    {actionKind === '継続' && frequency === '曜日指定' && <label>曜日<select value={weekday} onChange={e => setWeekday(Number(e.target.value))}>{['日','月','火','水','木','金','土'].map((w,i) => <option value={i} key={w}>{w}曜日</option>)}</select></label>}
    {kind === 'action' && actionKind !== 'Todo' && <><label>重み（1〜5）<input type="range" min="1" max="5" value={weight} onChange={e => setWeight(Number(e.target.value))} /><b>{weight}</b></label><label>量<select value={amount} onChange={e => setAmount(Number(e.target.value) as 1 | 2 | 3)}><option value="1">少ない</option><option value="2">普通</option><option value="3">多い</option></select></label></>}
    <fieldset><legend>属性（複数選択可）</legend><div className="chips">{ATTRIBUTES.map(name => <button type="button" className={selected.includes(name) ? 'chip selected' : 'chip'} key={name} onClick={() => toggleName(name)}>{name}</button>)}</div></fieldset>
    {kind === 'action' && actionKind !== 'Todo' && <button type="button" className="judge-button" onClick={judgeAction}>AI判定（APIキーなしでも手動提案）</button>}
    {judgementStatus !== '未判定' && <div className="notice">判定：{judgementStatus}</div>}
    {followupQuestion && <div className="followup"><strong>追加質問</strong><p>{followupQuestion}</p><input value={followupAnswer} onChange={e => setFollowupAnswer(e.target.value)} placeholder="回答を入力" /><button type="button" className="primary" onClick={answerFollowup}>回答して再判定（残り{2 - followupCount}回）</button></div>}
    <div className="modal-actions">{initial && <button className="danger" onClick={remove}><Trash2 />削除</button>}<button className="primary" onClick={save}>保存</button></div>
  </div></div>
}

function StatusPage({ lv, exp, history }: { lv: Record<AttributeName, number>; exp: Record<AttributeName, number>; history: any[] }) {
  const [attribute, setAttribute] = useState<AttributeName>('力')
  const monthAgo = addDays(toDateKey(), -30)
  const monthLv = (name: AttributeName) => {
    const prior = history
      .filter(h => h.attribute === name && h.date <= monthAgo)
      .sort((a, b) => b.date.localeCompare(a.date))[0]
    return prior?.lv ?? 30
  }
  const chartData = useMemo(() => {
    const map = new Map<string, number>()
    history.filter(h => h.attribute === attribute).forEach(h => map.set(h.date, h.lv))
    return [...map.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([date, lv]) => ({ date: date.slice(5), lv }))
  }, [attribute, history])

  return <>
    <header className="page-header"><div><p className="eyebrow">GROWTH</p><h1>ステータス</h1></div></header>
    <div className="attribute-list">{ATTRIBUTES.map(name => <button className={attribute === name ? 'attribute-card active' : 'attribute-card'} key={name} onClick={() => setAttribute(name)}><span>{name}</span><strong>Lv.{lv[name]}</strong><small>累積経験値 {exp[name]}</small><small>30日前 Lv.{monthLv(name)}</small></button>)}</div>
    <section className="chart-card"><h2>{attribute}の成長</h2>{chartData.length === 0 ? <Empty text="記録をするとグラフが表示されます" /> : <div className="chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={chartData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" /><YAxis domain={[0,100]} /><Tooltip /><Line type="monotone" dataKey="lv" stroke="#6b8e73" strokeWidth={3} dot={{ r: 3 }} /></LineChart></ResponsiveContainer></div>}</section>
  </>
}

function SettingsPage({ settings, fileRef, onSetup }: { settings: any; fileRef: React.RefObject<HTMLInputElement | null>; onSetup: () => void }) {
  const restOptions = ['なし','日','月','火','水','木','金','土']
  async function setRest(value: string) {
    await db.settings.update('settings', { restWeekday: value === 'なし' ? null : ['日','月','火','水','木','金','土'].indexOf(value) })
  }
  async function exportData() {
    const data = {
      version: 2, exportedAt: new Date().toISOString(),
      actions: await db.actions.toArray(), records: await db.records.toArray(),
      expChanges: await db.expChanges.toArray(), lvHistory: await db.lvHistory.toArray(),
      settings: (await db.settings.toArray()).map(row => ({ ...row, apiKey: '' })),
      surveyAnswers: await db.surveyAnswers.toArray(), followups: await db.followups.toArray(),
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = `self-growth-${toDateKey()}.json`; a.click(); URL.revokeObjectURL(url)
  }
  async function importData(file: File) {
    try {
      const data = JSON.parse(await file.text())
      await db.transaction('rw', [db.actions, db.records, db.expChanges, db.lvHistory, db.settings, db.surveyAnswers, db.followups], async () => {
        await Promise.all([db.actions.clear(), db.records.clear(), db.expChanges.clear(), db.lvHistory.clear(), db.settings.clear(), db.surveyAnswers.clear(), db.followups.clear()])
        if (data.actions) await db.actions.bulkPut(data.actions)
        if (data.records) await db.records.bulkPut(data.records)
        if (data.expChanges) await db.expChanges.bulkPut(data.expChanges)
        if (data.lvHistory) await db.lvHistory.bulkPut(data.lvHistory)
        if (data.settings) await db.settings.bulkPut(data.settings.map((row: any) => ({ ...row, apiKey: '' })))
        if (data.surveyAnswers) await db.surveyAnswers.bulkPut(data.surveyAnswers)
        if (data.followups) await db.followups.bulkPut(data.followups)
      })
      location.reload()
    } catch { alert('読み込めるJSONファイルではありません') }
  }
  async function saveApiKey(value: string) {
    await db.settings.update('settings', { apiKey: value.trim() })
  }

  return <><header className="page-header"><div><p className="eyebrow">SYSTEM</p><h1>設定</h1></div></header>
    <section className="settings-list">
      <label>休息日<select value={settings?.restWeekday === null || settings?.restWeekday === undefined ? 'なし' : restOptions[settings.restWeekday + 1]} onChange={e => setRest(e.target.value)}>{restOptions.map(v => <option key={v}>{v}</option>)}</select></label>
      <label>Gemini APIキー（任意）<input type="password" defaultValue={settings?.apiKey ?? ''} onBlur={e => saveApiKey(e.target.value)} placeholder="未設定でも手動選択で利用できます" /></label>
      <div className="notice">Google AI StudioでAPIキーを取得できます。キーは端末内だけに保存され、Gemini以外へ送信しません。無料枠では入力内容がGoogleの改善に使われる場合があります。</div>
      <button className="settings-row" onClick={exportData}><span><strong>データを書き出し</strong><small>アンケート回答と追加QAを含むJSONを保存（APIキーは除外）</small></span><ChevronRight /></button>
      <button className="settings-row" onClick={() => fileRef.current?.click()}><span><strong>データを読み込み</strong><small>バックアップから復元（APIキーは復元しない）</small></span><ChevronRight /></button>
      <input ref={fileRef} className="hidden" type="file" accept="application/json" onChange={e => e.target.files?.[0] && importData(e.target.files[0])} />
      <button className="primary" onClick={onSetup}>アンケート再設定</button>
    </section>
  </>
}

function InitialSetup({ onClose }: { onClose: () => void }) {
  const [answers, setAnswers] = useState<Record<number, number>>({})
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)

  async function save() {
    if (Object.keys(answers).length < 20) {
      alert('アンケートの全20問に回答してください')
      return
    }
    await db.transaction('rw', db.surveyAnswers, db.settings, async () => {
      await db.surveyAnswers.clear()
      for (const question of SURVEY_QUESTIONS) {
        await db.surveyAnswers.put({
          id: String(question.id),
          questionId: question.id,
          answer: answers[question.id],
          answeredAt: new Date().toISOString(),
        })
      }
      await db.settings.update('settings', { apiKey: apiKey.trim(), initialSetupComplete: true })
    })
    onClose()
  }

  return <div className="modal-backdrop"><div className="modal setup-modal">
    <div className="modal-title"><h2>はじめに</h2></div>
    <div className="notice">無料のGemini APIキーは任意です。未設定でも手動選択ですべて使えます。キーを設定すると行動名とアンケート回答がGeminiに送信されます。Googleの無料枠では入力内容が改善に使われる場合があります。</div>
    <label>Gemini APIキー（任意）<input type={showKey ? 'text' : 'password'} value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder="AI判定を使う場合のみ入力" /></label>
    <button className="link-button" onClick={() => setShowKey(v => !v)}>{showKey ? 'キーを隠す' : 'キーを表示する'}</button>
    <h2>性格アンケート（20問）</h2>
    {SURVEY_QUESTIONS.map(question => <div className="survey-row" key={question.id}><div><small>{question.attribute}</small><strong>{question.id}. {question.text}</strong></div><div className="scale">{[1,2,3,4,5].map(value => <button type="button" key={value} className={answers[question.id] === value ? 'scale-value selected' : 'scale-value'} onClick={() => setAnswers(prev => ({ ...prev, [question.id]: value }))}>{value}</button>)}</div></div>)}
    <div className="scale-label"><span>1：言われてもやらない</span><span>5：進んでやる</span></div>
    <div className="modal-actions"><button className="primary" onClick={save}>アンケートを保存</button></div>
  </div></div>
}
