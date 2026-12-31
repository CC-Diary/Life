'use strict'
window.createWorkbench = ({ call, el, button, navigate, home, openGoal, remember, actions }) => {
  const root = document.getElementById('workbench')
  const money = (n) => n.toLocaleString('zh-CN') + ' 元'
  const date = (offset = 0) => {
    const d = new Date()
    d.setDate(d.getDate() + offset)
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0'),
    ].join('-')
  }
  function field(box, title, type, value = '') {
    const label = el('label', title)
    const input = document.createElement('input')
    input.type = type
    input.value = value
    input.required = type !== 'text'
    input.maxLength = 500
    label.append(input)
    box.append(label)
    return input
  }
  function submit(box, title, run) {
    const b = el('button', title)
    b.type = 'submit'
    const status = el('small', '')
    status.setAttribute('role', 'status')
    box.append(b, status)
    box.onsubmit = async (e) => {
      e.preventDefault()
      if (b.disabled) return
      b.disabled = true
      status.textContent = '正在处理…'
      try {
        await run()
        status.textContent = ''
      } catch (err) {
        status.textContent = err.message
      } finally {
        b.disabled = false
      }
    }
  }
  const columns = {
    orders: '有效客户/月',
    unit: '每笔净收入',
    fixed: '月固定成本',
    upfront: '一次投入',
    hours: '月工时',
  }
  function comparison(rows) {
    const block = el('div', '')
    block.append(LifeDecision.comparison(rows))
    for (const row of rows) {
      const card = el('details', '')
      const a = row.assumption
      card.append(
        el('summary', row.title + ' · 12 个月 ' + money(row.periods[2])),
        el(
          'small',
          Object.entries(columns)
            .map(([k, label]) => label + ' ' + (k === 'hours' && !a[k] ? '未知' : a[k]))
            .join(' / '),
        ),
        el('p', '3 / 6 / 12 个月累计：' + row.periods.map(money).join(' · ')),
        el('small', `低 / 高情景月净收入：${money(row.low)} / ${money(row.high)}`),
        el(
          'small',
          '现金缺口：' +
            (row.cashGap === null ? '待核实' : money(row.cashGap)) +
            ' · 每小时净收入：' +
            (a.hours ? money(Math.round(row.monthly / a.hours)) : '待核实'),
        ),
      )
      block.append(card)
    }
    block.append(
      el(
        'small',
        '横条长度表示月净收入绝对值，红色表示亏损。累计额 = 月净收入 × 月数 − 一次投入。低 / 高情景按有效客户数减少 / 增加 20% 向下 / 向上取整。',
      ),
    )
    return block
  }
  function plan(box, payload, rows) {
    box.append(el('h3', '三方案对比 · 未来假设'))
    if (!rows.length) {
      box.append(el('p', '先核实实际付费人数，再比较未来方案并保存决策。'))
      return
    }
    const tips = {
      course:
        '标准课假设工时减少 25%、单价降低 10%；扩招假设订单和工时增加 25%、固定成本增加 20%。',
      ads: '对照组假设订单和固定成本减半；优化后订单增加 10%；扩投后订单增加 25%、固定成本增加 50%。',
      equipment:
        '租赁假设免购机款、月租为购价 5%；预售假设订单增加 10%、单价降低 10%；买入沿用本期。',
    }
    box.append(el('small', '以下是可修改的示例，不是收益承诺。' + tips[payload.input.scenario]))
    const chart = el('div', '')
    chart.append(comparison(rows))
    const details = el('details', '')
    const edit = el('form', '')
    details.append(
      el('summary', '调整三组假设'),
      el('small', '金额单位为元，工时 0 表示未知。未来客户数可高于本期线索。'),
      edit,
    )
    const fields = rows.map((row) => {
      const grid = el('div', '')
      grid.className = 'plan-grid'
      edit.append(el('b', row.title), grid)
      return Object.fromEntries(
        Object.entries(columns).map(([k, label]) => {
          const input = field(grid, label, 'number', row.assumption[k])
          input.min = k === 'unit' ? 1 : 0
          return [k, input]
        }),
      )
    })
    const save = el('form', '')
    const label = el('label', '我的选择')
    const select = document.createElement('select')
    select.add(new Option('请选择要执行的方案', ''))
    select.required = true
    rows.forEach((r, i) => select.add(new Option(r.title, String(i))))
    label.append(select)
    save.append(label)
    const due = field(save, '复盘日期', 'date', date(30))
    const note = field(save, '下一步行动（可选）', 'text')
    save.append(
      el(
        'small',
        '本机明文保存问题、参数、三个方案和行动，不保存 AI 对话。删除原记忆不会删除决策快照。',
      ),
    )
    let version = 0
    edit.oninput = () => {
      version++
      chart.textContent = '假设已修改，请重新计算后再保存。'
      save.hidden = true
    }
    submit(edit, '重新计算三种方案', async () => {
      const id = version
      const assumptions = fields.map((group) =>
        Object.fromEntries(Object.entries(group).map(([k, v]) => [k, v.valueAsNumber])),
      )
      const data = await call({ ...payload, action: 'decision', assumptions })
      if (version !== id || !box.contains(edit)) return
      rows = data.forecasts
      chart.replaceChildren(comparison(rows))
      save.hidden = false
      details.open = false
      chart.scrollIntoView({ block: 'nearest' })
    })
    submit(save, '保存决策并加入复盘', async () => {
      await call({
        ...payload,
        action: 'journal-save',
        assumptions: rows.map((r) => r.assumption),
        plan: Number(select.value),
        due: due.value,
        note: note.value,
      })
      if (box.contains(save) && !box.closest('[hidden]')) navigate(home)
    })
    box.append(chart, details, save)
  }
  let generation = 0
  function clear() {
    generation++
    root.replaceChildren()
  }
  function lesson(item, target) {
    const diff = item.actual - target.monthly
    const unit = item.custom ? '月净增益' : '月净收入'
    const delta =
      diff === 0 ? '与预期一致' : `比预期${diff > 0 ? '多' : '少'}${money(Math.abs(diff))}`
    const tip = diff < 0 ? '下次先验证成本与收益假设。' : '下次复核结果能否持续。'
    const start = `${target.title}：${unit}预计${money(target.monthly)}，实际${money(item.actual)}，${delta}。`
    let text = start + (item.reflection ? `复盘：${item.reflection}` : tip)
    if (text.length > 140) text = text.slice(0, 139).replace(/[\uD800-\uDBFF]$/, '') + '…'
    return { category: '经历', topic: `决策复盘 ${item.id}`, text }
  }
  async function dashboard(focusId) {
    clear()
    const id = generation
    const list = el('div', '正在读取本机记录…')
    list.className = 'journal-list'
    root.append(list)
    try {
      const { items } = await call({ action: 'journal-list' })
      if (id !== generation) return
      const pending = items
        .filter((i) => i.actual === null)
        .sort((a, b) => a.due.localeCompare(b.due))
      const done = items.filter((i) => i.actual !== null)
      list.replaceChildren()
      root.replaceChildren()
      window.renderInsights(root, items, actions)
      root.append(list)
      const header = el('div', '')
      header.className = 'profile-top'
      header.append(
        el('h3', '决策记录 · ' + items.length),
        button('刷新', () => dashboard()),
      )
      list.append(header)
      const cards = []
      if (items.length) {
        const filters = el('div', '')
        filters.className = 'journal-filter'
        const search = el('input', '')
        search.type = 'search'
        search.placeholder = '搜索问题、方案或复盘'
        search.setAttribute('aria-label', search.placeholder)
        const filter = el('select', '')
        filter.setAttribute('aria-label', '决策状态')
        for (const name of ['全部状态', '执行中', '已到期', '已复盘'])
          filter.add(new Option(name, name))
        const feedback = el('small', '')
        feedback.setAttribute('role', 'status')
        search.oninput = filter.onchange = () => {
          const q = search.value.trim().toLowerCase()
          for (const { card, status, keywords } of cards)
            card.hidden =
              (filter.selectedIndex !== 0 && filter.value !== status) || !keywords.includes(q)
          feedback.textContent = cards.some((c) => !c.card.hidden) ? '' : '没有符合条件的决策。'
        }
        filters.append(search, filter)
        list.append(filters, feedback)
      }
      if (!items.length)
        list.append(el('p', '还没有记录。在经营推演中核实付费人数，选择方案和复盘日期后保存。'))
      for (const item of [...pending, ...done]) {
        const card = el('article', '')
        const target = item.forecasts[item.plan]
        const reviewed = item.actual !== null
        const status = reviewed ? '已复盘' : item.due <= date() ? '已到期' : '执行中'
        const heading = el(
          'small',
          `${status}  ·  ${item.due} 复盘  ·  ${new Date(item.created).toLocaleDateString('zh-CN')} 建立`,
        )
        if (!reviewed && item.due <= date()) heading.className = 'due-now'
        card.append(
          heading,
          el('h3', item.question),
          el(
            'p',
            target.title +
              (item.custom ? ' · 预计月净增益 ' : ' · 预计月净收入 ') +
              money(target.monthly),
          ),
        )
        if (item.note) card.append(el('p', '行动 · ' + item.note))
        if (reviewed) {
          const diff = item.actual - target.monthly
          const fact = lesson(item, target)
          const summary = el('div', '')
          summary.className = 'review-summary'
          summary.append(
            el('small', '自动摘要 · 仅本机生成'),
            el('p', fact.text),
            button('确认并写入记忆…', () => remember(fact)),
          )
          card.append(
            el('b', `实际 ${money(item.actual)} · 偏差 ${diff > 0 ? '+' : ''}${money(diff)}`),
            summary,
          )
          if (item.reflection && !fact.text.includes(item.reflection))
            card.append(el('p', item.reflection))
        }
        const snapshot = el('details', '')
        const s = item.input
        snapshot.append(el('summary', '查看当时的参数与方案'))
        if (item.custom) {
          snapshot.append(
            el(
              'small',
              Object.entries(item.custom.inputs)
                .map(([k, v]) => `${k} ${v}`)
                .join(' · '),
            ),
            LifeDecision.comparison(item.forecasts),
          )
          for (const row of item.forecasts)
            snapshot.append(el('p', `${row.title} · 一次成本 ${money(row.upfront)}。${row.detail}`))
        } else
          snapshot.append(
            el(
              'small',
              `目标 ${money(s.monthlyTarget)} · 每笔 ${money(s.unitNetIncome)} · 线索 ${s.leads} · 付费 ${s.paid} · 退款 ${s.refunds} · 固定成本 ${money(s.fixedCost)} · 投入 ${money(s.upfront)} · 可用现金 ${s.reserve === null ? '未知' : money(s.reserve)} · 工时 ${s.hours ?? '未知'}`,
            ),
            comparison(item.forecasts),
          )
        const form = el('form', '')
        form.hidden = true
        const actual = field(
          form,
          item.custom ? '实际月净增益（相对原方案，元）' : '实际月净收入（元，可为负）',
          'number',
          item.actual ?? '',
        )
        const reflection = field(
          form,
          '哪些假设不成立？下次如何改进？',
          'text',
          item.reflection || '',
        )
        submit(form, '保存复盘', async () => {
          await call({
            action: 'journal-review',
            id: item.id,
            actual: actual.valueAsNumber,
            reflection: reflection.value,
          })
          if (generation === id) dashboard(item.id)
        })
        card.append(
          snapshot,
          button('拆成任务', () =>
            openGoal({ title: item.question, note: item.note || target.title, due: item.due }),
          ),
          button(reviewed ? '修改复盘' : '记录实际结果', () => {
            form.hidden = !form.hidden
            if (!form.hidden) actual.focus()
          }),
          button('删除', async () => {
            if (!confirm('永久删除这条决策及其复盘？')) return
            try {
              await call({ action: 'journal-delete', id: item.id })
              if (generation === id) dashboard()
            } catch (err) {
              card.append(el('p', err.message))
            }
          }),
          form,
          window.reportButtons(item),
        )
        cards.push({
          card,
          status,
          keywords: [item.question, target.title, item.note, item.reflection]
            .join(' ')
            .toLowerCase(),
        })
        list.append(card)
        if (focusId === item.id) card.scrollIntoView({ block: 'start' })
      }
    } catch (err) {
      if (id !== generation) return
      if (!list.isConnected) root.append(list)
      list.textContent = err.message
    }
  }
  return { clear, dashboard, plan }
}
