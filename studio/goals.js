'use strict'
window.renderGoals = async function renderGoals(root, call, seed) {
  const node = (tag, text = '', cls = '') => {
    const item = document.createElement(tag)
    item.textContent = text
    if (cls) item.className = cls
    return item
  }
  const button = (text, fn, cls) => {
    const b = node('button', text, cls)
    b.type = 'button'
    b.onclick = fn
    return b
  }
  const date = (days) => {
    const d = new Date()
    d.setDate(d.getDate() + days)
    return [
      d.getFullYear(),
      String(d.getMonth() + 1).padStart(2, '0'),
      String(d.getDate()).padStart(2, '0'),
    ].join('-')
  }
  const page = node('div', '', 'goals-page')
  const heading = node('div', '', 'goals-row')
  const summary = node('div', '正在读取…', 'goals-summary')
  const status = node('p', '', 'goals-status')
  status.setAttribute('role', 'status')
  const editor = node('div')
  const list = node('div')
  const filter = node('select')
  filter.setAttribute('aria-label', '筛选目标')
  for (const [value, title] of [
    ['all', '全部目标'],
    ['active', '进行中'],
    ['due', '今日到期及逾期'],
    ['week', '未来 7 天内到期'],
    ['done', '已完成'],
  ])
    filter.add(new Option(title, value))
  heading.append(
    node('h3', '目标与任务'),
    button('＋ 新建目标', () => edit(), 'goals-primary'),
  )
  const tools = node('div', '', 'goals-row')
  tools.append(
    filter,
    button('刷新', () => request({ action: 'goal-list' })),
  )
  page.append(heading, summary, editor, status, tools, list)
  root.replaceChildren(page)
  let goals = []
  let busy = false
  function showEditor(visible) {
    heading.hidden = tools.hidden = list.hidden = visible
    editor.replaceChildren()
    status.textContent = ''
  }
  async function request(payload) {
    if (busy) return false
    busy = true
    const controls = page.querySelectorAll('input,button,select')
    controls.forEach((n) => (n.disabled = true))
    try {
      const data = await call(payload)
      if (!root.contains(page)) return false
      goals = data.items
      if (payload.action === 'goal-save') filter.value = 'all'
      showEditor(false)
      draw()
      if (payload.action === 'goal-save') status.textContent = '已保存目标与任务。'
      return true
    } catch (err) {
      status.textContent = err.message
      if (payload.action === 'goal-list') summary.textContent = '未能更新列表，请刷新重试。'
      return false
    } finally {
      busy = false
      controls.forEach((n) => (n.disabled = false))
    }
  }
  function draw() {
    const today = date(0),
      week = date(7)
    const pending = (g) => g.tasks.filter((t) => !t.done)
    const tasks = goals.flatMap(pending)
    const due = (t) => t.due <= today
    const soon = (t) => t.due > today && t.due <= week
    summary.replaceChildren()
    for (const [title, count] of [
      ['进行中目标', goals.filter((g) => pending(g).length).length],
      ['待做任务', tasks.length],
      ['已到期任务', tasks.filter(due).length],
    ]) {
      const box = node('div')
      box.append(node('small', title), node('strong', count))
      summary.append(box)
    }
    list.replaceChildren()
    const next = (g) =>
      pending(g)
        .map((t) => t.due)
        .sort()[0] || '~'
    for (const g of [...goals].sort((a, b) =>
      next(a) === next(b) ? 0 : next(a) < next(b) ? -1 : 1,
    )) {
      const waiting = pending(g)
      if (
        (filter.value === 'active' && !waiting.length) ||
        (filter.value === 'done' && waiting.length) ||
        (filter.value === 'due' && !waiting.some(due)) ||
        (filter.value === 'week' && !waiting.some(soon))
      )
        continue
      const card = node('article')
      const completed = g.tasks.length - waiting.length
      const line = node('div', '', 'goals-row')
      line.append(
        node('h3', g.title),
        node('b', waiting.length ? `${completed} / ${g.tasks.length} 项` : '已达成', 'goals-count'),
      )
      const meter = node('progress')
      meter.max = g.tasks.length
      meter.value = completed
      meter.setAttribute('aria-label', `${g.title}完成进度`)
      card.append(line, node('small', '截止 ' + g.due), meter)
      if (g.note) card.append(node('p', g.note))
      for (const [index, t] of g.tasks.entries()) {
        const line = node('label', '', 'goals-task')
        const check = node('input')
        check.type = 'checkbox'
        check.checked = t.done
        check.onchange = async () => {
          if (
            !(await request({
              action: 'goal-toggle',
              id: g.id,
              revision: g.revision,
              index,
              done: check.checked,
            }))
          )
            check.checked = t.done
        }
        const prefix = t.done ? '' : t.due < today ? '已逾期 · ' : t.due === today ? '今天 · ' : ''
        line.append(
          check,
          node('span', t.title),
          node('small', prefix + t.due, prefix ? 'goals-late' : ''),
        )
        card.append(line)
      }
      card.append(
        button('编辑与拆解', () => edit(g)),
        button('删除', () => {
          if (confirm('删除「' + g.title + '」及其全部任务？此操作无法撤销。'))
            request({ action: 'goal-delete', id: g.id, revision: g.revision })
        }),
      )
      list.append(card)
    }
    if (!list.childElementCount)
      list.append(
        node(
          'p',
          goals.length
            ? '暂无符合条件的目标。'
            : '先写下一个想达成的结果，再添加有截止日期的具体任务。',
        ),
      )
  }
  function edit(g = {}) {
    showEditor(true)
    const form = node('form')
    const rows = node('div')
    function field(parent, label, type, value, max = 120) {
      const box = node('label', label)
      const input = node('input')
      input.type = type
      input.value = value || ''
      input.maxLength = max
      input.required = true
      box.append(input)
      parent.append(box)
      return input
    }
    form.append(node('h3', g.id ? '编辑目标' : '新建目标'))
    const title = field(form, '想达成什么？', 'text', g.title)
    const deadline = field(form, '目标截止日期', 'date', g.due || date(30))
    const note = field(form, '行动说明（选填）', 'text', g.note, 500)
    note.required = false
    form.append(
      node('b', '拆解任务'),
      node('small', '每项都可独立打勾。请给任务设置不晚于目标的日期。'),
      rows,
    )
    const tasks = []
    function add(t = {}) {
      if (tasks.length >= 16) {
        status.textContent = '最多添加 16 项任务。'
        return
      }
      const row = node('div', '', 'goals-edit-row')
      const name = field(row, '任务内容', 'text', t.title)
      const due = field(row, '完成日期', 'date', t.due || deadline.value)
      due.max = deadline.value
      const task = { name, due, done: !!t.done }
      tasks.push(task)
      row.append(
        button('移除', () => {
          if (tasks.length === 1) {
            status.textContent = '请至少保留一项任务。'
            return
          }
          tasks.splice(tasks.indexOf(task), 1)
          row.remove()
          status.textContent = ''
        }),
      )
      rows.append(row)
      return task
    }
    for (const t of g.tasks || [{ title: g.note?.length <= 120 ? g.note : '' }]) add(t)
    let previous = deadline.value
    deadline.onchange = () => {
      for (const { due } of tasks) {
        if (due.value === previous) due.value = deadline.value
        due.max = deadline.value
      }
      previous = deadline.value
    }
    const save = node('button', '保存目标', 'goals-primary')
    save.type = 'submit'
    const actions = node('div', '', 'goals-row')
    actions.append(
      button('取消', () => showEditor(false)),
      save,
    )
    form.append(
      button('＋ 添加任务', () => add()?.name.focus()),
      actions,
    )
    form.onsubmit = (e) => {
      e.preventDefault()
      request({
        action: 'goal-save',
        id: g.id,
        revision: g.revision,
        title: title.value,
        due: deadline.value,
        note: note.value,
        tasks: tasks.map((t) => ({ title: t.name.value, due: t.due.value, done: t.done })),
      })
    }
    editor.append(form)
    title.focus()
  }
  filter.onchange = draw
  if ((await request({ action: 'goal-list' })) && seed)
    edit({ title: seed.title, note: seed.note, due: seed.due })
}
