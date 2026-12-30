import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import { createContextReader, type Entry } from '../core/context.ts'

import {
  cases,
  defaults,
  facts,
  calculate,
  validateScenario,
  type Scenario,
} from '../simulation/engine.ts'

export { facts }
export const question = cases.course.question
export type State = Scenario & { version: number; allowed: number }
export function stageFile() {
  return resolve(
    process.env.LIFEOS_STAGE_DIR || fileURLToPath(new URL('../../data/stage', import.meta.url)),
    'fiction.sqlite',
  )
}

function read(db: DatabaseSync): State {
  // Old databases are also readable from CLI/MCP before the studio migrates them.
  const row = db.prepare('SELECT * FROM story WHERE id=1').get()!
  return {
    ...defaults,
    version: Number(row.version),
    allowed: Number(row.allowed),
    paid: row.paid as number | null,
    monthlyTarget: Number(row.monthly_target ?? defaults.monthlyTarget),
    unitNetIncome: Number(row.unit_net_income ?? defaults.unitNetIncome),
    leads: Number(row.leads ?? defaults.leads),
    scenario: (row.scenario ?? defaults.scenario) as Scenario['scenario'],
    refunds: Number(row.refunds ?? 0),
    fixedCost: Number(row.fixed_cost ?? 0),
    upfront: Number(row.upfront ?? 0),
    reserve: (row.reserve ?? null) as number | null,
    hours: (row.hours ?? null) as number | null,
  }
}
const storySchema = `(
  id INTEGER PRIMARY KEY CHECK(id=1),
  version INTEGER NOT NULL,
  monthly_target INTEGER NOT NULL CHECK(monthly_target BETWEEN 1 AND 1000000),
  unit_net_income INTEGER NOT NULL CHECK(unit_net_income BETWEEN 1 AND 1000000),
  leads INTEGER NOT NULL CHECK(leads BETWEEN 1 AND 10000),
  paid INTEGER CHECK(paid BETWEEN 0 AND leads),
  allowed INTEGER NOT NULL CHECK(allowed IN (0,1)),
  scenario TEXT NOT NULL CHECK(scenario IN ('course','ads','equipment')),
  refunds INTEGER NOT NULL CHECK(refunds BETWEEN 0 AND coalesce(paid,0)),
  fixed_cost INTEGER NOT NULL CHECK(fixed_cost BETWEEN 0 AND 1000000),
  upfront INTEGER NOT NULL CHECK(upfront BETWEEN 0 AND 10000000),
  reserve INTEGER CHECK(reserve BETWEEN 0 AND 10000000),
  hours INTEGER CHECK(hours BETWEEN 1 AND 744)
) STRICT`
function params(s: Scenario) {
  validateScenario(s)
  return [
    s.monthlyTarget,
    s.unitNetIncome,
    s.leads,
    s.paid,
    s.scenario,
    s.refunds,
    s.fixedCost,
    s.upfront,
    s.reserve,
    s.hours,
  ]
}
function initialize(db: DatabaseSync) {
  db.exec('PRAGMA busy_timeout=2500; BEGIN IMMEDIATE')
  const columns = db.prepare('PRAGMA table_info(story)').all()
  if (!columns.some((column) => column.name === 'scenario')) {
    const exists = columns.length && db.prepare('SELECT 1 FROM story WHERE id=1').get()
    const previous = exists ? read(db) : { ...defaults, version: 1, allowed: 0 }
    if (columns.length) db.exec('ALTER TABLE story RENAME TO story_legacy')
    db.exec('CREATE TABLE story ' + storySchema)
    db.prepare(
      `INSERT INTO story(id,version,allowed,monthly_target,unit_net_income,leads,paid,scenario,refunds,fixed_cost,upfront,reserve,hours)
      VALUES (1,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(previous.version, previous.allowed, ...params(previous))
    if (columns.length) db.exec('DROP TABLE story_legacy')
  }
  db.exec('COMMIT')
}
export function openStage() {
  mkdirSync(resolve(stageFile(), '..'), { recursive: true })
  const db = new DatabaseSync(stageFile())
  try {
    initialize(db)
  } catch (error) {
    db.close() // SQLite rolls back any unfinished migration.
    throw error
  }
  return {
    state: () => read(db),
    change(action: string, version: number, input?: number | Partial<Scenario>) {
      const current = read(db)
      if (version !== current.version) throw Error('演示已更新，请刷新')
      let values: Scenario = current
      let allowed = current.allowed
      switch (action) {
        case 'confirm':
          if (!allowed) throw Error('未授权使用案例资料')
          values = { ...current, ...(typeof input === 'number' ? { paid: input } : input) }
          break
        case 'allow':
          allowed = 1
          break
        case 'revoke':
          allowed = 0
          break
        case 'reset':
          values = defaults
          allowed = 0
          break
        default:
          throw Error('未知操作')
      }
      const update = db
        .prepare(
          `UPDATE story SET monthly_target=?,unit_net_income=?,leads=?,paid=?,
        scenario=?,refunds=?,fixed_cost=?,upfront=?,reserve=?,hours=?,allowed=?,version=version+1
        WHERE id=1 AND version=?`,
        )
        .run(...params(values), allowed, version)
      if (!update.changes) throw Error('演示已更新，请刷新')
      return read(db)
    },
    close: () => db.close(),
  }
}
export function context(s: State, input: unknown) {
  const entries: Entry[] = facts(s).map((f, i) => ({
    ...f,
    id: 'stage-' + i,
    version: s.version,
    section: 'memory',
    project: '比赛样例',
    tags: [
      '创业',
      ...(s.scenario === 'course'
        ? ['剪辑课', '试讲']
        : s.scenario === 'ads'
          ? ['投流']
          : ['设备']),
    ],
    links: [],
    roles: ['decision'],
    state: 'active',
    scope: { kind: 'confirmed' },
    remote: 'approved',
  }))
  const query = createContextReader({
    grant: () =>
      s.allowed
        ? {
            project: '比赛样例',
            role: 'decision',
            sections: ['memory'],
            expires: Number.MAX_SAFE_INTEGER,
          }
        : null,
    records: () => entries,
  })
  return { demo: true, ...query(input) }
}

export function readStage(input: unknown) {
  const db = new DatabaseSync(stageFile(), { readOnly: true })
  try {
    return context(read(db), input)
  } finally {
    db.close()
  }
}
export function compare(s: State) {
  if (!s.allowed)
    return {
      title: cases[s.scenario].steady,
      detail: '先核实需求和投入，再评估风险。',
      needed: null,
      amount: null,
    }
  return calculate(s)
}
