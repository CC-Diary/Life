'use strict'
const $ = (s) => document.querySelector(s)
if (location.pathname === '/stage/') {
  const back = $('#return-home')
  back.hidden = false
  back.onclick = () => {
    if (confirm('退出比赛演示，返回个人模式？请先结束公开投屏。')) location.replace('/')
  }
  document.title = 'LifeOS · 比赛演示'
}
const editor = LifeDecision.editor($('.scenario-fields'))
let current
function render(s, edited = false) {
  const previous = current
  current = s
  $('#version').textContent = 'v' + s.version + '　' + (s.allowed ? '已授权' : '仅本人')
  $('.eyebrow').textContent = s.allowed
    ? s.paid === null
      ? '02 / 03　　找到未知条件'
      : '03 / 03　　校准建议'
    : '01 / 03　　提出问题'
  $('#facts').replaceChildren(
    ...s.facts.map((f) => {
      const row = document.createElement('div'),
        label = document.createElement('small')
      label.textContent = f.source
      row.append(label, document.createTextNode(f.text))
      return row
    }),
  )
  $('#share').textContent = s.allowed ? '撤销授权' : '授权使用这三条案例资料　→'
  $('#share').classList.toggle('primary', !s.allowed)
  $('#edit').hidden = !s.allowed
  $('#edit').textContent = '编辑经营参数'
  $('#change').hidden = true
  editor.fill(s)
  $('h1').textContent = s.question
  $('#review').hidden = !s.online || !s.allowed
  $('#role-result').replaceChildren()
  $('#calculation').hidden = !s.allowed
  $('#metrics').replaceChildren()
  if (s.allowed) LifeDecision.metrics($('#metrics'), s.result)
  const baseline = $('#baseline')
  baseline.hidden = !s.allowed
  baseline.textContent = '仅按本期数据估算，未核实的付费不计作零。'
  if (
    edited &&
    s.allowed &&
    previous?.allowed &&
    previous.scenario === s.scenario &&
    previous.result.amount !== null &&
    s.result.amount !== null
  ) {
    const delta = s.result.amount - previous.result.amount
    baseline.textContent =
      '与上次测算相比，月净收入' +
      (delta === 0
        ? '不变。'
        : (delta > 0 ? '增加 ' : '减少 ') + Math.abs(delta).toLocaleString('zh-CN') + ' 元。')
  }
  $('#title').textContent =
    s.result.reached && s.result.cashWarning ? '收入达标，暂缓加码' : s.result.title
  $('#detail').textContent = s.result.detail
  renderBranches(s.simulation)
  if (s.allowed && s.forecasts?.length) {
    const chart = LifeDecision.comparison(s.forecasts)
    const title = document.createElement('small')
    title.textContent = '未来月净收入示例 · 红色为亏损，条长表示绝对值。展开查看假设。'
    chart.prepend(title)
    for (const row of s.forecasts) {
      const detail = document.createElement('details')
      const summary = document.createElement('summary')
      const a = row.assumption
      summary.textContent = row.title
      detail.append(
        summary,
        `月有效客户 ${a.orders} 人，每笔 ${a.unit} 元，月固定成本 ${a.fixed} 元，一次投入 ${a.upfront} 元。3 / 6 / 12 个月累计净收益（扣投入）：${row.periods.join(' / ')} 元。`,
      )
      chart.append(detail)
    }
    $('#branches').append(chart)
  }
  $('#meter').hidden = !s.allowed
  const ticks = Math.min(s.result.needed || 0, 40)
  const progress =
    s.result.retained && ticks ? Math.floor((s.result.retained * ticks) / s.result.needed) : 0
  $('#ticks').replaceChildren(
    ...Array.from({ length: ticks }, (_, i) => {
      const tick = document.createElement('i')
      if (i < progress) tick.className = 'lit'
      return tick
    }),
  )
  $('#numbers').textContent = s.allowed
    ? '有效付费 ' + (s.result.retained ?? '待核实') + ' / 目标 ' + s.result.needed + ' 人'
    : ''
  $('#check').textContent = '启动两个独立进程，检查它们实际能读到什么。'
  $('#verification').hidden = true
  $('#cli').textContent = $('#mcp').textContent = ''
  $('#ai').hidden = !s.online
  $('#answer').hidden = true
  $('#answer').textContent = ''
}
function renderBranches(sim) {
  const box = $('#branches')
  if (!box) return
  if (!sim || !Array.isArray(sim.branches)) {
    box.replaceChildren()
    return
  }
  box.replaceChildren(
    ...sim.branches.map((b) => {
      const card = document.createElement('details')
      card.className = 'branch' + (b.recommended ? ' recommended' : '')
      card.open = Boolean(b.recommended)

      const sum = document.createElement('summary')
      const head = document.createElement('div')
      head.className = 'branch-head'
      const agent = document.createElement('span')
      agent.className = 'branch-agent'
      agent.textContent = b.agent
      const badges = document.createElement('span')
      badges.className = 'branch-badges'
      if (b.recommended) {
        const rec = document.createElement('em')
        rec.className = 'badge rec'
        rec.textContent = '当前推荐'
        badges.append(rec)
      }
      const risk = document.createElement('em')
      risk.className = 'badge risk-' + b.risk
      risk.textContent = b.riskLabel
      badges.append(risk)
      head.append(agent, badges)

      const title = document.createElement('strong')
      title.className = 'branch-title'
      title.textContent = b.title
      sum.append(head, title)

      const body = document.createElement('div')
      body.className = 'branch-body'
      const rows = [
        ['本期基线', b.expectedReturn],
        ['时间/现金流', b.timeAndCash],
        ['推演依据', b.summary],
        ['主要风险', (b.risks || []).join('；')],
        ['建议动作', b.nextAction],
        ['结果回流', b.feedbackRule],
      ]
      for (const [k, v] of rows) {
        const line = document.createElement('div')
        line.className = 'branch-row'
        const label = document.createElement('small')
        label.textContent = k
        const val = document.createElement('span')
        val.textContent = v
        line.append(label, val)
        body.append(line)
      }
      card.append(sum, body)
      return card
    }),
  )
}
async function request(action, input) {
  const notice = $('#notice')
  notice.textContent = ''
  document.querySelectorAll('button').forEach((b) => (b.disabled = true))
  try {
    if (typeof localRequest === 'function') {
      render(await localRequest(action, input))
      return
    }
    const res = await fetch(
      action ? 'act' : 'state',
      action
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, version: current.version, ...input }),
          }
        : {},
    )
    const data = await res.json()
    if (!res.ok) throw Error(data.error || '操作失败')
    if (action === 'verify') {
      $('#check').textContent = data.cli
        ? '读取一致 · 两端均收到 v' + current.version + ' 的三条案例资料。' + data.cli.items[2].text
        : '读取已拒绝 · CLI 和 MCP 均未得到案例资料。'
      for (const id of ['cli', 'mcp'])
        $('#' + id).textContent =
          id.toUpperCase() + '\n' + (data[id] ? JSON.stringify(data[id], null, 2) : '未授权')
      $('#verification').hidden = false
    } else if (action === 'review') {
      LifeDecision.review($('#role-result'), data)
    } else if (action === 'model') {
      $('#answer').textContent = 'DeepSeek · ' + data.text
      $('#answer').hidden = false
    } else render(data, action === 'confirm')
  } catch (e) {
    if (action === 'review') $('#role-result').replaceChildren()
    notice.textContent = e.message
  } finally {
    document.querySelectorAll('button').forEach((b) => (b.disabled = false))
  }
}
$('#share').onclick = () => request(current.allowed ? 'revoke' : 'allow')
$('#reset').onclick = () => request('reset')
$('#edit').onclick = () => {
  $('#change').hidden = false
  $('#edit').hidden = true
  if (current.paid === null) $('#paid').focus()
  else $('#monthly-target').select()
}
$('#cancel').onclick = () => {
  $('#change').hidden = true
  render(current)
}
$('#change').onsubmit = (e) => {
  e.preventDefault()
  request('confirm', editor.read())
}
$('#review').onclick = () => {
  if (
    !confirm(
      '向同一 DeepSeek 模型发送虚构问题、案例数字、计算结果和本轮观点，进行三方推演、反方质疑和交叉复核？最多 5 次计费调用。',
    )
  )
    return
  $('#role-result').textContent = '正在独立评估现金流、交付效率和增长…'
  request('review')
}
$('#verify').onclick = () => request('verify')
$('#ai').onclick = () => {
  if (
    confirm(
      '向 DeepSeek 发送当前虚构问题' +
        (current.allowed ? '及左侧三条资料' : '（不含资料）') +
        '？将使用少量 API 额度。',
    )
  )
    request('model')
}
request()
