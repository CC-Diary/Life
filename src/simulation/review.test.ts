import test from 'node:test'
import assert from 'node:assert/strict'
import { Budget, type Provider } from '../inference/runtime.ts'
import { defaults } from './engine.ts'
import { createReview } from './review.ts'
import { decision, inputsFromMemory } from './personal.ts'

const sample = { orders: 9, assumption: '转化率不变', action: '核实收款', stop: '发生亏损则暂停' }
function fake(answer: (prompt: string) => unknown): Provider {
  return {
    target: 'remote',
    count: () => 100,
    async generate(prompt) {
      const response = answer(prompt)
      return { text: JSON.stringify(response), usage: { input: 90, output: 30 } }
    },
  }
}
test('三份独立假设并发生成，仅复核有效结果，金额由本机重算', async () => {
  const prompts: string[] = []
  const review = createReview(
    fake((prompt) => {
      prompts.push(prompt)
      const role = JSON.parse(prompt).角色
      if (role === '交叉复核') return { check: '先验证退款率' }
      return { ...sample, orders: role === '增长' ? 21 : 9, amount: 999999 }
    }),
  )
  const request = review(
    '扩大投流吗？',
    { ...defaults, scenario: 'ads', paid: 8, fixedCost: 500 },
    new AbortController().signal,
  )
  assert.equal(prompts.length, 3)
  const report = await request
  const calls = prompts.map((p) => JSON.parse(p))
  assert.deepEqual(
    calls.map((p) => p.角色),
    ['现金流', '产品效率', '增长', '交叉复核'],
  )
  assert.ok(calls.slice(0, 3).every((p) => !p.备选假设))
  assert.equal(calls[3].备选假设.length, 2)
  assert.equal(report.valid, 2)
  assert.equal(report.results[0].amount, 4000)
  assert.ok(report.results[2].error)
  assert.equal(report.critique, '先验证退款率')
  assert.match(report.guard, /暂缓/)
})
test('格式异常、预算不足时保留本机结论，取消后不再发起复核', async () => {
  let calls = 0
  const provider = fake(() => (++calls === 1 ? sample : { orders: 1 }))
  const controller = new AbortController()
  const run = (budget?: Budget) =>
    createReview(provider, budget)('测试', defaults, controller.signal)
  const report = await run()
  assert.equal(report.valid, 1)
  assert.equal(report.critique, '')
  assert.equal((await run(new Budget(0))).valid, 0)
  controller.abort()
  await assert.rejects(run(), { name: 'AbortError' })
  assert.equal(calls, 3)
})
test('个人推演只提取已允许的明确数字，拒绝版本过期和敏感问题', () => {
  function row(topic: string, text: string, cloud = 1) {
    return { topic, text, cloud, category: '目标', id: 1, updated: 1, tools: 1, pinned: 0 }
  }
  const snapshot = {
    revision: 3,
    rows: [
      row('月收入目标', '８,５００ 元。'),
      row('付费人数', '8人', 0),
      row('可用现金', '5000 至 9000'),
      row('单客净收入', '500小时'),
      row('月工时', '50 小时'),
      row('地址', '100元'),
    ],
  }
  assert.deepEqual(inputsFromMemory(snapshot), [
    { field: 'monthlyTarget', topic: '月收入目标', value: 8500 },
    { field: 'hours', topic: '月工时', value: 50 },
  ])
  assert.deepEqual(
    inputsFromMemory(snapshot, true).map((item) => item.value),
    [8500, 8, 50],
  )
  assert.throws(() => decision(snapshot, 2, defaults, '如何试课？'), /变化/)
  assert.throws(() => decision(snapshot, 3, defaults, '密码是多少？'), /敏感/)
  const result = decision(snapshot, 3, { ...defaults, paid: 8 }, '如何试课？')
  assert.equal(result.result.amount, 4000)
  assert.doesNotMatch(JSON.stringify(result), /地址|８,５００|5000 至 9000/)
})
