'use strict'
;(() => {
  // The personal service and browser use this same, deterministic calculator.
  const money = (n) => n.toLocaleString('zh-CN') + ' 元'
  const plan = (title, monthly, upfront, detail) => ({ title, monthly, upfront, detail })
  const keep = (title) => plan(title, 0, 0, '以当前状态为参照，不增加投入或收益。')
  const models = {
    career: {
      name: '职业跳槽',
      question: '留在原岗位、内部调薪，还是接受新工作？',
      tip: '使用税后收入。通勤增量可填负数，表示每月节省。空档期按放弃的原工资计入一次成本。',
      fields: [
        ['当前月薪（元）', 10000],
        ['内部调薪增量（元/月）', 1000],
        ['新岗位月薪（元）', 13500],
        ['通勤增量（元/月）', 500, 1000000, -1000000],
        ['搬家等一次支出（元）', 3000],
        ['离职空档（月）', 1, 36],
      ],
      action: '索取书面薪资和试用期条款，核对通勤与入职时间。',
      compute([salary, raise, offer, commute, moving, gap]) {
        return [
          keep('保持原岗位'),
          plan('争取内部调薪', raise, 0, '按调薪落实后的月增量计算，未包含未确定的奖金。'),
          plan(
            '接受新工作',
            offer - salary - commute,
            moving + gap * salary,
            `新月薪减原月薪和通勤增量。一次成本含 ${gap} 个月未领工资；回本时间从入职起算。`,
          ),
        ]
      },
    },
    startup: {
      name: '创业取舍',
      question: '继续上班、兼职验证，还是全职创业？',
      tip: '每单贡献为售价减去单笔变动成本。订单请扣除退款，兼职保留工资，全职需扣除放弃的工资。',
      fields: [
        ['当前月薪（元）', 10000],
        ['每单贡献（元）', 300, 1000000, 1],
        ['兼职月销量（单）', 12, 10000],
        ['兼职固定支出（元/月）', 1000],
        ['兼职启动金（元）', 2000, 10000000],
        ['全职月销量（单）', 50, 10000],
        ['全职固定支出（元/月）', 4000],
        ['全职启动金（元）', 30000, 10000000],
      ],
      action: '先记录一个周期的真实订单、变动成本和退款。',
      compute([salary, unit, side, sideCost, pilot, full, fullCost, capital]) {
        const run = (name, count, costs, setup) =>
          plan(
            name,
            count * unit - costs,
            setup,
            `每月需至少 ${Math.ceil(costs / unit)} 单才不低于现状，需覆盖 ${money(costs)} 固定及机会成本。`,
          )
        return [
          keep('保留主业'),
          run('兼职试运营', side, sideCost, pilot),
          run('全职创业', full, fullCost + salary, capital),
        ]
      },
    },
    education: {
      name: '教育进修',
      question: '维持现状、自学，还是参加系统课程？',
      tip: '结业后月增益按涨薪额乘主观兑现概率估算，并非实际工资。学习时间按放弃的每小时收入计价，若无损失可填 0。',
      fields: [
        ['时间成本（元/时）', 50, 10000],
        ['成功后涨薪（元/月）', 2000],
        ['自学资料费（元）', 300],
        ['自学时长（小时）', 120, 10000],
        ['自学兑现概率（%）', 40, 100],
        ['课程学费（元）', 8000],
        ['课程时长（小时）', 80, 10000],
        ['课程兑现概率（%）', 70, 100],
      ],
      action: '核实目标岗位薪资与实际技能要求，先完成一节试学。',
      compute([hourly, raise, books, selfHours, selfRate, tuition, classHours, classRate]) {
        const learn = (name, fees, hours, probability) =>
          plan(
            name,
            Math.round((raise * probability) / 100),
            fees + hourly * hours,
            `兑现概率 ${probability}%，含时间成本 ${money(hourly * hours)}。回本从结业算起，若未涨薪则无法收回投入。`,
          )
        return [
          keep('暂不进修'),
          learn('自主学习', books, selfHours, selfRate),
          learn('系统报班', tuition, classHours, classRate),
        ]
      },
    },
    purchase: {
      name: '大额消费',
      question: '继续租用、购买二手，还是购入新品？',
      tip: '以按次租用为参照，比较相同使用频率下的月节省。持有成本包括维护和保险；不计转卖残值、利息和折旧。',
      fields: [
        ['单次租金（元）', 200],
        ['每月使用（次）', 4, 1000],
        ['二手购入价（元）', 6000, 10000000],
        ['二手持有成本（元/月）', 200],
        ['新品购入价（元）', 12000, 10000000],
        ['新品持有成本（元/月）', 100],
        ['计划使用（月）', 18, 600, 1],
      ],
      action: '对比真实报价、使用频率和维保费用，核对预计使用期限。',
      compute([rent, uses, used, usedCost, fresh, newCost, months]) {
        const cost = rent * uses
        const buy = (name, price, upkeep) =>
          plan(
            name,
            cost - upkeep,
            price,
            `${months} 个月相对租用累计净节省 ${money((cost - upkeep) * months - price)}，负值表示买入更贵。`,
          )
        return [
          plan(
            '继续租用',
            0,
            0,
            `现状每月租金 ${money(cost)}，${months} 个月合计 ${money(cost * months)}。`,
          ),
          buy('购买二手', used, usedCost),
          buy('购入新品', fresh, newCost),
        ]
      },
    },
  }
  function modelFor(scenario) {
    if (typeof scenario !== 'string' || !Object.hasOwn(models, scenario))
      throw new RangeError('请选择有效的个人场景')
    return models[scenario]
  }
  const defaults = (scenario) =>
    Object.fromEntries(modelFor(scenario).fields.map(([label, value]) => [label, value]))
  function calculate(scenario, inputs) {
    const { fields, compute } = modelFor(scenario)
    if (
      !inputs ||
      typeof inputs !== 'object' ||
      Array.isArray(inputs) ||
      Object.keys(inputs).length !== fields.length
    )
      throw new RangeError('参数与当前场景不一致，请重新填写')
    const values = fields.map(([label, , max = 1000000, min = 0]) => {
      const n = inputs[label]
      if (!Object.hasOwn(inputs, label) || !Number.isSafeInteger(n) || n < min || n > max)
        throw new RangeError(`${label}需为 ${min} 至 ${max} 的整数`)
      return n
    })
    return compute(values)
  }
  globalThis.LifeScenarioModel = Object.freeze({ defaults, calculate })
  if (typeof window === 'undefined') return

  const node = (tag, text = '', css = '') => {
    const el = document.createElement(tag)
    el.textContent = text
    if (css) el.className = css
    return el
  }
  function field(container, title, type, value) {
    const label = node('label', title)
    const input = node('input')
    input.type = type
    input.required = true
    input.value = value
    label.append(input)
    container.append(label)
    return input
  }
  function payback({ upfront, monthly }) {
    if (monthly < 0) return '月增益为负，持续低于现状'
    if (!upfront) return monthly ? '无一次成本，可直接获益' : '与现状持平'
    return monthly ? `约 ${Math.ceil(upfront / monthly)} 个月回本` : '无新增收益，不能回本'
  }
  window.renderScenarios = (root, { save, goal }) => {
    const shell = node('div', '', 'life-scenarios')
    const tabs = node('div', '', 'sc-choices')
    const body = node('div')
    shell.append(tabs, body)
    root.replaceChildren(shell)
    const drafts = new Map()
    function show(id) {
      for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.value === id))
      if (!drafts.has(id)) drafts.set(id, build(id))
      body.replaceChildren(drafts.get(id))
    }
    function build(id) {
      const model = models[id]
      const form = node('form')
      const intro = node('div', '', 'sc-intro')
      intro.append(
        node('h3', model.question),
        node('p', model.tip),
        node('small', '当前为示例参数，请替换为自己的数字。各项以元为单位，按整数填写。'),
      )
      const grid = node('div', '', 'sc-fields')
      const fields = model.fields.map(([label, value, max = 1000000, min = 0]) => {
        const input = field(grid, label, 'number', value)
        input.max = max
        input.min = min
        input.step = '1'
        return [label, input]
      })
      const cards = node('div', '', 'sc-plans')
      cards.setAttribute('aria-live', 'polite')
      const heading = node('h3', '三种选择 · 相对现状的月净增益')
      const choice = node('label', '选择行动方案')
      const select = node('select')
      select.required = true
      select.add(new Option('请选择', ''))
      calculate(id, defaults(id)).forEach((p, i) => select.add(new Option(p.title, String(i))))
      choice.append(select)
      const actions = node('div', '', 'sc-fields')
      actions.append(choice)
      const d = new Date()
      d.setDate(d.getDate() + 30)
      const due = field(
        actions,
        '复盘日期',
        'date',
        [
          d.getFullYear(),
          String(d.getMonth() + 1).padStart(2, '0'),
          String(d.getDate()).padStart(2, '0'),
        ].join('-'),
      )
      const question = field(form, '决策问题', 'text', model.question)
      question.maxLength = 100
      form.prepend(intro, grid, heading, cards)
      form.append(actions)
      const note = field(form, '下一步行动', 'text', model.action)
      note.maxLength = 200
      const footer = node('div', '', 'sc-actions')
      const status = node('small')
      status.setAttribute('role', 'status')
      const archive = node('button', '保存决策并复盘')
      const asGoal = node('button', '将行动设为目标')
      archive.type = asGoal.type = 'submit'
      footer.append(archive)
      if (goal) footer.append(asGoal)
      form.append(
        node('small', '本机测算。保存决策会保留参数和方案；设为目标仅带入行动、方案名称与日期。'),
        footer,
        status,
      )
      function read() {
        const inputs = Object.fromEntries(fields.map(([key, input]) => [key, input.valueAsNumber]))
        return { inputs, plans: calculate(id, inputs) }
      }
      function update() {
        cards.replaceChildren()
        try {
          for (const p of read().plans) {
            const card = node('article')
            const amount = node(
              'strong',
              (p.monthly > 0 ? '+' : '') + money(p.monthly),
              p.monthly < 0 ? 'sc-negative' : '',
            )
            card.append(
              node('b', p.title),
              amount,
              node('small', '一次成本 ' + money(p.upfront)),
              node('p', payback(p)),
              node('small', p.detail),
            )
            cards.append(card)
          }
        } catch (e) {
          cards.textContent = e.message
        }
      }
      grid.oninput = update
      form.oninput = () => {
        status.textContent = ''
      }
      update()
      form.onsubmit = async (e) => {
        e.preventDefault()
        if (archive.disabled) return
        const addGoal = e.submitter === asGoal
        archive.disabled = asGoal.disabled = true
        status.textContent = '正在处理…'
        try {
          const { inputs, plans } = read()
          const plan = Number(select.value)
          if (!question.value.trim() || !note.value.trim() || !select.value)
            throw Error('请核对决策问题、方案和行动。')
          if (addGoal)
            await goal({
              title: model.name + ' · ' + plans[plan].title,
              note: note.value.trim(),
              due: due.value,
            })
          else
            await save({
              question: question.value.trim(),
              scenario: id,
              inputs,
              plans,
              plan,
              due: due.value,
              note: note.value.trim(),
            })
          status.textContent = addGoal ? '已加入目标。' : '决策已保存。'
        } catch (error) {
          status.textContent = error.message
        } finally {
          archive.disabled = asGoal.disabled = false
        }
      }
      return form
    }
    for (const [id, model] of Object.entries(models)) {
      const tab = node('button', model.name)
      tab.type = 'button'
      tab.value = id
      tab.onclick = () => show(id)
      tabs.append(tab)
    }
    show('career')
  }
})()
