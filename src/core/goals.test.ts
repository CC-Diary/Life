import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openGoals } from './goals.ts'
import { MemoryError } from './personal.ts'

const first = { title: '访谈用户', due: '2028-02-29', done: false }
const create = {
  action: 'goal-save',
  title: '验证付费需求',
  due: '2028-03-01',
  tasks: [first, { ...first, title: '汇总预售额', due: '2028-03-01' }],
}

test('目标可以拆分、完成、重启后编辑及删除；陈旧页面不能覆盖任务', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lifeos-goals-'))
  const file = join(dir, 'goals.sqlite')
  let db = openGoals(file)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  })
  const goal = db.run(create).items[0]
  assert.equal(goal.tasks.length, 2)
  const toggle = {
    action: 'goal-toggle',
    id: goal.id,
    revision: goal.revision,
    index: 1,
    done: true,
  }
  const updated = db.run(toggle).items[0]
  assert.deepEqual(
    updated.tasks.map((i) => i.done),
    [false, true],
  )
  for (const action of ['goal-save', 'goal-toggle', 'goal-delete'])
    assert.throws(() => db.run({ ...goal, ...toggle, action }), /目标已变化/)
  db.close()
  db = openGoals(file)
  assert.deepEqual(db.run({ action: 'goal-list' }).items, [updated])
  const edited = db.run({
    ...updated,
    action: 'goal-save',
    title: '新目标',
    tasks: updated.tasks.slice(1),
  }).items[0]
  assert.equal(edited.title, '新目标')
  assert.ok(edited.tasks.every((i) => i.done))
  assert.deepEqual(db.run({ ...edited, action: 'goal-delete' }).items, [])
})

test('目标输入拒绝敏感信息、无效日期、空任务、越界和非法状态', (t) => {
  const db = openGoals(':memory:')
  t.after(() => db.close())
  for (const patch of [
    { title: '  ' },
    { note: '密码' },
    { due: '2027-02-29' },
    { tasks: [] },
    { tasks: Array(17).fill(first) },
    { tasks: [{ ...first, done: 'false' }] },
    { tasks: [{ ...first, due: '2028-03-02' }] },
    { tasks: [{ ...first, title: 'https://example.org' }] },
  ])
    assert.throws(() => db.run({ ...create, ...patch }), MemoryError)
  assert.deepEqual(db.run({ action: 'goal-list' }).items, [])
  const goal = db.run(create).items[0]
  assert.throws(
    () => db.run({ ...goal, action: 'goal-toggle', index: -1, done: true }),
    MemoryError,
  )
  assert.deepEqual(db.run({ action: 'goal-list' }).items, [goal])
})
