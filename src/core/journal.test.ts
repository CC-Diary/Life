import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openJournal } from './journal.ts'
import { MemoryError } from './personal.ts'

const input = {
  scenario: 'course' as const,
  monthlyTarget: 6000,
  unitNetIncome: 500,
  leads: 20,
  paid: 14,
  refunds: 2,
  fixedCost: 1000,
  upfront: 0,
  reserve: 18000,
  hours: 40,
}
const assumptions = [
  { orders: 12, unit: 500, fixed: 1000, upfront: 0, hours: 40 },
  { orders: 14, unit: 500, fixed: 1200, upfront: 1000, hours: 45 },
  { orders: 18, unit: 450, fixed: 2500, upfront: 5000, hours: 60 },
]
function temporary(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'lifeos-journal-'))
  const file = join(dir, 'journal.sqlite')
  let journal: ReturnType<typeof openJournal> | undefined
  t.after(() => {
    journal?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  return { file, open: () => (journal = openJournal(file)) }
}

test('决策档案保存快照、列表和复盘结果，并可重启读取', (t) => {
  const fixture = temporary(t)
  const journal = fixture.open()
  const saved = journal.run({
    action: 'journal-save',
    question: '是否继续做课程？',
    input: { ...input, linked: '不保存记忆内容' },
    plan: 0,
    assumptions: assumptions.map((item) => ({ ...item, hidden: '不保存记忆内容' })),
    forecasts: [{ monthly: 0 }],
    due: '2099-12-31',
    note: '核对下一期收款与退款',
  })
  assert.equal(saved.items.length, 1)
  assert.equal(saved.items[0].actual, null)
  assert.equal(saved.items[0].forecasts.length, 3)
  assert.equal(saved.items[0].forecasts[0].monthly, 5000)
  assert.deepEqual(saved.items[0].input, input)
  assert.deepEqual(saved.items[0].assumptions, assumptions)
  assert.equal(saved.items[0].plan, 0)
  const id = saved.items[0].id
  journal.close()
  const reopened = fixture.open()
  assert.deepEqual(reopened.run({ action: 'journal-list' }), saved)
  const reviewed = reopened.run({
    action: 'journal-review',
    id,
    actual: 5200,
    reflection: '退款高于预期，先小班验证。',
  })
  assert.equal(reviewed.items[0].actual, 5200)
  assert.equal(reviewed.items[0].reflection, '退款高于预期，先小班验证。')
  assert.equal(typeof reviewed.items[0].created, 'number')
  assert.equal(reopened.run({ action: 'journal-review', id, actual: 0 }).items[0].actual, 0)
  assert.equal(reopened.run({ action: 'journal-review', id, actual: -1 }).items[0].actual, -1)
  if (process.platform !== 'win32') assert.equal(statSync(fixture.file).mode & 0o777, 0o600)
})

test('决策档案拒绝未核实订单、非法日期、越界文本和未知操作', (t) => {
  const journal = temporary(t).open()
  const base = {
    action: 'journal-save',
    question: '测试问题',
    input,
    plan: 1,
    assumptions,
    due: '2099-01-01',
  }
  assert.throws(
    () => journal.run({ ...base, input: { ...input, paid: null, refunds: 0 } }),
    /核实付费人数/,
  )
  assert.throws(() => journal.run({ ...base, due: '2099-02-29' }), /有效的复盘日期/)
  assert.throws(() => journal.run({ ...base, question: 'x'.repeat(121) }), /120/)
  assert.throws(() => journal.run({ action: 'other' }), /未知决策操作/)
  assert.throws(() => journal.run({ ...base, note: '密码' }), MemoryError)
  assert.throws(() => journal.run({ ...base, plan: 3 }), MemoryError)
  assert.throws(() => journal.run({ ...base, assumptions: [] }), MemoryError)
  assert.throws(
    () => journal.run({ ...base, assumptions: assumptions.map((a) => ({ ...a, orders: -1 })) }),
    MemoryError,
  )
  assert.deepEqual(journal.run({ action: 'journal-list' }), { items: [] })
})

test('决策档案支持删除且不存在的记录会报错', (t) => {
  const journal = temporary(t).open()
  assert.throws(() => journal.run({ action: 'journal-delete', id: 999 }), /不存在/)
  const saved = journal.run({
    action: 'journal-save',
    question: '是否测试删除？',
    input,
    plan: 2,
    assumptions,
    due: '2099-03-01',
  })
  assert.equal(journal.run({ action: 'journal-delete', id: saved.items[0].id }).items.length, 0)
})
