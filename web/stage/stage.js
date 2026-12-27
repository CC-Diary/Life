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
let current
function render(s) {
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
  $('#share').textContent = s.allowed ? '撤销授权' : '授权使用这三条记忆　→'
  $('#share').classList.toggle('primary', !s.allowed)
  $('#edit').hidden = !s.allowed
  $('#edit').textContent = s.paid === null ? '核实付费人数' : '修改付费人数'
  $('#change').hidden = true
  $('#paid').value = s.paid ?? 8
  $('#baseline').hidden = !s.allowed
  $('#title').textContent = s.result.title
  $('#detail').textContent = s.result.detail
  renderBranches(s.simulation)
  $('#meter').hidden = !s.allowed
  $('#ticks').replaceChildren(
    ...Array.from({ length: s.result.needed || 0 }, (_, i) => {
      const tick = document.createElement('i')
      if (i < s.paid) tick.className = 'lit'
      return tick
    }),
  )
  $('#numbers').textContent =
    (s.paid === null ? '待核实' : s.paid + ' 人付费 · 预计净收入 ' + s.result.amount + ' 元') +
    '　/　目标 ' +
    s.result.needed +
    ' 人'
  $('#check').textContent = '启动两个独立进程，检查它们实际能读到什么。'
  $('details').hidden = true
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
        ['收益预期', b.expectedReturn],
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
async function request(action, paid) {
  const notice = $('#notice')
  notice.textContent = ''
  document.querySelectorAll('button').forEach((b) => (b.disabled = true))
  try {
    if (typeof localRequest === 'function') {
      render(await localRequest(action, paid))
      return
    }
    const res = await fetch(
      action ? 'act' : 'state',
      action
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, version: current.version, paid }),
          }
        : {},
    )
    const data = await res.json()
    if (!res.ok) throw Error(data.error || '操作失败')
    if (action === 'verify') {
      $('#check').textContent = data.cli
        ? '读取一致 · 两端均收到 v' + current.version + ' 的三条记忆。' + data.cli.items[2].text
        : '读取已拒绝 · CLI 和 MCP 均未得到案例资料。'
      for (const id of ['cli', 'mcp'])
        $('#' + id).textContent =
          id.toUpperCase() + '\n' + (data[id] ? JSON.stringify(data[id], null, 2) : '未授权')
      $('details').hidden = false
    } else if (action === 'model') {
      $('#answer').textContent = 'DeepSeek · ' + data.text
      $('#answer').hidden = false
    } else render(data)
  } catch (e) {
    notice.textContent = e.message
  } finally {
    document.querySelectorAll('button').forEach((b) => (b.disabled = false))
  }
}
$('#share').onclick = () => request(current.allowed ? 'revoke' : 'allow')
$('#reset').onclick = () => request('reset')
$('#edit').onclick = () => {
  $('#change').hidden = false
  $('#paid').select()
}
$('#cancel').onclick = () => {
  $('#change').hidden = true
  $('#paid').value = current.paid ?? 8
}
$('#change').onsubmit = (e) => {
  e.preventDefault()
  request('confirm', $('#paid').valueAsNumber)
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
