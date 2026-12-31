import test from 'node:test'
import assert from 'node:assert/strict'
import { Budget, type Provider } from '../inference/runtime.ts'
import { defaults } from './engine.ts'
import { createReview } from './review.ts'
import { decision, inputsFromMemory } from './personal.ts'

const sample = { orders: 9, assumption: '转化率不变', action: '核实收款', stop: '发生亏损则暂停' }
const challenge = {
  target: '产品效率',
  counterexample: '若减少答疑后退款上升，工时节省将难以弥补损失',
  evidence: '按班次对照退款表与答疑记录',
  stop: '退款率高于原班次时暂停',
}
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
      if (role === '反方质疑') return challenge
      if (role === '交叉复核') return { check: '先验证退款率', disagreement: '答疑投入是否足够' }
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
    ['现金流', '产品效率', '增长', '反方质疑', '交叉复核'],
  )
  assert.ok(calls.slice(0, 3).every((p) => !p.备选假设))
  assert.equal(calls[3].备选假设.length, 2)
  assert.equal(calls[3].备选假设[0].amount, 4000)
  assert.deepEqual(calls[4].备选假设, calls[3].备选假设)
  assert.deepEqual(calls[4].反方意见, challenge)
  assert.deepEqual(report.challenge, challenge)
  assert.equal(report.calls, 5)
  assert.equal(report.disagreement, '答疑投入是否足够')
  assert.equal(report.valid, 2)
  assert.equal(report.results[0].amount, 4000)
  assert.ok(report.results[2].error)
  assert.equal(report.critique, '先验证退款率')
  assert.match(report.guard, /暂缓/)
})
test('反方引用错误时仅复核初始假设，不传播未校验的内容', async () => {
  const prompts: string[] = []
  const report = await createReview(
    fake((prompt) => {
      prompts.push(prompt)
      if (JSON.parse(prompt).角色 === '反方质疑') return { ...challenge, target: '未参与角色' }
      if (JSON.parse(prompt).角色 === '交叉复核') return { check: '核对已有订单' }
      return sample
    }),
  )('本月投流？', defaults, new AbortController().signal)
  assert.equal(report.challenge, null)
  assert.equal(JSON.parse(prompts[4]).反方意见, null)
  assert.equal(report.critique, '核对已有订单')
})
test('全程超时会取消后续轮次，已验证的三组假设仍可用', async () => {
  const provider = fake(() => sample)
  const generate = provider.generate
  provider.generate = async (prompt, maxOutput, signal) => {
    if (JSON.parse(prompt).角色 !== '反方质疑') return generate(prompt, maxOutput, signal)
    return new Promise((_resolve, reject) => {
      const timer = setTimeout(() => reject(Error('未收到取消')), 1000)
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          reject(signal.reason)
        },
        { once: true },
      )
    })
  }
  const report = await createReview(provider, undefined, 25)(
    '投流？',
    defaults,
    new AbortController().signal,
  )
  assert.match(report.notice, /超时/)
  assert.equal(report.calls, 4)
  assert.equal(report.valid, 3)
  assert.equal(report.critique, '')
})
test('反方阶段撤销后不再综合复核', async () => {
  const c = new AbortController()
  let n = 0
  const provider = fake(() => {
    if (++n === 4) c.abort()
    return sample
  })
  await assert.rejects(createReview(provider)('停止？', defaults, c.signal), { name: 'AbortError' })
  assert.equal(n, 4)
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
  const limited = await run(new Budget(0))
  assert.equal(limited.valid, 0)
  assert.equal(limited.calls, 0)
  assert.match(limited.notice, /预算/)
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
