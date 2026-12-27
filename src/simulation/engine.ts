export type ConstraintRecord = {
  source: string
  text: string
}

export type SimulationInput = {
  question: string
  allowed: boolean
  monthlyTarget: number
  unitNetIncome: number
  leads: number
  paid: number | null
  facts: ConstraintRecord[]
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
  missing: string[]
  branches: SimulationBranch[]
}

const riskLabels: Record<RiskLevel, string> = {
  low: '低风险',
  medium: '中风险',
  high: '高风险',
  unknown: '约束缺失',
}

export function simulateDecision(input: SimulationInput): SimulationResult {
  const needed = Math.ceil(input.monthlyTarget / input.unitNetIncome)
  const targetText = input.monthlyTarget.toLocaleString('zh-CN')

  if (!input.allowed) {
    return {
      mode: 'rule-simulation',
      grounded: false,
      missing: ['未获个人记忆授权，缺少收入目标、客单净利与试讲转化数据'],
      branches: [
        {
          id: 'steady',
          agent: '稳健现金流 Agent',
          title: '保留主业 · 小规模试课',
          recommended: true,
          risk: 'unknown',
          riskLabel: riskLabels.unknown,
          expectedReturn: '待补充目标与转化数据后测算',
          timeAndCash: '主业现金流不受影响，业余低成本验证',
          summary: '在未授权个人约束前，仅能给出通用稳健建议：先兼职开课测试需求。',
          risks: ['缺少真实转化率与时间预算，无法量化回本周期'],
          nextAction: '先授权个人记忆，再对照真实目标测算分支收益。',
          feedbackRule: '授权并补齐真实付费数据后，自动切换为定制化测算。',
        },
        {
          id: 'leverage',
          agent: '产品杠杆 Agent',
          title: '沉淀标准课 · 放大边际收益',
          recommended: false,
          risk: 'unknown',
          riskLabel: riskLabels.unknown,
          expectedReturn: '待补充客单价与复购率后测算',
          timeAndCash: '前期备课耗时较高，需评估主业余量',
          summary: '将直播试讲沉淀为录播与模板，但未确认真实需求前不建议重投入制作。',
          risks: ['未验证付费意愿前投入录课，可能产生沉没时间成本'],
          nextAction: '授权试讲记录并确认核心痛点后再设计标准课。',
          feedbackRule: '回填首批订单与完课率后，自动校准杠杆投入上限。',
        },
        {
          id: 'fulltime',
          agent: '激进扩张 Agent',
          title: '立即辞职 · 全职做课',
          recommended: false,
          risk: 'high',
          riskLabel: riskLabels.high,
          expectedReturn: '上限高但缺乏数据支撑',
          timeAndCash: '主业现金流立即归零，资金压力未知',
          summary: '在没有现金流与付费数据约束的情况下直接全职，属于盲目决策。',
          risks: ['缺少保底收入测算，极易触发生活现金流断裂'],
          nextAction: '暂缓全职决策，先授权个人目标与历史试讲数据。',
          feedbackRule: '仅当连续多月真实付费达标后才重新评估全职分支。',
        },
      ],
    }
  }

  if (input.paid === null) {
    return {
      mode: 'rule-simulation',
      grounded: true,
      missing: ['实际付费人数尚未核实（报名人数不等于付费人数）'],
      branches: [
        {
          id: 'steady',
          agent: '稳健现金流 Agent',
          title: '兼职留任 · 先核实首期订单',
          recommended: true,
          risk: 'low',
          riskLabel: riskLabels.low,
          expectedReturn: `需达到 ${needed} 人/月才覆盖 ${targetText} 元目标`,
          timeAndCash: '保留主业现金流，仅花少量时间核对上月订单与退款',
          summary: `已读取目标（${targetText} 元/月）与单客净收入（${input.unitNetIncome} 元），首要动作是核实 ${input.leads} 名试讲学员中的实际付费数。`,
          risks: ['若将报名人数误当付费人数，会严重高估现金流'],
          nextAction: '核对上月收款与退款记录并回填实际付费人数。',
          feedbackRule: '回填真实付费人数后，三条平行分支立即重算收益与风险。',
        },
        {
          id: 'leverage',
          agent: '产品杠杆 Agent',
          title: '半过渡方案 · 预设计复购与模板',
          recommended: false,
          risk: 'medium',
          riskLabel: riskLabels.medium,
          expectedReturn: `若转化率达 ${Math.round((needed / input.leads) * 100)}%，可覆盖月目标`,
          timeAndCash: '中等业余时间投入，避免一次性重做长课',
          summary: '先用轻量大纲与剪辑模板测试加购意愿，待付费数核实后再决定是否放大投入。',
          risks: ['实际付费人数未知，过早扩充课程内容容易浪费工时'],
          nextAction: '等核实首期付费人数与学员反馈后，再定标准化投入。',
          feedbackRule: '结合回流的真实付费与工时数据，动态调整产品化投入。',
        },
        {
          id: 'fulltime',
          agent: '激进扩张 Agent',
          title: '立即辞职 · 全职扩张课程',
          recommended: false,
          risk: 'high',
          riskLabel: riskLabels.high,
          expectedReturn: '存在高度不确定性（缺少实际付费证据）',
          timeAndCash: `主业收入中断，每月需稳定获客并转化至少 ${needed} 人`,
          summary: '关键约束「实际付费人数」尚未核实，此时辞职缺少最基本的现金流底线验证。',
          risks: ['报名不代表购买，盲目辞职可能首月即出现严重资金缺口'],
          nextAction: '先核实实际付费人数，严禁在数据缺失时切全职。',
          feedbackRule: '当真实付费人数更新后，自动重算全职红线预警。',
        },
      ],
    }
  }

  const amount = input.paid * input.unitNetIncome
  const gapPeople = Math.max(0, needed - input.paid)
  const gapAmount = Math.max(0, input.monthlyTarget - amount)
  const conversion = Math.round((input.paid / Math.max(1, input.leads)) * 100)
  const reached = input.paid >= needed

  return {
    mode: 'rule-simulation',
    grounded: true,
    missing: reached ? ['尚缺连续两个月的复购、退款率与备课工时数据'] : [],
    branches: [
      {
        id: 'steady',
        agent: '稳健现金流 Agent',
        title: reached ? '兼职观察 · 验明两月持续性' : '保留主业 · 补齐付费缺口',
        recommended: !reached,
        risk: 'low',
        riskLabel: riskLabels.low,
        expectedReturn: `当前预计月净收入 ${amount.toLocaleString('zh-CN')} 元（转化率 ${conversion}%）`,
        timeAndCash: reached
          ? '主业与副业双现金流，抗波动能力最强'
          : `距离 ${targetText} 元目标还差 ${gapAmount.toLocaleString('zh-CN')} 元（${gapPeople} 人），保住主业最安全`,
        summary: reached
          ? `上月 ${input.paid} 人付费已达目标线，但单月数据易受偶然波动影响，保留主业再验证 2 个月最稳妥。`
          : `按本人确认的 ${input.paid} 人付费测算，月净收 ${amount.toLocaleString('zh-CN')} 元未达 ${targetText} 元目标，应继续保留现有工作。`,
        risks: reached
          ? ['双线并行可能带来精力分散，需控制单期交付人数']
          : [`若未解决转化缺口（还差 ${gapPeople} 人），副业难以替代主业`],
        nextAction: reached
          ? '连续记录下两期付费、退款与备课工时，确认稳定达标。'
          : `优化试讲转化流程，用下一期试讲验证能否达到 ${needed} 人付费。`,
        feedbackRule: '下期真实付费与退款数据回流后，自动刷新达标进度。',
      },
      {
        id: 'leverage',
        agent: '产品杠杆 Agent',
        title: reached ? '半全职过渡 · 标准化降本提效' : '小步杠杆 · 用模板提升转化率',
        recommended: reached,
        risk: 'medium',
        riskLabel: riskLabels.medium,
        expectedReturn: reached
          ? `稳住 ${amount.toLocaleString('zh-CN')} 元/月并压缩单位交付工时`
          : `若转化率由 ${conversion}% 提升至 ${Math.round((needed / input.leads) * 100)}%，即可跨过 ${targetText} 元线`,
        timeAndCash: '投入固定业余工时沉淀录播/SOP，不切断现有主业现金流',
        summary: reached
          ? `单月已达标（${input.paid} 人付费），当前最优解是把高频答疑与案例拆解沉淀为标准课，边验证持续性边释放时间约束。`
          : `当前转化率 ${conversion}%（${input.paid}/${input.leads}），通过把试讲做成标准化工具包和实操作业，优先拉高转化而非辞职硬拼。`,
        risks: ['标准化内容前期打磨耗时，需设定单月工时上限避免透支'],
        nextAction: reached
          ? '将高频教学环节录制成标准模块，记录单位小时净收益。'
          : '访谈未付费的试讲学员，补齐 1 个高转化实操模板再开下期。',
        feedbackRule: '回填新一期转化率与单位工时收益后，自动评估是否进入全职窗口。',
      },
      {
        id: 'fulltime',
        agent: '激进扩张 Agent',
        title: reached ? '提前切换全职 · 抢占扩量窗口' : '立即辞职 · 全职扩张（红线预警）',
        recommended: false,
        risk: reached ? 'medium' : 'high',
        riskLabel: reached ? riskLabels.medium : riskLabels.high,
        expectedReturn: reached
          ? `按当前口径约 ${amount.toLocaleString('zh-CN')} 元/月，全职后获客上限更高`
          : `当前仅 ${amount.toLocaleString('zh-CN')} 元/月，每月存在 ${gapAmount.toLocaleString('zh-CN')} 元直接缺口`,
        timeAndCash: reached
          ? '时间完全释放，但需自备至少 3 个月生活备用金应对波动'
          : `主业现金流归零，且尚未跨过 ${needed} 人/月的保本线`,
        summary: reached
          ? `虽然上月 ${input.paid} 人付费跨过目标线，但单月达标不等于持续稳定；全职扩张前必须先核对备用金与退款风险。`
          : `按 ${input.paid} 人实际付费测算，尚差 ${gapPeople} 人（${gapAmount.toLocaleString('zh-CN')} 元）才能覆盖目标，此时辞职将直接触发个人现金流风险。`,
        risks: reached
          ? ['单月爆量可能不可持续，次月流量下滑会直接冲击生活现金流']
          : ['月收入未达目标线即放弃主业，现金流缺口风险极高'],
        nextAction: reached
          ? '若计划全职，先锁定 3 个月生活备用金并再验证至少一期复购。'
          : '暂不建议辞职，先回到稳健或杠杆分支补齐转化缺口。',
        feedbackRule: '当真实付费持续两月 ≥ 12 人且备用金充足时，红线自动解除。',
      },
    ],
  }
}
