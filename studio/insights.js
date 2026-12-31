'use strict'
;(() => {
  const node = (tag, cls = '', text = '') => {
    const n = document.createElement(tag)
    n.className = cls
    n.textContent = text
    return n
  }
  function svg(tag, attrs) {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v))
    return n
  }
  function button(title, action, cls = '') {
    const b = node('button', cls, title)
    b.type = 'button'
    b.onclick = action
    return b
  }
  const yuan = (value) => (value == null ? '未复盘' : '¥' + value.toLocaleString('zh-CN'))
  const localDate = (ts) => {
    const d = new Date(ts)
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
      .map((x) => String(x).padStart(2, '0'))
      .join('-')
  }
  function sample() {
    return [4200, 3700, 4800, 4500, 5600, 6200, 5700, 6800].map((monthly, i) => ({
      created: new Date(2025, 7 - i, 1).getTime(),
      question: '示例课程 · 第 ' + (8 - i) + ' 期',
      input: { reserve: 22000 },
      plan: 0,
      actual: [null, 4200, 3900, 5000, 5100, 5900, 5400, 6100][i],
      forecasts: [
        ['小班试课', monthly, 3000],
        ['录制课程', monthly + 600, 12000],
        ['扩大招生', monthly + 1800, 26000],
      ].map(([title, amount, upfront]) => ({
        title,
        monthly: amount,
        low: Math.floor(((amount + 1200) / 100) * 0.8) * 100 - 1200,
        high: Math.ceil(((amount + 1200) / 100) * 1.2) * 100 - 1200,
        assumption: { upfront, fixed: 1200 },
      })),
    }))
  }
  function select(parent, title, options, index, change) {
    const label = node('label', '', title)
    const control = node('select')
    for (const option of options) control.append(node('option', '', option))
    control.selectedIndex = index
    control.onchange = () => change(control.selectedIndex)
    label.append(control)
    parent.append(label)
    return control
  }
  // Plot ordinal decision dates or equally spaced month-end balances. Missing values break a line.
  function plot(parent, series, labels, describe) {
    const chart = svg('svg', {
      viewBox: '0 0 500 190',
      class: 'li-plot',
      role: 'img',
      'aria-label': series.map((s) => s.name).join('、') + '，单位元。下方滑块可逐点查询。',
    })
    const values = series.flatMap((s) => s.data.filter(Number.isFinite))
    const lo = Math.min(0, ...values)
    let hi = Math.max(0, ...values)
    if (hi === lo) hi = 1
    const count = labels.length
    const x = (i) => (count === 1 ? 270 : 70 + (401 * i) / (count - 1))
    const y = (v) => 155 - (133 * (v - lo)) / (hi - lo)
    const axis = (v) =>
      Math.abs(v) >= 1e8
        ? +(v / 1e8).toPrecision(3) + '亿'
        : Math.abs(v) >= 1e4
          ? +(v / 1e4).toPrecision(3) + '万'
          : String(+v.toFixed(2))
    function text(xx, yy, label, align = 'middle') {
      const t = svg('text', { x: xx, y: yy, 'text-anchor': align })
      t.textContent = label
      chart.append(t)
    }
    for (let i = 0; i < 5; i++) {
      const v = lo + (i * (hi - lo)) / 4
      if (Math.abs(y(v) - y(0)) < 17) continue
      chart.append(svg('line', { x1: 70, x2: 471, y1: y(v), y2: y(v), class: 'li-grid' }))
      text(62, y(v) + 5, axis(v), 'end')
    }
    chart.append(svg('line', { x1: 70, x2: 471, y1: y(0), y2: y(0), class: 'li-zero' }))
    text(62, y(0) + 5, '0', 'end')
    const stride = Math.max(1, Math.ceil((count - 1) / 4))
    labels.forEach((label, i) => {
      if (i === count - 1 || (i % stride === 0 && i <= count - 1 - stride)) text(x(i), 181, label)
    })
    const legend = node('div', 'li-key')
    for (const { name, cls, data } of series) {
      legend.append(node('span', cls, name))
      const g = svg('g', { class: cls })
      let d = ''
      data.forEach((v, i) => {
        if (!Number.isFinite(v)) return
        d += (Number.isFinite(data[i - 1]) ? 'L' : 'M') + x(i) + ' ' + y(v) + ' '
        g.append(svg('circle', { cx: x(i), cy: y(v), r: cls === 'li-main' ? 3.7 : 2.8 }))
      })
      if (d) g.prepend(svg('path', { d }))
      chart.append(g)
    }
    const cursor = svg('line', { y1: 12, y2: 160, class: 'li-cursor' })
    chart.append(cursor)
    const scrub = node('input', 'li-scrub')
    scrub.type = 'range'
    scrub.min = 0
    scrub.max = count - 1
    scrub.hidden = count === 1
    scrub.setAttribute('aria-label', '选择图表数据点')
    const view = node('div', 'li-readout')
    function show(i) {
      cursor.setAttribute('x1', x(i))
      cursor.setAttribute('x2', x(i))
      scrub.value = i
      const label = describe(i)
      view.replaceChildren(node('small', '', label))
      const words = []
      for (const s of series) {
        const val = s.name + ' ' + yuan(s.data[i])
        view.append(node('strong', s.cls, val))
        words.push(val)
      }
      scrub.setAttribute('aria-valuetext', [label, ...words].join('，'))
    }
    chart.onclick = (e) => {
      const rect = chart.getBoundingClientRect()
      const pos = ((500 * (e.clientX - rect.left)) / rect.width - 70) / 401
      show(Math.round(Math.max(0, Math.min(1, pos)) * (count - 1)))
    }
    scrub.oninput = () => show(Number(scrub.value))
    show(count - 1)
    parent.append(legend, chart)
    if (count > 1) parent.append(scrub)
    parent.append(view)
  }
  function trend(parent, rows) {
    const points = rows.slice(0, 12).reverse()
    const dates = points.map((r) => localDate(r.created))
    parent.append(
      node(
        'small',
        '',
        '最近 12 笔经营决策，按创建先后等距排列。每点为该笔所选方案的月净收入，不合并为月度流水。',
      ),
    )
    plot(
      parent,
      [
        { name: '预测', cls: 'li-base', data: points.map((r) => r.forecasts[r.plan].monthly) },
        { name: '实际', cls: 'li-main', data: points.map((r) => r.actual) },
      ],
      dates.map((d) => d.slice(5).replace('-', '/')),
      (i) => dates[i] + ' · ' + points[i].question,
    )
    if (points.every((r) => r.actual == null))
      parent.append(node('small', 'li-help', '在下方记录中填写实际月净收入，图中将显示对应实绩。'))
  }
  function cash(parent, rows) {
    const filters = node('div', 'li-filters')
    const detail = node('div', 'li-cash')
    parent.append(filters, detail)
    const choice = node('div')
    function draw(row, index) {
      const f = row.forecasts[index]
      const { upfront, fixed } = f.assumption
      const reserve = row.input.reserve
      const unknown = reserve == null
      const initial = (reserve ?? 0) - upfront
      const balances = (monthly) => Array.from({ length: 13 }, (_, i) => initial + monthly * i)
      const baseline = balances(f.monthly)
      const gap = upfront + 3 * fixed - (reserve ?? 0)
      const negative = baseline.findIndex((v) => v < 0)
      detail.replaceChildren(
        node(
          'small',
          '',
          unknown
            ? '可用现金未知，只展示相对净变动，不能判断余额。'
            : '期初余额为可用现金扣除一次投入，之后每月加上方案月净收入。',
        ),
      )
      const title = unknown ? '累计净变动' : '预计余额'
      plot(
        detail,
        [
          { name: '低情景', cls: 'li-low', data: balances(f.low) },
          { name: '高情景', cls: 'li-base', data: balances(f.high) },
          { name: '基准', cls: 'li-main', data: baseline },
        ],
        baseline.map((_, i) => (i ? '+' + i + '月' : '期初')),
        (i) => (i ? '第 ' + i + ' 个月末' : '期初') + ' · ' + title,
      )
      const message = unknown
        ? '补充可用现金后再判断资金是否足够。'
        : [
            negative === -1
              ? '基准下 12 个月内余额不为负。'
              : negative === 0
                ? '期初现金不足以覆盖一次投入。'
                : `基准下第 ${negative} 个月末首次出现负余额。`,
            gap > 0
              ? `距一次投入加三个月固定成本还差 ${yuan(gap)}。`
              : '期初可覆盖一次投入及三个月固定成本。',
          ].join('')
      detail.append(
        node('p', !unknown && (negative >= 0 || gap > 0) ? 'li-alert' : 'li-note', message),
        node(
          'small',
          '',
          '按月净收入当月收付、保持不变估算。低 / 高情景按有效客户数 ±20% 向外取整，不计账期、税费与其他收支。',
        ),
      )
    }
    function load(i) {
      const row = rows[i]
      choice.replaceChildren()
      select(
        choice,
        '经营方案',
        row.forecasts.map((f, j) => (j === row.plan ? '已选 · ' : '') + f.title),
        row.plan,
        (j) => draw(row, j),
      )
      draw(row, row.plan)
    }
    select(
      filters,
      '决策记录',
      rows.map((r) => localDate(r.created) + ' · ' + r.question),
      0,
      load,
    )
    filters.append(choice)
    load(0)
  }
  window.renderInsights = (root, items, actions) => {
    const frame = node('div', 'life-insights')
    const hero = node('div', 'desk-hero')
    const today = localDate(Date.now())
    const waiting = items.filter((r) => r.actual == null)
    const due = waiting.filter((r) => r.due <= today).length
    const rows = items.filter((r) => !r.custom && r.input && r.forecasts?.[r.plan]?.assumption)
    hero.append(
      node('small', 'li-date', 'LIFEOS   /   ' + today.replaceAll('-', ' . ')),
      node('h3', '', due ? `有 ${due} 项决策待复盘` : '决策与复盘'),
      node(
        'p',
        '',
        due ? '回看当时的预期，记下实际结果。' : '比较不同选择，再用实际结果检验判断。',
      ),
    )
    const nav = node('div', 'li-actions')
    for (const [action, label] of [
      ['create', '＋ 新建推演'],
      ['scenarios', '人生决策'],
      ['goals', '目标与任务'],
      ['memory', '个人记忆'],
      ['backup', '备份与恢复'],
    ]) {
      if (actions[action]) nav.append(button(label, actions[action]))
    }
    hero.append(nav)
    const metrics = node('div', 'li-metrics')
    for (const [name, count] of [
      ['执行中', waiting.length],
      ['其中已到期', due],
      ['已复盘', items.length - waiting.length],
    ]) {
      const box = node('div', name === '其中已到期' && count ? 'li-attention' : '')
      box.append(node('small', '', name), node('b', '', count))
      metrics.append(box)
    }
    const panel = node('div', 'li-panel')
    const header = node('div', 'li-header')
    const body = node('div', 'li-body')
    let sampleMode = false,
      showCash = false
    const demo = button(
      '查看示例',
      () => {
        sampleMode = !sampleMode
        render()
      },
      'li-demo',
    )
    const modes = node('div', 'li-modes')
    const income = button('收入趋势', () => {
      showCash = false
      render()
    })
    const flow = button('现金流预测', () => {
      showCash = true
      render()
    })
    modes.append(income, flow)
    header.append(modes, demo)
    panel.append(header, body)
    function render() {
      income.setAttribute('aria-pressed', String(!showCash))
      flow.setAttribute('aria-pressed', String(showCash))
      demo.textContent = sampleMode ? '退出示例' : '查看示例'
      const data = sampleMode ? sample() : rows
      body.replaceChildren()
      if (sampleMode) body.append(node('b', 'li-sample', '示例数据 · 不计入个人记录'))
      if (!data.length) {
        const empty = node('div', 'li-empty')
        empty.append(
          node('b', '', '还没有经营数据'),
          node('small', '', '保存第一笔经营推演，或点击「查看示例」体验图表。'),
        )
        body.append(empty)
      } else if (showCash) cash(body, data)
      else trend(body, data)
      if (!sampleMode && rows.length < items.length)
        body.append(node('small', 'li-help', '人生决策按净增益评估，不与经营净收入混合绘图。'))
    }
    render()
    frame.append(hero, metrics, panel)
    root.append(frame)
  }
})()
