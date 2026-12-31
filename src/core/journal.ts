import { chmodSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MemoryError, personalPath, safeContent } from './personal.ts'
import { forecast, ScenarioError, type Scenario } from '../simulation/engine.ts'

function text(value: unknown, label: string, max: number, optional = false) {
  if (optional && (value === undefined || value === null)) return ''
  if (typeof value !== 'string' || (!optional && !value.trim()) || value.length > max)
    throw new MemoryError(`请填写 ${max} 字以内的${label}`)
  if (!safeContent(value)) throw new MemoryError(`${label}请移除敏感信息、链接或换行`)
  return value.trim()
}

function snapshot(body: Record<string, unknown>) {
  const question = text(body.question, '经营问题', 120)
  const note = text(body.note, '行动计划', 500, true)
  const { due, plan } = body
  if (
    typeof due !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(due) ||
    !Number.isFinite(Date.parse(due)) ||
    new Date(due).toISOString().slice(0, 10) !== due
  )
    throw new MemoryError('请选择有效的复盘日期')
  if (plan !== 0 && plan !== 1 && plan !== 2) throw new MemoryError('请选择经营策略')
  if (!body.input || typeof body.input !== 'object') throw new MemoryError('请填写经营参数')
  // Store only numeric inputs and the scenario, never linked memories or client-supplied results.
  const s = body.input as Scenario
  const input = {
    scenario: s.scenario,
    monthlyTarget: s.monthlyTarget,
    unitNetIncome: s.unitNetIncome,
    leads: s.leads,
    paid: s.paid,
    refunds: s.refunds,
    fixedCost: s.fixedCost,
    upfront: s.upfront,
    reserve: s.reserve,
    hours: s.hours,
  }
  if (input.paid === null) throw new MemoryError('请先核实付费人数再保存决策')
  if (!Array.isArray(body.assumptions) || body.assumptions.length !== 3)
    throw new MemoryError('请填写三组经营假设')
  const assumptions = body.assumptions.map((item) => {
    if (!item || typeof item !== 'object') throw new MemoryError('请检查经营假设')
    const { orders, unit, fixed, upfront, hours } = item
    return { orders, unit, fixed, upfront, hours }
  })
  const forecasts = forecast(input, assumptions)
  return { question, input, plan, assumptions, due, note, forecasts, created: Date.now() }
}

type Entry = ReturnType<typeof snapshot> & {
  id: number
  actual: number | null
  reflection: string
}

// A private, local-only history. The CLI, MCP, demo and model prompts do not open this file.
function connect(file: string) {
  let db: DatabaseSync | undefined
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    db = new DatabaseSync(file)
    if (file !== ':memory:') chmodSync(file, 0o600)
    db.exec(`PRAGMA busy_timeout=2500; PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS decisions (
        id INTEGER PRIMARY KEY AUTOINCREMENT, snapshot TEXT NOT NULL,
        actual INTEGER, reflection TEXT NOT NULL DEFAULT ''
      ) STRICT;`)
    return db
  } catch {
    db?.close()
    throw new MemoryError('无法初始化本地决策档案')
  }
}

export function openJournal(file = join(dirname(personalPath()), 'journal.sqlite')) {
  const db = connect(file)
  function run(body: Record<string, unknown>): { items: Entry[] } {
    try {
      const { action, id, actual } = body
      if (action === 'journal-save') {
        db.prepare('INSERT INTO decisions(snapshot) VALUES (?)').run(JSON.stringify(snapshot(body)))
      } else if (action === 'journal-review' || action === 'journal-delete') {
        if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1)
          throw new MemoryError('请选择决策记录')
        if (action === 'journal-review') {
          if (typeof actual !== 'number' || !Number.isSafeInteger(actual))
            throw new MemoryError('实际月净收入需为整数')
          const reflection = text(body.reflection, '复盘总结', 500, true)
          const result = db
            .prepare('UPDATE decisions SET actual=?, reflection=? WHERE id=?')
            .run(actual, reflection, id)
          if (!result.changes) throw new MemoryError('决策记录已不存在')
        } else if (!db.prepare('DELETE FROM decisions WHERE id=?').run(id).changes) {
          throw new MemoryError('决策记录已不存在')
        }
      } else if (action !== 'journal-list') throw new MemoryError('未知决策操作')
      const items = db
        .prepare('SELECT * FROM decisions ORDER BY id DESC')
        .all()
        .map(({ id, snapshot, actual, reflection }) => ({
          ...JSON.parse(String(snapshot)),
          id,
          actual,
          reflection,
        }))
      return { items }
    } catch (error) {
      if (error instanceof MemoryError) throw error
      if (error instanceof ScenarioError) throw new MemoryError(error.message)
      throw new MemoryError('无法读写本地决策档案，请刷新后重试')
    }
  }
  return { run, close: () => db.close() }
}
