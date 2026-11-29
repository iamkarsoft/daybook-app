import { useEffect, useState } from 'react'
import { addDays, fmt } from '../shared/dates.ts'
import { byDate } from '../shared/tasks.ts'
import { addFromText, call, fail, open, settingsOf, tasksOf, useStore } from './store.ts'
import { Capture } from './Distractions.tsx'
import { Icon } from './ui.tsx'

export function useLeft() {
  const t = useStore((s) => s.timer), [, n] = useState(0)
  useEffect(() => { if (!t.endsAt) return; const h = setInterval(() => n((x) => x + 1), 500); return () => clearInterval(h) }, [t.endsAt])
  return t.endsAt ? Math.max(0, t.endsAt - Date.now()) : t.left ?? 0
}
export const clock = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
/** Text typed into the focus picker but not committed yet, so Start can use it even before the box blurs. */
let draftText: string | null = null
/** Finds the open task with this exact title, or adds one due today. */
function taskFor(text: string) {
  const s = useStore.getState(), title = text.trim()
  if (!title) return null
  return tasksOf(s.data).find((x) => open(x) && x.title === title) ?? addFromText(title, { due: s.today })
}
/** Starts a focus session on the picked task, or on a typed name, which becomes a task first. */
export function startFocus() {
  const { timer: t, data } = useStore.getState(), text = draftText ?? (t.taskId && data.task[t.taskId] ? null : t.title)
  draftText = null
  const x = text !== null ? taskFor(text) : t.taskId ? data.task[t.taskId] : undefined
  return call('timer.start', x?.id ?? null, x?.title ?? '').catch(fail)
}
/** Which task the focus session is for: pick one, or type a new name. Shared by the app and the menu bar, and changeable mid-session. */
export function TaskPick({ className = '' }: { className?: string }) {
  const t = useStore((s) => s.timer), data = useStore((s) => s.data), [draft, setDraft] = useState<string | null>(null)
  const cur = t.taskId ? data.task[t.taskId] : undefined, tasks = tasksOf(data).filter(open).sort(byDate), shown = cur?.title ?? t.title ?? ''
  const edit = (v: string) => { setDraft(v); draftText = v; if (tasks.some((x) => x.title === v)) commit(v) }
  // Once the timer reflects the change (here or in another window), it is the source of truth again.
  useEffect(() => { if (draft === null) draftText = null }, [shown])
  function commit(v = draft) {
    setDraft(null)
    if (v === null || v.trim() === shown) { draftText = null; return }
    // Mid-session a new name becomes a task right away; while idle it waits for Start.
    // draftText stays set until the timer echoes back, so a Start click that caused this blur still sees the name.
    const x = t.phase === 'focus' ? taskFor(v) : tasks.find((y) => y.title === v.trim())
    draftText = x ? null : v
    call('timer.task', x?.id ?? null, x?.title ?? v.trim()).catch(fail)
  }
  return <><input className={`taskpick ${className}`} list="focus-tasks" aria-label="Task to focus on" placeholder="No task. Pick or type one" title={shown || 'No task'} value={draft ?? shown}
    onChange={(e) => edit(e.target.value)} onFocus={(e) => e.currentTarget.select()} onBlur={() => commit()}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(null); draftText = null; e.currentTarget.blur() } }} />
    <datalist id="focus-tasks">{tasks.map((x) => <option key={x.id} value={x.title} />)}</datalist></>
}
export function Focus() {
  const t = useStore((s) => s.timer), data = useStore((s) => s.data), today = useStore((s) => s.today), left = useLeft(), st = settingsOf(data)
  const idle = t.phase === 'idle', total = idle ? st.focusMin * 60000 : t.total, f = idle ? 1 : left / total, R = 118, C = 2 * Math.PI * R
  const tasks = tasksOf(data).filter(open).sort(byDate), logs = Object.values(data.focus).sort((a, b) => b.startedAt - a.startedAt), week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
  const per = (d: string) => logs.filter((l) => l.date === d).reduce((a, l) => a + l.minutes, 0), max = Math.max(60, ...week.map(per))
  const run = (p: Promise<unknown>) => p.catch(fail)
  return <div className="page"><header className="head"><h1>Focus</h1></header><div className="focus scroll">
    <div className="dial"><svg viewBox="0 0 260 260" aria-hidden><circle cx="130" cy="130" r={R} className="track" /><circle cx="130" cy="130" r={R} className={`arc ${t.phase}`} strokeDasharray={C} strokeDashoffset={C * (1 - f)} transform="rotate(-90 130 130)" /></svg><div><b>{clock(idle ? total : left)}</b><span>{idle ? `${t.done} ${t.done === 1 ? 'session' : 'sessions'} so far` : t.phase === 'break' ? 'Break' : t.title || 'Focusing'}</span></div></div>
    <div className="controls">{idle ? <><TaskPick /><button className="primary" onClick={() => startFocus()}><Icon n="play" s={12} /> Start</button>{t.done > 0 && <button onClick={() => run(call('timer.break'))}>Break</button>}</>
      : <>{t.phase === 'focus' && <TaskPick />}{t.endsAt ? <button onClick={() => run(call('timer.pause'))}><Icon n="pause" s={13} /> Pause</button> : <button className="primary" onClick={() => run(call('timer.resume'))}><Icon n="play" s={12} /> Resume</button>}<button onClick={() => run(call('timer.stop'))}>{t.phase === 'break' ? 'Skip break' : 'End early'}</button></>}</div>
    <Capture />
    <div className="fstats"><h3>This week</h3><div className="bars">{week.map((d) => <div key={d} title={`${per(d)} min`}><span>{per(d) || ''}</span><i style={{ height: `${(per(d) / max) * 100}px` }} /><small>{fmt(d, { weekday: 'short' })}</small></div>)}</div>{logs.slice(0, 8).map((l) => <div className="flog" key={l.id}><span>{l.title || 'Unlinked session'}</span><small className="muted">{new Date(l.startedAt).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}, {l.minutes} min</small></div>)}</div>
  </div></div>
}
