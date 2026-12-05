// Links between Daybook and the Work Journal app. Each app keeps its own data and
// they talk through URL links opened in the background (`open -g`), the same way
// Stand Up takes `standup://add`.
//
//   daybook://task?id=<todo id>&title=…&due=yyyy-MM-dd&priority=0-3&status=open|done&notes=…
//       adds or updates the task mirroring a Work Journal todo (Work Journal list)
//   daybook://remove?id=<todo id>
//       moves that task to the Trash
//   …&replace=<task id> on a task link deletes that task: the placeholder left
//       when a Linear ticket number was typed here (see ticketsToPull)
//
// A new task whose whole title is a Linear ticket number ("BAN-126") or link is
// sent to Work Journal as `workjournal://linear?ref=…&replace=<task id>`; Work
// Journal pulls the ticket onto its Todo board, links it here, and the full task
// replaces the placeholder. If that fails the placeholder simply stays.
//
// When you complete, reopen, rename, reschedule or delete one of those tasks in
// Daybook, Daybook opens `workjournal://todo?id=…` so the todo follows. Changes
// that arrived through a link are never sent back, so the two never loop.
import { execFile } from 'node:child_process'
import { newTask } from '../shared/tasks.ts'
import type { List, Op, Priority, Task } from '../shared/types.ts'

export const SCHEME = 'daybook'
export const WJ_LIST = 'work-journal'
const PREFIX = 'wj-'

export const taskIdFor = (todoId: string) => PREFIX + todoId
const todoIdOf = (taskId: string) => (taskId.startsWith(PREFIX) ? taskId.slice(PREFIX.length) : null)

function openInBackground(url: string) {
  if (process.env.DAYBOOK_NO_LINKS === '1') return
  execFile('open', ['-g', url], (e) => { if (e) console.error('Could not open', url, e.message) })
}

export type LinkRequest =
  | { kind: 'task'; todoId: string; title: string; due: string | null; priority: Priority; status: 'open' | 'done'; notes: string; replace: string | null }
  | { kind: 'remove'; todoId: string }

export function parseLink(raw: string): LinkRequest | null {
  let u: URL
  try { u = new URL(raw) } catch { return null }
  if (u.protocol !== `${SCHEME}:`) return null
  const action = (u.hostname || u.pathname.replace(/^\/+/, '')).toLowerCase()
  const q = u.searchParams
  const todoId = (q.get('id') ?? '').trim()
  if (!todoId || todoId.length > 200) return null
  if (action === 'remove') return { kind: 'remove', todoId }
  if (action !== 'task') return null
  const due = q.get('due') ?? ''
  const p = Number(q.get('priority'))
  return {
    kind: 'task',
    todoId,
    title: (q.get('title') ?? '').slice(0, 500),
    due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
    priority: (p === 1 || p === 2 || p === 3 ? p : 0) as Priority,
    status: q.get('status') === 'done' ? 'done' : 'open',
    notes: (q.get('notes') ?? '').slice(0, 5000),
    replace: q.get('replace') || null,
  }
}

/** The ops a link asks for, given the current task and lists; empty when nothing changes. */
export function opsForLink(req: LinkRequest, existing: Task | null, lists: List[], now = Date.now()): Op[] {
  const id = taskIdFor(req.todoId)
  if (req.kind === 'remove') {
    return existing && !existing.deletedAt ? [{ kind: 'task', put: [{ ...existing, deletedAt: now }] }] : []
  }
  const ops: Op[] = []
  if (!lists.some((l) => l.id === WJ_LIST)) {
    ops.push({ kind: 'list', put: [{ id: WJ_LIST, name: 'Work Journal', color: '#2f6f8f', order: now, view: 'list' }] })
  }
  if (!existing) {
    if (req.status === 'done') return [] // nothing to mirror: it was finished before it was linked
    ops.push({ kind: 'task', put: [newTask({ id, title: req.title || 'Untitled', notes: req.notes, listId: WJ_LIST, due: req.due, priority: req.priority })] })
    return ops
  }
  const next: Task = {
    ...existing,
    title: req.title || existing.title,
    due: req.due,
    priority: req.priority,
    notes: req.notes || existing.notes,
    status: req.status,
    completedAt: req.status === 'done' ? existing.completedAt ?? now : null,
    deletedAt: null,
  }
  const same = (['title', 'due', 'priority', 'notes', 'status', 'deletedAt'] as const).every((k) => next[k] === existing[k])
  if (same) return []
  ops.push({ kind: 'task', put: [next] })
  return ops
}

const TICKET = /^(?:[A-Z][A-Z0-9]*-\d+|https?:\/\/linear\.app\/\S*\/issue\/[A-Za-z][A-Za-z0-9]*-\d+\S*)$/

/** New tasks (not already in Daybook) whose whole title is a Linear ticket number or link. */
export function ticketsToPull(ops: Op[], existed: (id: string) => boolean): { ref: string; taskId: string }[] {
  const out: { ref: string; taskId: string }[] = []
  for (const op of ops) {
    if (op.kind !== 'task') continue
    for (const t of op.put ?? []) {
      const ref = t.title.trim()
      if (!t.id.startsWith(PREFIX) && !t.deletedAt && t.status === 'open' && TICKET.test(ref) && !existed(t.id)) out.push({ ref, taskId: t.id })
    }
  }
  return out
}

export function pullTickets(tickets: { ref: string; taskId: string }[]) {
  for (const { ref, taskId } of tickets) openInBackground(`workjournal://linear?${new URLSearchParams({ ref, replace: taskId })}`)
}

/** Tells Work Journal about changes made here to tasks that mirror its todos. */
export function reportToWorkJournal(ops: Op[], before: (id: string) => Task | null) {
  for (const op of ops) {
    if (op.kind !== 'task') continue
    for (const t of op.put ?? []) {
      const todoId = todoIdOf(t.id)
      if (!todoId) continue
      const was = before(t.id)
      const q = new URLSearchParams({ id: todoId })
      if (t.deletedAt) { if (!was?.deletedAt) q.set('linked', '0'); else continue }
      else {
        if (was && was.status === t.status && was.title === t.title && was.due === t.due && !was.deletedAt) continue
        q.set('status', t.status)
        q.set('title', t.title)
        q.set('due', t.due ?? '')
      }
      openInBackground(`workjournal://todo?${q}`)
    }
    for (const id of op.del ?? []) {
      const todoId = todoIdOf(id)
      if (todoId) openInBackground(`workjournal://todo?${new URLSearchParams({ id: todoId, linked: '0' })}`)
    }
  }
}
