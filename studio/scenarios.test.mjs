import { test } from 'node:test'
import assert from 'node:assert/strict'
import './scenarios.js'
import { openJournal } from '../src/core/journal.ts'

const { defaults, calculate } = globalThis.LifeScenarioModel

test('人生决策档案从输入重算三方案，不信任页面金额，复盘零增益也可保存', (t) => {
  const store = openJournal(':memory:', calculate)
  t.after(() => store.close())
  for (const scenario of ['career', 'education', 'startup', 'purchase']) {
    const inputs = defaults(scenario)
    const body = {
      action: 'journal-life',
      scenario,
      inputs,
      question: '哪种选择更好？',
      due: '2030-06-01',
      plan: 2,
      plans: [{ monthly: -987654 }],
    }
    const [item] = store.run(body).items
    assert.deepEqual(item.custom.plans, calculate(scenario, inputs))
    const chosen = item.forecasts[item.plan]
    assert.equal(chosen.periods[2], chosen.monthly * 12 - chosen.upfront)
    assert.equal(store.run({ action: 'journal-review', id: item.id, actual: 0 }).items[0].actual, 0)
    assert.throws(() => store.run({ ...body, inputs: {} }))
  }
})

test('职业、创业、进修、消费分别计算工资机会成本、期望涨薪与租购差额', () => {
  for (const [id, results] of Object.entries({
    career: [
      [0, 0],
      [1000, 0],
      [3000, 13000],
    ],
    startup: [
      [0, 0],
      [2600, 2000],
      [1000, 30000],
    ],
    education: [
      [0, 0],
      [800, 6300],
      [1400, 12000],
    ],
    purchase: [
      [0, 0],
      [600, 6000],
      [700, 12000],
    ],
  })) {
    const rows = calculate(id, defaults(id))
    assert.deepEqual(
      rows.map((r) => [r.monthly, r.upfront]),
      results,
    )
    assert.ok(rows.every((r) => r.detail && r.title))
  }
  const training = { ...defaults('education'), '课程兑现概率（%）': 0 }
  assert.equal(calculate('education', training)[2].monthly, 0)
  const career = { ...defaults('career'), '通勤增量（元/月）': -500 }
  assert.equal(calculate('career', career)[2].monthly, 4000)
  const purchase = { ...defaults('purchase'), '每月使用（次）': 0 }
  assert.equal(calculate('purchase', purchase)[1].monthly, -200)
})

test('场景字典仅接受本场景、完整、范围明确的整数参数', () => {
  const career = defaults('career')
  for (const id of [null, 'unknown', '__proto__', 'constructor'])
    assert.throws(() => calculate(id, career), RangeError)
  for (const bad of [undefined, null, [], {}, { ...career, extra: 1 }, defaults('startup')])
    assert.throws(() => calculate('career', bad), RangeError)
  for (const value of [undefined, null, '', '5', -1, 0.5, NaN, Infinity, 101])
    assert.throws(
      () => calculate('education', { ...defaults('education'), '课程兑现概率（%）': value }),
      RangeError,
    )
})
