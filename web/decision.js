'use strict'
window.LifeDecision = (() => {
  const labels = {
    monthlyTarget: ['月净收入目标（元）', 1, 1000000, 'monthly-target'],
    unitNetIncome: ['每笔净收入（元）', 1, 1000000, 'unit-net-income'],
    leads: ['潜在客户（人）', 1, 10000],
    paid: ['实际付费（人）', 0, 10000],
    refunds: ['全额退款（人）', 0, 10000],
    fixedCost: ['月固定成本（元）', 0, 1000000],
    upfront: ['一次性投入（元）', 0, 10000000],
    reserve: ['可用现金（元）', 0, 10000000],
    hours: ['月工时（小时）', 1, 744],
  }
  const presets = {
    course: ['课程经营', '要不要辞职，全职做剪辑课？', 6000, 500, 20, null, 0, 0, 0, null, null],
    ads: ['广告投流', '要不要加大投流预算？', 5000, 300, 100, 28, 2, 3000, 0, 12000, 40],
    equipment: ['设备购置', '要不要购入新拍摄设备？', 4000, 800, 12, 8, 0, 1000, 20000, 18000, 60],
  }
  function editor(root, personal = false) {
    const fields = {}
    const select = document.createElement('select')
    const label = document.createElement('label')
    label.textContent = '经营场景'
    select.id = personal ? 'personal-scenario' : 'scenario'
    label.htmlFor = select.id
    for (const [key, [name]] of Object.entries(presets)) select.add(new Option(name, key))
    root.append(label, select)
    for (const [key, [name, min, max, id]] of Object.entries(labels)) {
      const title = document.createElement('label')
      const input = document.createElement('input')
      input.type = 'number'
      input.id = (personal ? 'personal-' : '') + (id || key)
      title.htmlFor = input.id
      title.textContent = name
      input.name = key
      input.min = min
      input.max = max
      input.step = 1
      input.required = !['paid', 'reserve', 'hours'].includes(key)
      if (!input.required) input.placeholder = '待核实'
      fields[key] = input
      root.append(title, input)
    }
    const note = document.createElement('small')
    note.className = 'scenario-note'
    root.append(note)
    function limits() {
      fields.paid.max = fields.leads.value || 10000
      fields.refunds.max = fields.paid.value || 0
    }
    function fill(values) {
      select.value = values.scenario
      for (const [key, field] of Object.entries(fields)) field.value = values[key] ?? ''
      note.textContent = {
        course: '按月统计。每笔净收入已扣除单笔变动成本，固定开支另计。',
        ads: '只填广告带来的新增客户。每月投放费计入固定成本，避免重复扣除。',
        equipment: '只填设备带来的新增业务。购机款填入一次性投入，维护费计入月固定成本。',
      }[select.value]
      limits()
    }
    function preset() {
      const [, question, ...numbers] = presets[select.value]
      fill({
        scenario: select.value,
        ...Object.fromEntries(Object.keys(fields).map((key, i) => [key, numbers[i]])),
      })
      return question
    }
    function read() {
      const data = { scenario: select.value }
      for (const [key, field] of Object.entries(fields))
        data[key] = field.value === '' ? null : field.valueAsNumber
      return data
    }
    fields.leads.oninput = fields.paid.oninput = limits
    select.onchange = preset
    return { fill, read, preset, select, fields, limits }
  }
  function metrics(box, m) {
    box.replaceChildren()
    const yuan = (n) => n.toLocaleString('zh-CN') + ' 元'
    const entries = [
      ['月净收入', m.amount === null ? '待核实' : yuan(m.amount)],
      ['目标缺口', m.gap === null ? '待核实' : yuan(m.gap)],
      ['现金缺口', m.cashGap === null ? '待核实' : yuan(m.cashGap)],
      ['每小时净收入', m.hourly === null ? '待核实' : yuan(m.hourly)],
    ]
    if (m.payback === null || m.payback > 0)
      entries.push(['回收期', m.payback === null ? '暂无法估算' : m.payback + ' 个月'])
    for (const [name, value] of entries) {
      const cell = document.createElement('div')
      const label = document.createElement('small')
      const number = document.createElement('b')
      label.textContent = name
      number.textContent = value
      cell.append(label, number)
      box.append(cell)
    }
  }
  function review(box, report) {
    const heading = document.createElement('h3')
    heading.textContent = report.valid
      ? 'AI 假设 · ' + report.valid + '/3 有效'
      : '模型复核未完成，保留本机测算'
    const guard = document.createElement('p')
    guard.textContent = '本机校验 · ' + report.guard
    const source = document.createElement('small')
    source.textContent = '同一 DeepSeek 模型模拟不同视角，并非独立专家。' +
      (report.calls == null ? '' : `本轮发起 ${report.calls} 次请求。`)
    box.replaceChildren(heading, source, guard)
    for (const role of report.results) {
      const line = document.createElement('article')
      const title = document.createElement('b')
      title.textContent =
        role.name +
        (role.error
          ? ''
          : ' · 假设有效付费 ' +
            role.orders +
            ' 人，月净收入 ' +
            role.amount.toLocaleString('zh-CN') +
            ' 元')
      line.append(title)
      for (const text of role.error
        ? [role.error]
        : [role.assumption, '行动 · ' + role.action, '止损 · ' + role.stop]) {
        const p = document.createElement('p')
        p.textContent = text
        line.append(p)
      }
      box.append(line)
    }
    if (report.notice) {
      const notice = document.createElement('p')
      notice.textContent = report.notice
      box.append(notice)
    }
    if (report.valid < 2) {
      const skipped = document.createElement('p')
      skipped.textContent = '有效假设不足两组，未启动反方质疑和交叉复核。'
      box.append(skipped)
      return
    }
    const critic = document.createElement('article')
    const title = document.createElement('b')
    const challenge = report.challenge
    title.textContent = challenge ? '反方质疑 · ' + challenge.target : '反方质疑未完成'
    critic.append(title)
    if (challenge) {
      for (const text of [
        '假设反例 · ' + challenge.counterexample,
        '待核证据 · ' + challenge.evidence,
        '停止条件 · ' + challenge.stop,
      ]) {
        const line = document.createElement('p')
        line.textContent = text
        critic.append(line)
      }
    }
    box.append(critic)
    if (report.disagreement) {
      const conflict = document.createElement('p')
      conflict.textContent = '分歧与盲点 · ' + report.disagreement
      box.append(conflict)
    }
    const summary = document.createElement('p')
    summary.textContent = report.critique
      ? '交叉复核 · ' + report.critique
      : '未取得交叉复核意见，请检查模型服务或预算。'
    box.append(summary)
  }
  function comparison(rows) {
    const chart = document.createElement('div')
    chart.className = 'forecast-chart'
    const scale = Math.max(1, ...rows.map((r) => Math.abs(r.monthly)))
    for (const row of rows) {
      const line = document.createElement('div')
      const label = document.createElement('span')
      label.textContent = row.title
      const amount = document.createElement('b')
      amount.textContent = row.monthly.toLocaleString('zh-CN') + ' 元/月'
      const bar = document.createElement('progress')
      bar.max = scale
      bar.value = Math.abs(row.monthly)
      bar.setAttribute('aria-label', label.textContent + ' · ' + amount.textContent)
      bar.className = row.monthly < 0 ? 'loss' : ''
      line.append(label, amount, bar)
      chart.append(line)
    }
    return chart
  }
  return { editor, metrics, review, comparison }
})()
