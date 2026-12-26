import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import { createContextReader, type Entry } from '../core/context.ts'

export type State = { version: number; paid: number | null; allowed: number }
export function stageFile() {
  return resolve(
    process.env.LIFEOS_STAGE_DIR || fileURLToPath(new URL('../../data/stage', import.meta.url)),
    'fiction.sqlite',
  )
}
function read(db: DatabaseSync) {
  return { ...db.prepare('SELECT version,paid,allowed FROM story WHERE id=1').get() } as State
}
export function openStage() {
  mkdirSync(resolve(stageFile(), '..'), { recursive: true })
  const db = new DatabaseSync(stageFile())
  db.exec(`PRAGMA busy_timeout=2000;
 CREATE TABLE IF NOT EXISTS story(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,paid INTEGER CHECK(paid BETWEEN 0 AND 20),allowed INTEGER CHECK(allowed IN (0,1))) STRICT;
 INSERT OR IGNORE INTO story VALUES(1,1,NULL,0);`)
  return {
    state: () => read(db),
    change(action: string, version: number, paid?: number) {
      let update
      switch (action) {
        case 'confirm':
          if (typeof paid !== 'number' || !Number.isInteger(paid) || paid < 0 || paid > 20)
            throw Error('付费人数需为 0 到 20 之间的整数')
          update = db
            .prepare('UPDATE story SET paid=?,version=version+1 WHERE id=1 AND version=?')
            .run(paid, version)
          break
        case 'reset':
        case 'allow':
        case 'revoke': {
          const sql =
            action === 'reset' ? 'paid=NULL,allowed=0' : 'allowed=' + (action === 'allow' ? 1 : 0)
          update = db
            .prepare('UPDATE story SET ' + sql + ',version=version+1 WHERE id=1 AND version=?')
            .run(version)
          break
        }
        default:
          throw Error('未知操作')
      }
      if (!update.changes) throw Error('演示已更新，请刷新')
      return read(db)
    },
    close: () => db.close(),
  }
}
export const question = '要不要辞职，全职做剪辑课？'
export function facts(s: State) {
  return [
    { source: '个人目标', text: '每月课程净收入目标 6,000 元。' },
    { source: '课程定价', text: '每位付费学员预计净收入 500 元，假设成本与定价不变。' },
    {
      source: '试讲记录',
      text:
        '上个月有 20 人报名试讲。' +
        (s.paid === null ? '实际付费人数尚未核实。' : '本人确认其中 ' + s.paid + ' 人付费。'),
    },
  ]
}
export function context(s: State, input: unknown) {
  const entries: Entry[] = facts(s).map((f, i) => ({
    ...f,
    id: 'stage-' + i,
    version: s.version,
    section: 'memory',
    project: '比赛样例',
    tags: ['创业', '剪辑课', '试讲'],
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
  const needed = Math.ceil(6000 / 500)
  const generic = '先试着兼职开课，了解需求，再决定是否全职投入。'
  if (!s.allowed) return { title: '先小规模试课', detail: generic, needed: null, amount: null }
  if (s.paid === null)
    return {
      title: '先核实实际付费人数',
      detail:
        '报名不代表购买。按每人净收入 500 元估算，每月需要 ' +
        needed +
        ' 人付费。先对照上月订单与退款记录。',
      needed,
      amount: null,
    }
  const amount = s.paid * 500
  return {
    title:
      s.paid < needed
        ? '每月还差 ' + (needed - s.paid) + ' 名付费学员'
        : '上月达到目标，持续性待验证',
    detail:
      s.paid < needed
        ? '保持现有工作，用下一期试讲验证付费人数能否达到 ' + needed + ' 人，再比较投入时间。'
        : '单月达标无法说明收入稳定。再记录两个月的付费、退款和备课工时，再评估全职投入。',
    amount,
    needed,
  }
}
