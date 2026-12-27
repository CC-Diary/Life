import test from 'node:test'
import assert from 'node:assert/strict'
import { simulateDecision } from './engine.ts'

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
    facts: baseFacts,
  })
  assert.equal(reached.branches.find((b) => b.id === 'leverage')?.recommended, true)
  assert.equal(reached.branches.find((b) => b.id === 'fulltime')?.risk, 'medium')
  assert.match(reached.branches.find((b) => b.id === 'steady')!.expectedReturn, /7,000/)
})
