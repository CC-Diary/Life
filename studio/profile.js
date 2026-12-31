'use strict'
;(() => {
  const by = (id) => document.getElementById(id)
  const panel = by('profile'),
    opener = by('memory-open'),
    form = by('memory-editor')
  const local = document.body.dataset.mode === 'profile'
  if (!panel || !['chat', 'profile'].includes(document.body.dataset.mode)) return
  const menu = by('memory-menu'),
    detail = by('memory-detail'),
    find = by('find-memory')
  const all = '全部记忆',
    review = '待确认',
    access = 'AI 连接与授权',
    log = '记忆调用记录',
    demo = '比赛演示',
    business = '经营推演',
    home = '决策工作台',
    goals = '目标与任务',
    scenarios = '人生决策',
    backup = '备份与恢复',
    services = [home, goals, business, scenarios, access, log, backup, demo]
  let selected = all
  let state,
    editing,
    draft,
    drafts = [],
    topics = [],
    pending = 0,
    epoch = 0,
    error = ''
  const el = (tag, text) => {
    const n = document.createElement(tag)
    n.textContent = text
    return n
  }
  const button = (label, run) => {
    const b = el('button', label)
    b.type = 'button'
    b.onclick = run
    return b
  }
  function badge() {
    opener.textContent = drafts.length
      ? '待确认 · ' + drafts.length
      : pending
        ? '提取中…'
        : error
          ? '记忆 · !'
          : '记忆'
  }
  function message(text) {
    by('profile-alert').textContent = text
  }
  function clear() {
    epoch++
    pending = 0
    error = ''
    topics = []
    drafts = []
    by('drafts').replaceChildren()
    by('recall-used').textContent = ''
    badge()
  }
  function clearHistory() {
    clear()
    last = ''
    input.value = ''
    references()
  }
  function evidence(names) {
    topics = names
    const info = by('recall-used')
    info.hidden = !names.length
    info.textContent = names.length ? '上轮选用 · ' + names.map(screenText).join('、') : ''
  }
  async function suggest(token) {
    if (!by('learn').checked) return
    const id = epoch
    pending++
    error = ''
    badge()
    try {
      const data = await (await post('suggest', { token })).json()
      if (id !== epoch || !by('learn').checked) return
      for (const item of data.items) {
        if (!drafts.some((d) => d.text === item.text) && drafts.length < 12) drafts.push(item)
      }
    } catch {
      if (id === epoch) error = '本轮候选提取失败，回答不受影响。可手动新增。'
    } finally {
      if (id === epoch) {
        pending--
        badge()
        if (panel.open && form.hidden && state && !services.includes(selected)) draw()
      }
    }
  }
  window.personalPanel = { learning: () => by('learn').checked, suggest, evidence, clear }
  function card(item) {
    const box = el('article', '')
    const heading = el('div', '')
    heading.className = 'profile-top'
    heading.append(el('b', screenText(item.topic)))
    if (item.pinned) heading.append(el('small', '优先'))
    box.append(heading, el('p', screenText(item.text)))
    return box
  }
  function existing(topic) {
    return state.rows.find((r) => r.topic.toLowerCase() === topic.toLowerCase())
  }
  function resetPreview() {
    by('try-recall').open = false
    by('try-form').reset()
    by('try-result').replaceChildren()
  }
  by('try-form').onsubmit = async (e) => {
    e.preventDefault()
    const query = by('try-query').value
    const output = by('try-result')
    const revision = state.revision
    try {
      const result = await call({ action: 'preview', query: queryText(query) })
      if (!panel.open || state?.revision !== revision || query !== by('try-query').value) return
      output.replaceChildren()
      if (!result.items.length)
        output.textContent = result.web
          ? '联网搜索不附带个人记忆。'
          : '没有符合问题和授权范围的记忆。'
      for (const item of result.items) output.append(card(item))
    } catch (e) {
      message(e.message)
    }
  }
  by('try-query').oninput = () => by('try-result').replaceChildren()
  const icons = {
    目标与任务: 'M4 6l2 2 4-4M4 13l2 2 4-4M4 20l2 2 4-4M13 6h8M13 13h8M13 20h8',
    人生决策: 'M12 21v-8m0 0L5 6m7 7 7-7M4 11V5h6M14 5h6v6',
    备份与恢复: 'M12 2 4 5v6q0 8 8 11 8-3 8-11V5zM12 16V7m-4 4 4-4 4 4',
    决策工作台: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    经营推演: 'M4 4v16h16M7 15l5-6 3 3 5-7',
    'AI 连接与授权': 'M8 11V7a4 4 0 1 1 8 0v4M5 11h14v10H5zM12 15v2',
    记忆调用记录: 'M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v6l3 2',
    比赛演示: 'M3 4h18v13H3zM10 8l5 2.5-5 2.5zM12 17v4m-4 0h8',
    全部记忆: 'M12 3 2 8l10 5 10-5-10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5',
    待确认: 'M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9Zm0 5v5l3 2',
    身份: 'M12 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8ZM4 21a8 7 0 0 1 16 0',
    目标: 'M12 3a9 9 0 1 0 9 9M12 8a4 4 0 1 0 4 4m-4 0 9-9m0 0v4m0-4h-4',
    偏好: 'M12 21 3.6 12.2A5.6 5.6 0 1 1 12 5.1a5.6 5.6 0 1 1 8.4 7.1Z',
    工作: 'M4 7h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V9q0-2 2-2Zm4 0V4h8v3M2 12q10 4 20 0m-10 1v3',
    习惯: 'M3 10a9 9 0 0 1 15-5l3 3m0-5v5h-5m5 6a9 9 0 0 1-15 5l-3-3m0 5v-5h5',
    约束: 'M3 6h5m4 0h9M3 18h10m4 0h4M8 3v6h4V3H8Zm5 12v6h4v-6h-4Z',
    经历: 'M5 4h14v16H5q-2 0-2-2V6q0-2 2-2Zm2 0v16m4-11h5m-5 4h3',
  }
  function buildMenu() {
    by('library-links').replaceChildren()
    by('category-links').replaceChildren()
    by('service-links').replaceChildren()
    for (const name of [all, review, ...services, ...state.categories]) {
      const entry = button('', () => navigate(name))
      entry.dataset.category = name
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 24 24')
      svg.setAttribute('aria-hidden', 'true')
      const path = document.createElementNS(svg.namespaceURI, 'path')
      path.setAttribute('d', icons[name] || icons[all])
      svg.append(path)
      entry.append(svg, el('span', name), el('small', ''))
      const zone = services.includes(name)
        ? 'service-links'
        : state.categories.includes(name)
          ? 'category-links'
          : 'library-links'
      by(zone).append(entry)
    }
  }
  function navigate(name, seed) {
    if (panel.dataset.saving) return
    if (!form.hidden && name !== selected && !confirm('离开编辑，放弃未保存的内容？')) return
    if (!form.hidden && name === selected) return
    if (name === demo) {
      if ((pending || drafts.length) && !confirm('进入比赛会清空本页对话和待确认条目，继续？'))
        return
      enterStage()
      return
    }
    selected = name
    editing = draft = null
    find.value = ''
    resetPreview()
    panel.classList.remove('show-menu')
    draw(seed)
    detail.scrollTop = 0
    by('profile-title').focus({ preventScroll: true })
  }
  async function enterStage() {
    panel.dataset.saving = 'yes'
    try {
      await post('enter-stage', {})
      clearHistory()
      location.replace('/stage/')
    } catch {
      delete panel.dataset.saving
      message('暂时无法进入比赛演示，请刷新后重试。')
    }
  }
  let viewVersion = 0
  const planner = LifeDecision.editor(by('business-fields'), true)
  const openGoal = (seed) => navigate(goals, seed)
  const desk = createWorkbench({
    call,
    el,
    button,
    navigate,
    business,
    home,
    openGoal,
    remember: (fact) => edit(existing(fact.topic), fact),
    actions: {
      create: () => navigate(business),
      memory: () => navigate(all),
      goals: () => navigate(goals),
      backup: () => navigate(backup),
      scenarios: () => navigate(scenarios),
    },
  })
  const tool = by('personal-tool')
  function showTool() {
    const container = el('div', '')
    tool.replaceChildren(container)
    tool.hidden = false
    return container
  }
  const scenarioDrafts = new Map()
  const description = by('business-description')
  let scenario = 'course'
  let privateInput = false
  const businessForm = by('business-form')
  const question = by('business-question')
  const sources = by('business-sources')
  const instructions = sources.textContent
  const output = by('business-output')
  const report = by('business-report')
  const reviewButton = by('business-review')
  let linked = []
  let calculation
  let pendingReview
  let attempt = 0
  function invalidate() {
    attempt++
    pendingReview?.abort()
    pendingReview = null
    calculation = null
    output.replaceChildren()
    report.replaceChildren()
    reviewButton.hidden = true
    reviewButton.disabled = false
  }
  function resetBusiness() {
    invalidate()
    scenario = planner.select.value
    privateInput = false
    description.value = ''
    linked = []
    sources.textContent = instructions
    planner.fill({ scenario: planner.select.value, refunds: 0, fixedCost: 0, upfront: 0 })
    question.value =
      planner.select.selectedIndex === 0
        ? '要不要全职做课？'
        : planner.select.selectedIndex === 1
          ? '是否扩大投流？'
          : '现在适合买设备吗？'
  }
  planner.select.onchange = () => {
    scenarioDrafts.set(scenario, {
      input: { ...planner.read(), scenario },
      question: question.value,
      description: description.value,
      linked,
      privateInput,
      source: sources.textContent,
    })
    resetBusiness()
    const previous = scenarioDrafts.get(scenario)
    if (!previous) return
    planner.fill(previous.input)
    question.value = previous.question
    description.value = previous.description
    linked = previous.linked
    privateInput = previous.privateInput
    sources.textContent = previous.source
  }
  businessForm.oninput = (e) => {
    if (e.target === planner.select) return
    invalidate()
    if (linked.length) {
      const values = planner.read()
      const kept = linked.filter((item) => values[item.field] === item.value)
      sources.textContent = kept.length
        ? '来自已授权记忆 · ' + kept.map((item) => item.topic).join('、')
        : '使用手动输入'
    }
  }
  async function fillNumbers(localOnly = false, fromText = false) {
    invalidate()
    const id = attempt
    const text = description.value
    try {
      const { items } = await call(
        fromText
          ? { action: 'decision-extract', text }
          : { action: 'decision-inputs', revision: state.revision, localOnly },
      )
      if (id !== attempt || (fromText && text !== description.value)) return
      if (!items.length) {
        sources.textContent = fromText
          ? '未识别明确数字。请将每项数字用逗号隔开。'
          : '暂无可用数字。' + instructions
        return
      }
      if (
        !confirm(
          '确认填入下列数字并覆盖对应字段？' +
            (localOnly ? '此草稿仅限本机。' : '') +
            '\n' +
            items.map((item) => item.topic + ' · ' + item.value).join('\n'),
        )
      )
        return
      privateInput ||= localOnly
      linked = fromText ? [] : items
      for (const item of items) planner.fields[item.field].value = item.value
      planner.limits()
      sources.textContent =
        '已填入 · ' + items.map((item) => item.topic).join('、') + '。请核对数值。'
    } catch (e) {
      if (id === attempt) message(e.message)
    }
  }
  by('fill-business').onclick = () => fillNumbers()
  by('fill-private').onclick = () => fillNumbers(true)
  by('extract-business').onclick = () => fillNumbers(false, true)
  businessForm.onsubmit = async (e) => {
    e.preventDefault()
    invalidate()
    const id = attempt
    message('')
    const payload = {
      input: planner.read(),
      question: question.value.trim(),
      revision: state.revision,
    }
    try {
      const { result, simulation, forecasts } = await call({ ...payload, action: 'decision' })
      if (id !== attempt) return
      calculation = payload
      output.append(el('h3', result.title), el('p', result.detail))
      const numbers = el('div', '')
      numbers.className = 'business-metrics'
      LifeDecision.metrics(numbers, result)
      output.append(
        numbers,
        el(
          'small',
          '净收入扣除固定成本。现金底线为一次投入加三个月固定成本，回收期按当前月净收入估算。',
        ),
      )
      for (const branch of simulation.branches) {
        const card = el('article', '')
        card.append(
          el('b', (branch.recommended ? '推荐 · ' : '') + branch.title + ' · ' + branch.riskLabel),
          el('p', branch.summary),
          el('small', branch.nextAction),
        )
        output.append(card)
      }
      if (simulation.missing.length) output.append(el('p', simulation.missing.join('。')))
      desk.plan(output, payload, forecasts)
      if (privateInput) output.append(el('small', '使用了本机记忆，本次不能发送至云端。'))
      reviewButton.hidden = local || privateInput
      output.scrollIntoView({ block: 'start' })
    } catch (e) {
      if (id === attempt) message(e.message)
    }
  }
  reviewButton.onclick = async () => {
    if (!calculation || privateInput) return
    const id = attempt
    const { input, question } = calculation
    const preview = Array.from(by('business-fields').querySelectorAll('label'))
      .map((label) => {
        const field = by(label.htmlFor)
        return (
          label.textContent +
          ' · ' +
          (field === planner.select
            ? field.selectedOptions[0].textContent
            : (input[field.name] ?? '待核实'))
        )
      })
      .join('\n')
    if (
      !confirm(
        '同一 DeepSeek 模型先给出三组假设，再进行反方质疑和交叉复核。发送经营问题、以下数字、计算结果及本轮观点，最多 5 次计费调用。\n' +
          question +
          '\n' +
          preview,
      )
    )
      return
    pendingReview = new AbortController()
    reviewButton.disabled = true
    report.textContent = '正在生成三方假设、反方质疑与综合复核…'
    try {
      const result = await call(
        { ...calculation, action: 'decision-review', confirm: true },
        pendingReview.signal,
      )
      if (id === attempt) LifeDecision.review(report, result)
    } catch (e) {
      if (id === attempt) {
        report.textContent = '模型复核未完成。'
        message(e.message)
      }
    } finally {
      if (id === attempt) reviewButton.disabled = false
    }
  }
  function drawAccess() {
    by('cloud-total').textContent = state.rows.filter((r) => r.cloud).length + ' 条'
    by('tools-total').textContent = state.rows.filter((r) => r.tools).length + ' 条'
    by('verified').replaceChildren()
    by('verify-tools').disabled = false
    by('revoke-access').disabled = !state.rows.some((r) => r.cloud || r.tools)
    const list = by('access-list')
    list.replaceChildren()
    if (!state.rows.length) list.append(button('新增第一条记忆', () => edit()))
    for (const row of state.rows) {
      const box = el('article', '')
      const info = el('div', '')
      const permissions = [row.cloud && 'DeepSeek', row.tools && 'CLI / MCP'].filter(Boolean)
      info.append(el('b', screenText(row.topic)), el('small', permissions.join(' · ') || '仅本机'))
      box.append(
        info,
        button('设置', () => edit(row)),
      )
      list.append(box)
    }
  }
  by('verify-tools').onclick = async () => {
    const version = viewVersion
    const output = by('verified')
    output.textContent = '正在核对两个本机进程…'
    by('verify-tools').disabled = true
    try {
      const result = await call({ action: 'verify', revision: state.revision })
      if (version !== viewVersion) return
      output.textContent = result.allowed
        ? '读取一致 · CLI 和 MCP 各读取 ' +
          result.items.length +
          ' 条' +
          (result.truncated ? '（部分结果）' : '')
        : '读取已拒绝 · CLI 和 MCP 均未获得记忆'
      for (const item of result.items) output.append(card(item))
    } catch (e) {
      if (version === viewVersion) output.textContent = e.message
    } finally {
      if (version === viewVersion) by('verify-tools').disabled = false
    }
  }
  async function showLog(action = 'activity') {
    const version = ++viewVersion
    const list = by('activity-list')
    list.textContent = '正在读取…'
    try {
      const { entries } = await call({ action })
      if (version !== viewVersion) return
      list.textContent = entries.length ? '' : '暂无调用记录'
      by('clear-log').disabled = !entries.length
      for (const { source, count, at } of entries) {
        const row = el('div', '')
        row.append(
          el('b', source),
          el('small', new Date(at).toLocaleString('zh-CN')),
          el('span', count < 0 ? '未授权' : count ? '选用 ' + count + ' 条' : '未匹配'),
        )
        list.append(row)
      }
    } catch (e) {
      if (version === viewVersion) list.textContent = e.message
    }
  }
  by('refresh-log').onclick = () => showLog()
  by('clear-log').onclick = () => {
    if (confirm('清空本机调用记录？已确认的记忆会保留。')) showLog('clear-activity')
  }
  function draw(seed) {
    viewVersion++
    tool.hidden = true
    tool.replaceChildren()
    form.hidden = true
    by('profile-list').hidden = false
    message(error)
    by('profile-title').textContent = selected
    for (const entry of panel.querySelectorAll('[data-category]')) {
      const name = entry.dataset.category
      const count =
        name === review
          ? drafts.length
          : name === all
            ? state.rows.length
            : state.rows.filter((r) => r.category === name).length
      entry.lastChild.textContent = services.includes(name) ? (name === demo ? '↗' : '') : count
      entry.setAttribute('aria-current', String(name === selected))
    }
    const service = services.includes(selected)
    by('service-view').hidden = !service
    by('connections').hidden = selected !== access
    by('business').hidden = selected !== business
    by('workbench').hidden = selected !== home
    desk.clear()
    if (selected !== business) invalidate()
    by('activity').hidden = selected !== log
    if (service) {
      by('profile-list').hidden = true
      message('')
      if (selected === access) drawAccess()
      else if (selected === home) desk.dashboard()
      else if (selected === goals) renderGoals(showTool(), call, seed)
      else if (selected === backup) renderVault(showTool(), call)
      else if (selected === scenarios) {
        const container = showTool()
        renderScenarios(container, {
          goal: openGoal,
          save: async (data) => {
            await call({ ...data, action: 'journal-life', revision: state.revision })
            if (container.isConnected) navigate(home)
          },
        })
      } else if (selected === log) showLog()
      return
    }
    for (const id of ['library-tools', 'try-recall', 'privacy-controls'])
      by(id).hidden = selected !== all
    for (const id of ['record-actions', 'records']) by(id).hidden = selected === review
    evidence(topics)
    if (selected !== all) by('recall-used').hidden = true
    const candidates = by('drafts')
    candidates.replaceChildren()
    const shown = drafts.filter(
      (f) => selected === all || selected === review || f.category === selected,
    )
    if (shown.length && selected !== review) candidates.append(el('h3', '等你确认'))
    if (!shown.length && selected === review)
      candidates.append(el('p', pending ? '正在提取候选…' : '没有待确认的记忆。'))
    for (const f of shown) {
      const box = card(f),
        old = existing(f.topic)
      box.append(
        el('small', old ? '同一主题已有记录，核对后再更新' : f.category + ' · 来自本页输入'),
      )
      box.append(
        button(old ? '核对变化' : '查看并确认', () => edit(old, f)),
        button('忽略', () => {
          drafts = drafts.filter((x) => x !== f)
          draw()
        }),
      )
      candidates.append(box)
    }
    by('privatize').disabled = !state.rows.some((r) => r.cloud || r.tools)
    drawRecords()
    badge()
  }
  function drawRecords() {
    const records = by('records')
    records.replaceChildren()
    const rows = state.rows.filter((r) => selected === all || r.category === selected)
    find.hidden = !rows.length
    const norm = (text) => screenText(text).normalize('NFKC').toLowerCase()
    const query = norm(find.value.trim())
    const matches = rows.filter((r) => norm(r.topic + ' ' + r.text).includes(query))
    by('profile-count').textContent = (query ? '搜索结果' : '已确认') + ' · ' + matches.length
    if (selected === review) return
    if (!matches.length) {
      records.append(
        el(
          'p',
          query
            ? '没有匹配的记忆。'
            : selected === all
              ? '还没有长期记忆。可以先添加一条目标、偏好或工作计划。'
              : '还没有「' + selected + '」记忆。点击新增即可保存到此分类。',
        ),
      )
    }
    for (const kind of state.categories) {
      const list = matches.filter((r) => r.category === kind)
      if (!list.length) continue
      if (selected === all) records.append(el('h4', kind))
      for (const r of list) {
        const box = card(r)
        const access =
          [r.cloud ? 'DeepSeek' : '', r.tools ? 'CLI / MCP' : ''].filter(Boolean).join(' · ') ||
          '仅本机'
        box.append(el('small', access + '　' + new Date(r.updated).toLocaleDateString('zh-CN')))
        box.append(
          button('编辑', () => edit(r)),
          button('忘记', () => {
            if (confirm('删除这条记忆并清空近期对话？')) change({ action: 'forget', id: r.id })
          }),
        )
        records.append(box)
      }
    }
  }
  find.oninput = drawRecords
  function edit(old, proposal) {
    viewVersion++
    by('service-view').hidden = true
    editing = old
    draft = proposal
    const data = draft || old
    by('profile-list').hidden = true
    form.hidden = false
    message('')
    by('kind').replaceChildren(...state.categories.map((c) => new Option(c, c)))
    by('kind').value = data?.category || (state.categories.includes(selected) ? selected : '目标')
    by('topic').value = data?.topic || ''
    by('note').value = data?.text || ''
    by('previous').hidden = !old
    by('previous').textContent = old ? '原记录 · ' + screenText(old.text) : ''
    by('edit-title').textContent =
      old && draft ? '同一主题出现新说法' : old ? '编辑记忆' : '确认新记忆'
    by('cloud').checked = !!old?.cloud && !draft
    by('tools').checked = !!old?.tools && !draft
    by('pinned').checked = !!old?.pinned
    by('save-memory').textContent = old ? '确认替换' : '确认保存'
    detail.scrollTop = 0
    by('topic').focus()
  }
  async function call(data, signal) {
    const res = await fetch('/personal', {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Studio': document.body.dataset.session },
      body: JSON.stringify(data),
    })
    if (res.status === 400) throw Error((await res.json()).error)
    if (!res.ok) throw Error('暂时无法读取个人记忆，请刷新页面。')
    return res.json()
  }
  async function change(data) {
    if (panel.dataset.saving) return
    panel.dataset.saving = 'yes'
    try {
      state = await call({ revision: state.revision, ...data })
      scenarioDrafts.clear()
      resetBusiness()
      resetPreview()
      const remaining = data.action === 'private' ? [] : drafts.filter((d) => d !== draft)
      clearHistory()
      drafts = remaining
      if (data.action === 'save' && selected !== all && selected !== access)
        selected = data.fact.category
      find.value = ''
      detail.scrollTop = 0
      editing = draft = null
      draw()
      message(
        data.action === 'forget'
          ? '已忘记这条记忆'
          : data.action === 'private'
            ? '已停止对外共享'
            : '已保存到本机',
      )
    } catch (e) {
      message(e.message)
    } finally {
      delete panel.dataset.saving
    }
  }
  async function open(menuFirst = false) {
    if (panel.open) return
    window.stopVoiceLoop?.()
    window.cancelMic?.()
    reset()
    by('links').hidePopover?.()
    form.hidden = true
    by('profile-list').hidden = true
    message('正在读取本机记忆…')
    selected = local && !menuFirst ? home : all
    planner.select.value = 'course'
    resetBusiness()
    menu.setAttribute('aria-expanded', 'true')
    panel.classList.toggle('show-menu', menuFirst)
    panel.showModal()
    try {
      const snapshot = await call({ action: 'read' })
      if (!panel.open) return
      state = snapshot
      buildMenu()
      draw()
      detail.scrollTop = 0
      if (menuFirst) by('library-links').firstChild.focus({ preventScroll: true })
    } catch (e) {
      panel.classList.remove('show-menu')
      message(e.message)
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    const fact = { topic: by('topic').value, category: by('kind').value, text: by('note').value }
    change({
      action: 'save',
      id: editing?.id,
      fact,
      cloud: by('cloud').checked,
      tools: by('tools').checked,
      pinned: by('pinned').checked,
    })
  }
  by('learn').onchange = () => {
    if (!by('learn').checked) {
      clear()
      draw()
    }
  }
  by('new-memory').onclick = () => edit()
  by('cancel-edit').onclick = () => {
    editing = draft = null
    draw()
  }
  by('privatize').onclick = () => {
    if (confirm('关闭所有记忆的 DeepSeek 和工具授权？')) change({ action: 'private' })
  }
  by('revoke-access').onclick = by('privatize').onclick
  by('clear-history').onclick = async () => {
    try {
      await post('clear', {})
      clearHistory()
      draw()
      message('本页对话已清空，已确认记忆保留。')
    } catch {
      message('未能清空对话，请刷新。')
    }
  }
  panel.onclose = () => {
    tool.replaceChildren()
    desk.clear()
    scenarioDrafts.clear()
    resetBusiness()
    viewVersion++
    by('service-view').hidden = true
    for (const id of ['service-links', 'access-list', 'activity-list', 'verified'])
      by(id).replaceChildren()
    menu.setAttribute('aria-expanded', 'false')
    find.value = ''
    by('category-links').replaceChildren()
    by('library-links').replaceChildren()
    resetPreview()
    form.reset()
    editing = draft = null
    state = null
    by('records').replaceChildren()
    by('previous').textContent = ''
    by('drafts').replaceChildren()
    by('recall-used').textContent = ''
  }
  opener.hidden = false
  menu.hidden = false
  opener.onclick = () => open()
  menu.onclick = () => open(true)
  by('menu-close').onclick = () => panel.close()
  by('nav-back').onclick = () => {
    if (!form.hidden) {
      editing = draft = null
      draw()
      return
    }
    panel.classList.add('show-menu')
    panel.querySelector('[aria-current=true]')?.focus()
  }
  panel.addEventListener('click', (e) => {
    if (e.target !== panel || !form.hidden) return
    const r = panel.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      panel.close()
  })
  by('memory-close').onclick = () => panel.close()
  if (local) {
    by('learn-wrap').hidden = true
    by('learn-info').textContent =
      '本机记忆与比赛演示可用。要开启云端对话，请关闭终端服务并重新启动，输入 DeepSeek 密钥。'
    by('clear-history').hidden = true
    $('h1').textContent = '管理我的长期记忆'
    $('form').hidden = true
    open()
  }
})()
