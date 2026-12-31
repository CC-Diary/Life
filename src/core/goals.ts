import { chmodSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MemoryError, personalPath, safeContent } from './personal.ts'

type Task = { title: string; due: string; done: boolean }
type Goal = {
  id: number
  revision: number
  title: string
  note: string
  due: string
  tasks: Task[]
}

function text(v: unknown, max: number, label: string, optional = false) {
  if (typeof v !== 'string' || (!optional && !v.trim()) || v.length > max)
    throw new MemoryError(`请填写 ${max} 字以内的${label}`)
  if (!safeContent(v)) throw new MemoryError(`${label}请移除敏感信息、链接或换行`)
  return v.trim()
}

function date(v: unknown) {
  if (
    typeof v !== 'string' ||
    !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(v) ||
    !Number.isFinite(Date.parse(v)) ||
    new Date(v).toISOString().slice(0, 10) !== v
  )
    throw new MemoryError('请选择有效的截止日期')
  return v
}

function tasks(value: unknown, deadline: string): Task[] {
  if (!Array.isArray(value) || !value.length || value.length > 16)
    throw new MemoryError('请将目标拆分成 1 至 16 项任务')
  return value.map((item) => {
    if (!item || typeof item !== 'object' || typeof item.done !== 'boolean')
      throw new MemoryError('任务内容或状态有误')
    const due = date(item.due)
    if (due > deadline) throw new MemoryError('任务截止日期不能晚于目标截止日期')
    return { title: text(item.title, 120, '任务'), due, done: item.done }
  })
}

function connect(file: string) {
  let db: DatabaseSync | undefined
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    db = new DatabaseSync(file)
    if (file !== ':memory:') chmodSync(file, 0o600)
    db.exec(`PRAGMA busy_timeout=2500; PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS goals (
        id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL,
        title TEXT NOT NULL, note TEXT NOT NULL, due TEXT NOT NULL, tasks TEXT NOT NULL
      ) STRICT;`)
    return db
  } catch {
    db?.close()
    throw new MemoryError('无法打开本机目标库')
  }
}

export function openGoals(file = join(dirname(personalPath()), 'goals.sqlite')) {
  const db = connect(file)
  function list(): Goal[] {
    return db
      .prepare('SELECT * FROM goals ORDER BY due, id DESC')
      .all()
      .map((r) => ({
        id: Number(r.id),
        revision: Number(r.revision),
        title: String(r.title),
        note: String(r.note),
        due: String(r.due),
        tasks: tasks(JSON.parse(String(r.tasks)), date(r.due)),
      }))
  }
  function run(body: Record<string, unknown>) {
    try {
      const { action, id, revision } = body
      if (action === 'goal-list') return { items: list() }
      const creating = action === 'goal-save' && id === undefined
      if (
        !creating &&
        (typeof id !== 'number' ||
          !Number.isSafeInteger(id) ||
          id < 1 ||
          typeof revision !== 'number' ||
          !Number.isSafeInteger(revision) ||
          revision < 1)
      )
        throw new MemoryError('请选择有效的目标及版本')
      const stale = new MemoryError('目标已变化或已删除，请刷新列表后重试')
      if (action === 'goal-save') {
        const due = date(body.due)
        const args = [
          text(body.title, 120, '目标'),
          text(body.note ?? '', 500, '行动说明', true),
          due,
          JSON.stringify(tasks(body.tasks, due)),
        ]
        if (creating) {
          db.prepare('INSERT INTO goals(revision,title,note,due,tasks) VALUES(1,?,?,?,?)').run(
            ...args,
          )
        } else {
          const result = db
            .prepare(
              'UPDATE goals SET title=?,note=?,due=?,tasks=?,revision=revision+1 WHERE id=? AND revision=?',
            )
            .run(...args, Number(id), Number(revision))
          if (!result.changes) throw stale
        }
      } else if (action === 'goal-toggle') {
        const { index, done } = body
        const row = db
          .prepare('SELECT due,tasks FROM goals WHERE id=? AND revision=?')
          .get(Number(id), Number(revision))
        if (!row) throw stale
        const items = tasks(JSON.parse(String(row.tasks)), date(row.due))
        if (
          typeof index !== 'number' ||
          !Number.isInteger(index) ||
          !items[index] ||
          typeof done !== 'boolean'
        )
          throw new MemoryError('请选择有效任务')
        items[index].done = done
        const result = db
          .prepare('UPDATE goals SET tasks=?,revision=revision+1 WHERE id=? AND revision=?')
          .run(JSON.stringify(items), Number(id), Number(revision))
        if (!result.changes) throw stale
      } else if (action === 'goal-delete') {
        if (
          !db
            .prepare('DELETE FROM goals WHERE id=? AND revision=?')
            .run(Number(id), Number(revision)).changes
        )
          throw stale
      } else throw new MemoryError('未知目标操作')
      return { items: list() }
    } catch (error) {
      if (error instanceof MemoryError) throw error
      throw new MemoryError('无法读写本机目标，请刷新后重试')
    }
  }
  return { run, close: () => db.close() }
}
