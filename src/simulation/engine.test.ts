import test from 'node:test'
import assert from 'node:assert/strict'
import { calculate, defaults, forecast, ScenarioError, simulateDecision } from './engine.ts'

const baseFacts = [
  { source: '个人目标', text: '每月课程净收入目标 6,000 元。' },
  { source: '课程定价', text: '每位付费学员预计净收入 500 元。' },
  { source: '试讲记录', text: '上个月有 20 人报名试讲。' },
]

test('未授权时返回三条通用分支并标明约束缺失', () => {
  const res = simulateDecision({
    question: '要不要辞职，全职做剪辑课？',
    allowed: false,
    monthlyTarget: 6000,
    unitNetIncome: 500,
    leads: 20,
    paid: 8,
    facts: baseFacts,
  })
  assert.equal(res.grounded, false)
  assert.equal(res.branches.length, 3)
  assert.ok(res.missing.length > 0)
  assert.equal(res.branches[0].risk, 'unknown')
})

test('已授权但未核实付费人数时，稳健分支推荐先核实且全职分支报高风险', () => {
  const res = simulateDecision({
    question: '要不要辞职，全职做剪辑课？',
    allowed: true,
    monthlyTarget: 6000,
    unitNetIncome: 500,
    leads: 20,
    paid: null,
    facts: baseFacts,
  })
  assert.equal(res.grounded, true)
  assert.equal(res.branches.find((b) => b.id === 'steady')?.recommended, true)
  assert.equal(res.branches[0].risk, 'unknown')
  assert.equal(res.branches[1].risk, 'unknown')
  assert.equal(res.branches.find((b) => b.id === 'fulltime')?.risk, 'high')
})

test('回填真实付费人数后，三条平行分支按达标与否动态重算收益与风险', () => {
  const lowPaid = simulateDecision({
    question: '要不要辞职，全职做剪辑课？',
    allowed: true,
    monthlyTarget: 6000,
    unitNetIncome: 500,
    leads: 20,
    paid: 8,
    facts: baseFacts,
  })
  assert.equal(lowPaid.branches.find((b) => b.id === 'steady')?.recommended, true)
  assert.equal(lowPaid.branches.find((b) => b.id === 'fulltime')?.risk, 'high')
  assert.match(lowPaid.branches.find((b) => b.id === 'fulltime')!.summary, /4 人/)

  const reached = simulateDecision({
    question: '要不要辞职，全职做剪辑课？',
    allowed: true,
    monthlyTarget: 6000,
    unitNetIncome: 500,
    leads: 20,
    paid: 14,
    reserve: 3000,
    hours: 60,
    facts: baseFacts,
  })
  assert.equal(reached.branches.find((b) => b.id === 'leverage')?.recommended, true)
  assert.equal(reached.branches.find((b) => b.id === 'fulltime')?.risk, 'medium')
  assert.match(reached.branches.find((b) => b.id === 'steady')!.expectedReturn, /7,000/)
})

test('区分未核实与零付费，退款、成本、工时与线索上限联动', () => {
  const s = { ...defaults, fixedCost: 1000, hours: 50, leads: 10 }
  assert.equal(calculate(s).amount, null)
  assert.equal(calculate({ ...s, paid: 0 }).amount, -1000)
  const result = calculate({ ...s, paid: 10, refunds: 2 })
  assert.equal(result.amount, 3000)
  assert.equal(result.hourly, 60)
  assert.equal(result.peopleGap, 6)
  assert.equal(result.feasible, false)
  assert.match(result.detail, /增加 6 名/)
  for (const invalid of [
    { paid: 11 },
    { refunds: 1 },
    { paid: 1, refunds: 2 },
    { hours: 0 },
    { fixedCost: -1 },
    { paid: 0.5 },
  ])
    assert.throws(() => calculate({ ...s, ...invalid }))
})

test('设备购置已达标时仍检查一次投入及三个月现金底线', () => {
  const s = {
    ...defaults,
    scenario: 'equipment' as const,
    monthlyTarget: 4000,
    unitNetIncome: 800,
    leads: 12,
    paid: 8,
    fixedCost: 1000,
    upfront: 20000,
  }
  const result = calculate({ ...s, reserve: 18000 })
  assert.equal(result.amount, 5400)
  assert.equal(result.cashGap, 5000)
  assert.equal(result.payback, 4)
  const choose = (reserve: number | null) =>
    simulateDecision({ ...s, reserve, question: '购机？', allowed: true, facts: [] }).branches
  assert.equal(choose(null)[2].risk, 'high')
  assert.match(choose(null)[2].summary, /核实可用现金/)
  assert.equal(choose(18000)[0].recommended, true)
  assert.equal(choose(23000)[1].recommended, true)
})

test('已全额退款的订单不能重复计入本期剩余线索', () => {
  const s = { ...defaults, leads: 12, paid: 12, refunds: 2 }
  assert.equal(calculate(s).feasible, false)
  assert.match(calculate(s).detail, /增加 2 名/)
  assert.equal(calculate({ ...s, leads: 14 }).feasible, true)
  const input = { ...s, question: '试课？', allowed: true, facts: [] }
  assert.equal(simulateDecision(input).branches[0].risk, 'unknown')
  assert.equal(simulateDecision({ ...input, fixedCost: 6000 }).branches[0].risk, 'high')
})

test('按场景独立测算三组假设，扣除一次投入且不重复扣退款', () => {
  const s = { ...defaults, paid: 12, refunds: 2, hours: 40, fixedCost: 1000, upfront: 10000 }
  const plans = forecast(s)
  assert.deepEqual(
    plans.map((p) => p.monthly),
    [4000, 3500, 5300],
  )
  assert.deepEqual(plans[0].periods, [2000, 14000, 38000])
  assert.equal(plans[0].cashGap, null)
  assert.equal(plans[1].assumption.hours, 30)
  const ads = forecast({ ...s, scenario: 'ads' })
  assert.deepEqual(
    ads.map((p) => p.monthly),
    [2000, 4500, 5000],
  )
  const equipment = forecast({ ...s, scenario: 'equipment', reserve: 8000 })
  assert.deepEqual(
    equipment.map((p) => p.cashGap),
    [0, 5000, 5000],
  )
  assert.equal(equipment[0].periods[0], 10500)
  const custom = plans.map((p) => p.assumption)
  custom[0] = { orders: 3, unit: 200, fixed: 500, upfront: 1000, hours: 0 }
  const [first, second] = forecast(s, custom)
  assert.deepEqual([first.low, first.monthly, first.high], [-100, 100, 300])
  assert.deepEqual(first.periods, [-700, -400, 200])
  assert.deepEqual(second, plans[1])
})

test('未核实不生成预测，零付费可预测，拒绝缺项与非法数字', () => {
  assert.deepEqual(forecast(defaults), [])
  const s = { ...defaults, paid: 0, fixedCost: 200 }
  const custom = forecast(s).map((p) => p.assumption)
  assert.equal(forecast(s)[0].monthly, -200)
  assert.throws(() => forecast(defaults, custom), ScenarioError)
  assert.throws(() => forecast(s, []), ScenarioError)
  assert.throws(() => forecast(s, new Array(3)), ScenarioError)
  for (const invalid of [
    { hours: 745 },
    { unit: 0 },
    { orders: 1.5 },
    { upfront: -1 },
    { fixed: NaN },
  ]) {
    const inputs = [{ ...custom[0], ...invalid }, custom[1], custom[2]]
    assert.throws(() => forecast(s, inputs), ScenarioError)
  }
})
