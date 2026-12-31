import test from 'node:test'
import assert from 'node:assert/strict'
import { extract } from './extract.ts'

function values(text: string) {
  return Object.fromEntries(extract(text).map(({ field, value }) => [field, value]))
}

test('本机整理九项表单候选，兼容中文数词、全角数字和万元', () => {
  const text =
    '我希望每个月能赚六千块钱，单客净收入５００元，这期来了20个人，其中十四个人交钱了，2人全额退款，月固定成本1,000元。一次性投入两万，可用现金1.8万元，每月工作六十小时'
  assert.deepEqual(values(text), {
    monthlyTarget: 6000,
    unitNetIncome: 500,
    leads: 20,
    paid: 14,
    refunds: 2,
    fixedCost: 1000,
    upfront: 20000,
    reserve: 18000,
    hours: 60,
  })
  assert.deepEqual(extract('工资8000元，月收入目标一万零五百元'), [
    { field: 'monthlyTarget', topic: '月收入目标', value: 10500 },
  ])
  assert.deepEqual(values('付费人数0，月固定成本零元，月工时一百零二小时'), {
    paid: 0,
    fixedCost: 0,
    hours: 102,
  })
})

test('拒绝猜测、冲突、超限与不一致的人数，不把工资存款当作目标或可用现金', () => {
  for (const text of [
    '我现在每个月工资8000元，房租2000元，有5万元存款，每周可以抽出15个小时创业',
    '如果报名20人，付费10人',
    '没有20人报名',
    '付费10人？',
    '可用现金五六万',
    '可用现金一万二',
    '月收入目标六千五元',
    '月收入目标5000-6000元',
    '报名人数12，报名人数15，报名人数12',
    '付费人数12，报名人数10',
    '付费0人，1人全额退款',
    '月工时745，月收入目标0，月固定成本-500元，付费人数1 2',
    '部分退款3人',
    '可用现金5万元'.repeat(500),
  ])
    assert.deepEqual(extract(text), [], text)
})
