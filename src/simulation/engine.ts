export const cases = {
  course: {
    question: '要不要辞职，全职做剪辑课？',
    steady: '保留主业，小班试课',
    leverage: '把高频答疑做成标准课',
    fulltime: '转全职并扩大招生',
    test: '保留主业，核对下一期学员的收款与退款记录。',
    optimize: '只录制重复讲授最多的一节，比较下期每小时净收益与退款率。',
    expand: '先验证连续两期付费和交付工时，再评估全职投入。',
  },
  ads: {
    question: '要不要加大投流预算？',
    steady: '保留小额对照组',
    leverage: '先优化转化，再加预算',
    fulltime: '扩大投放覆盖面',
    test: '保留未投放对照组，按渠道核实新增付费，剔除自然成交。',
    optimize: '只更换一版素材，用同额预算比较每笔有效订单的获客成本。',
    expand: '分批增投，若新增订单贡献无法覆盖新增广告费，停止加码。',
  },
  equipment: {
    question: '要不要购入新拍摄设备？',
    steady: '先租用，验证新增订单',
    leverage: '用预售订单分摊成本',
    fulltime: '直接购入设备',
    test: '短租一次，记录只靠新设备才能接下的付费订单。',
    optimize: '先签订一批有定金的订单，对比租赁和购置的累计支出。',
    expand: '核对维保、闲置和残值，回收期超过设备使用期就暂缓购买。',
  },
}
export type Scenario = {
  scenario: keyof typeof cases
  monthlyTarget: number
  unitNetIncome: number
  leads: number
  paid: number | null
  refunds: number
  fixedCost: number
  upfront: number
  reserve: number | null
  hours: number | null
}
export const defaults: Scenario = {
  scenario: 'course',
  monthlyTarget: 6000,
  unitNetIncome: 500,
  leads: 20,
  paid: null,
  refunds: 0,
  fixedCost: 0,
  upfront: 0,
  reserve: null,
  hours: null,
}
export type ConstraintRecord = { source: string; text: string }
export type SimulationInput = Pick<Scenario, 'monthlyTarget' | 'unitNetIncome' | 'leads' | 'paid'> &
  Partial<Scenario> & { question: string; allowed: boolean; facts: ConstraintRecord[] }

export class ScenarioError extends Error {}
function integer(value: number, min: number, max: number, label: string) {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new ScenarioError(`${label}需为 ${min} 到 ${max} 之间的整数`)
}
export function validateScenario(s: Scenario) {
  if (typeof s.scenario !== 'string' || !Object.hasOwn(cases, s.scenario))
    throw new ScenarioError('请选择经营场景')
  integer(s.monthlyTarget, 1, 1000000, '月净收入目标')
  integer(s.unitNetIncome, 1, 1000000, '单笔净收入')
  integer(s.leads, 1, 10000, '潜在客户数')
  if (s.paid !== null) integer(s.paid, 0, s.leads, '实际付费人数')
  integer(s.refunds, 0, s.paid ?? 0, '全额退款人数')
  integer(s.fixedCost, 0, 1000000, '每月固定成本')
  integer(s.upfront, 0, 10000000, '一次性投入')
  if (s.reserve !== null) integer(s.reserve, 0, 10000000, '可用现金')
  if (s.hours !== null) integer(s.hours, 1, 744, '每月工时')
}
const money = (n: number) => n.toLocaleString('zh-CN') + ' 元'

export function facts(s: Scenario) {
  return [
    {
      source: '经营目标',
      text: `${cases[s.scenario].question}月净收入目标 ${money(s.monthlyTarget)}，每笔净收入 ${money(s.unitNetIncome)}。`,
    },
    {
      source: '成本与资源',
      text: `每月固定成本 ${money(s.fixedCost)}，一次投入 ${money(s.upfront)}，可用现金 ${s.reserve === null ? '待核实' : money(s.reserve)}，月工时 ${s.hours ?? '待核实'}。`,
    },
    {
      source: '转化记录',
      text:
        `潜在客户 ${s.leads} 人，` +
        (s.paid === null
          ? '实际付费人数尚未核实。'
          : `${s.paid} 人付费，${s.refunds} 人全额退款。`),
    },
  ]
}

// Income excludes one-off investment. A fully refunded order contributes zero.
export function calculate(s: Scenario) {
  validateScenario(s)
  const needed = Math.ceil((s.monthlyTarget + s.fixedCost) / s.unitNetIncome)
  const retained = s.paid === null ? null : s.paid - s.refunds
  const amount = retained === null ? null : retained * s.unitNetIncome - s.fixedCost
  const gap = amount === null ? null : Math.max(0, s.monthlyTarget - amount)
  const peopleGap = retained === null ? null : Math.max(0, needed - retained)
  const cashFloor = s.upfront + 3 * s.fixedCost
  const cashGap = s.reserve === null ? null : Math.max(0, cashFloor - s.reserve)
  const payback = !s.upfront
    ? 0
    : amount !== null && amount > 0
      ? Math.ceil(s.upfront / amount)
      : null
  const hourly = s.hours && amount !== null ? Math.round(amount / s.hours) : null
  const reached = gap === 0
  // A fully refunded customer cannot also be counted as a remaining lead this period.
  const capacity = s.leads - s.refunds
  const feasible = needed <= capacity
  const title =
    retained === null
      ? '先核实实际付费人数'
      : reached
        ? '单月已达标，持续性待验证'
        : `每月还差 ${peopleGap} 名有效付费客户`
  const cashWarning = cashGap
    ? `按当前现金底线，还差 ${money(cashGap)}，暂缓加码。`
    : cashFloor > 0 && cashGap === null
      ? '尚未核实可用现金，暂缓加码。'
      : ''
  const detail = !feasible
    ? `本期不计重复转化，扣除全额退款后最多有 ${capacity} 名有效客户，还需至少增加 ${needed - capacity} 名有效付费客户或调整成本与定价。`
    : amount === null
      ? `报名不等于付费。每月至少需要 ${needed} 人付费且未退款。`
      : reached
        ? cashWarning || '连续两期复核收款、退款与工时，再考虑扩大投入。'
        : `距离月目标还差 ${money(gap!)}。核对获客成本和转化率后再投入。`
  return {
    needed,
    retained,
    amount,
    gap,
    peopleGap,
    cashFloor,
    cashGap,
    cashWarning,
    payback,
    hourly,
    reached,
    feasible,
    title,
    detail,
  }
}

export type Assumption = {
  orders: number
  unit: number
  fixed: number
  upfront: number
  hours: number
}

// Illustrative monthly run rates, not empirical predictions. Orders are already net of refunds.
function examples(s: Scenario, orders: number): Assumption[] {
  const { unitNetIncome: unit, fixedCost: fixed, upfront } = s
  const hours = s.hours ?? 0
  const base = { orders, unit, fixed, upfront, hours }
  const discounted = Math.max(1, Math.round(unit * 0.9))
  const expanded = Math.min(10000, Math.round(orders * 1.25))
  switch (s.scenario) {
    case 'course':
      return [
        base,
        { ...base, unit: discounted, hours: Math.round(hours * 0.75) },
        {
          ...base,
          orders: expanded,
          fixed: Math.min(1000000, Math.round(fixed * 1.2)),
          hours: Math.min(744, Math.round(hours * 1.25)),
        },
      ]
    case 'ads':
      return [
        { ...base, orders: Math.round(orders / 2), fixed: Math.round(fixed / 2) },
        { ...base, orders: Math.min(10000, Math.round(orders * 1.1)) },
        { ...base, orders: expanded, fixed: Math.min(1000000, Math.round(fixed * 1.5)) },
      ]
    case 'equipment':
      return [
        { ...base, upfront: 0, fixed: Math.min(1000000, fixed + Math.round(upfront * 0.05)) },
        { ...base, orders: Math.min(10000, Math.round(orders * 1.1)), unit: discounted },
        base,
      ]
  }
}

export function forecast(s: Scenario, assumptions?: Assumption[]) {
  validateScenario(s)
  if (s.paid === null) {
    if (assumptions !== undefined) throw new ScenarioError('请先核实实际付费人数')
    return []
  }
  const inputs = assumptions === undefined ? examples(s, s.paid - s.refunds) : assumptions
  const ids = ['steady', 'leverage', 'fulltime'] as const
  if (!Array.isArray(inputs) || inputs.length !== ids.length)
    throw new ScenarioError('请填写三组方案假设')
  return ids.map((id, index) => {
    const input = inputs[index]
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new ScenarioError('请填写完整的方案假设')
    const { orders, unit, fixed, upfront, hours } = input
    integer(orders, 0, 10000, '每月有效客户数')
    integer(unit, 1, 1000000, '单笔净收入')
    integer(fixed, 0, 1000000, '每月固定成本')
    integer(upfront, 0, 10000000, '一次性投入')
    integer(hours, 0, 744, '月工时')
    const monthly = orders * unit - fixed
    return {
      id,
      title: cases[s.scenario][id],
      assumption: { orders, unit, fixed, upfront, hours },
      monthly,
      cashGap: s.reserve === null ? null : Math.max(0, upfront + 3 * fixed - s.reserve),
      periods: [3, 6, 12].map((months) => months * monthly - upfront),
      // Stress orders by ±20%, rounding outward to whole customers.
      low: Math.floor((orders * 4) / 5) * unit - fixed,
      high: Math.ceil((orders * 6) / 5) * unit - fixed,
    }
  })
}

export type RiskLevel = 'low' | 'medium' | 'high' | 'unknown'

export type SimulationBranch = {
  id: 'steady' | 'leverage' | 'fulltime'
  agent: string
  title: string
  recommended: boolean
  risk: RiskLevel
  riskLabel: string
  expectedReturn: string
  timeAndCash: string
  summary: string
  risks: string[]
  nextAction: string
  feedbackRule: string
}

export type SimulationResult = {
  mode: 'rule-simulation'
  grounded: boolean
  question: string
  evidence: ConstraintRecord[]
  missing: string[]
  branches: SimulationBranch[]
}

const riskLabels: Record<RiskLevel, string> = {
  low: '低风险',
  medium: '中风险',
  high: '高风险',
  unknown: '数据不足',
}

export function simulateDecision(input: SimulationInput): SimulationResult {
  const s = { ...defaults, ...input }
  const plan = cases[s.scenario]
  const metrics = input.allowed ? calculate(s) : null
  const missing: string[] = []
  if (!metrics) missing.push('未授权使用经营数据')
  else {
    if (s.paid === null) missing.push('实际付费人数尚未核实')
    if (s.reserve === null) missing.push('可用现金尚未核实')
    if (s.hours === null) missing.push('月工时尚未核实')
    if (metrics.reached) missing.push('尚需验证连续两期收入')
  }
  const blocked = !!metrics?.cashGap
  const unverifiedCash = metrics?.cashGap === null && metrics.cashFloor > 0
  const ready = !!metrics?.reached && !blocked && !unverifiedCash
  const growthSummary = !metrics
    ? '授权后核对现金和需求。'
    : metrics.peopleGap === null
      ? '先核实实际付费与退款，再评估增长。'
      : metrics.peopleGap > 0
        ? `距离目标尚差 ${metrics.peopleGap} 人有效付费，暂缓加码。`
        : blocked
          ? `可用现金还差 ${money(metrics.cashGap!)}，暂缓加码。`
          : unverifiedCash
            ? '先核实可用现金能否覆盖一次投入及三个月固定成本。'
            : '单月达标仍需检查资金、工时和复购持续性。'
  const income =
    metrics && metrics.amount !== null
      ? `有效付费 ${metrics.retained} 人，月净收入 ${money(metrics.amount)}`
      : '收入待核实'
  const cash = !metrics
    ? '资金需求待核实'
    : `一次投入及三个月固定成本合计 ${money(metrics.cashFloor)}，` +
      (metrics.cashGap === null
        ? '可用现金待核实'
        : blocked
          ? `现金还差 ${money(metrics.cashGap)}`
          : '可用现金足以覆盖')
  const unknown = !metrics || s.paid === null || s.hours === null || s.reserve === null
  const losing = (metrics?.amount ?? 0) < 0
  const safeRisk = blocked || losing ? 'high' : unknown ? 'unknown' : 'low'
  const leverageRisk = blocked || losing ? 'high' : unknown ? 'unknown' : 'medium'
  const growRisk = !metrics ? 'unknown' : !ready ? 'high' : unknown ? 'unknown' : 'medium'
  return {
    mode: 'rule-simulation',
    grounded: !!metrics,
    missing,
    question: input.question,
    evidence: metrics ? input.facts : [],
    branches: [
      {
        id: 'steady',
        agent: '现金流稳健策略',
        title: plan.steady,
        recommended: !ready,
        risk: safeRisk,
        riskLabel: riskLabels[safeRisk],
        expectedReturn: income,
        timeAndCash: cash,
        summary: metrics
          ? metrics.title + '。' + metrics.detail
          : '授权后测算目标和付费缺口，先小规模验证需求。',
        risks: [
          blocked ? '现金不足以覆盖启动和三个月的固定成本' : '报名、意向和已退款订单可能高估收入',
        ],
        nextAction: plan.test,
        feedbackRule: '核实下一期收款和退款后，更新有效付费人数。',
      },
      {
        id: 'leverage',
        agent: '产品杠杆策略',
        title: plan.leverage,
        recommended: ready,
        risk: leverageRisk,
        riskLabel: riskLabels[leverageRisk],
        expectedReturn:
          metrics?.hourly != null
            ? `每小时净收入约 ${money(metrics.hourly)}`
            : '核实付费与工时后计算每小时净收入',
        timeAndCash: metrics
          ? `月固定成本 ${money(s.fixedCost)}，每月投入${s.hours === null ? '时间待核实' : ' ' + s.hours + ' 小时'}`
          : '等待成本和时间数据',
        summary: metrics?.feasible
          ? `目标需要 ${metrics.needed} 名有效客户，占扣除全额退款后线索的约 ${((100 * metrics.needed) / (s.leads - s.refunds)).toFixed(1)}%。`
          : (metrics?.detail ?? '先了解付费意愿和交付成本。'),
        risks: ['扩大投入后，单位时间收入可能下降。'],
        nextAction: plan.optimize,
        feedbackRule: '保持同一统计周期，对比调整前后的净收入和工时。',
      },
      {
        id: 'fulltime',
        agent: '增长扩张策略',
        title: plan.fulltime,
        recommended: false,
        risk: growRisk,
        riskLabel: riskLabels[growRisk],
        expectedReturn: income,
        timeAndCash: cash,
        summary: growthSummary,
        risks: ['销量回落时固定成本仍将发生。'],
        nextAction: plan.expand,
        feedbackRule: metrics
          ? `连续两月有效付费至少 ${metrics.needed} 人且现金充足后，再人工评估。`
          : '先核实收益、备用金和连续经营记录。',
      },
    ],
  }
}
