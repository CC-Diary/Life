'use strict'
window.renderVault = function renderVault(root, call) {
  root.replaceChildren()
  const make = (tag, text = '', parent = root) => {
    const n = document.createElement(tag)
    n.textContent = text
    parent.append(n)
    return n
  }
  const shell = make('div')
  shell.className = 'vault-shell'
  const intro = make('div', '', shell)
  intro.className = 'vault-intro'
  make('small', '本机数据   /   AES-256-GCM', intro)
  make('h3', '加密备份与恢复', intro)
  make(
    'p',
    '备份个人记忆、决策、目标和调用记录，不包含演示数据。仅备份文件加密，运行中的数据库仍为本机明文。',
    intro,
  )
  make(
    'small',
    '备份保存在个人目录的 backups 子目录，可将 .lifeos 文件另存至安全位置。恢复时按原文件名放回此目录并刷新。请妥善保管密码，遗失无法找回。',
    intro,
  )
  const settings = make('article', '', shell)
  const status = make('b', '正在加载…', settings)
  const result = make('p', '', settings)
  result.setAttribute('role', 'status')
  const entry = make('div', '', settings)
  entry.className = 'vault-entry'
  const password = make('input', '', make('label', '备份密码', entry))
  password.type = 'password'
  password.autocomplete = 'new-password'
  password.maxLength = 128
  password.placeholder = '10 至 128 个字符'
  const check = make('input', '', make('label', '新建备份时再输一次', entry))
  check.type = 'password'
  check.autocomplete = 'new-password'
  check.maxLength = 128
  check.placeholder = '恢复时留空'
  const interval = make('select', '', make('label', '自动备份间隔', settings))
  for (const [minutes, text] of [
    [15, '每 15 分钟'],
    [60, '每小时'],
    [1440, '每天'],
  ])
    interval.add(new Option(text, minutes))
  interval.value = '60'
  make(
    'small',
    '开启时立即备份一次。仅在本次服务运行期间保留密码，停止或重启后需重新开启。满 24 份自动备份时暂停，不覆盖旧文件。',
    settings,
  )
  const button = (label, fn, box = settings) => {
    const b = make('button', label, box)
    b.type = 'button'
    b.onclick = fn
    return b
  }
  button('立即加密备份', () => run('vault-backup'))
  const auto = button('开启自动备份', () => run('vault-start'))
  const stop = button('暂停自动备份', () => run('vault-stop'))
  const title = make('div', '', shell)
  title.className = 'profile-top'
  make('h3', '本地备份', title)
  button('刷新', () => run('vault-list'), title)
  const rows = make('div', '', shell)
  const kinds = { manual: '手动', auto: '自动', rollback: '恢复前快照' }
  let busy = false
  async function run(action, item) {
    if (busy) return
    const input = { action }
    const restore = action === 'vault-restore'
    if (restore || action === 'vault-backup' || action === 'vault-start') {
      if (password.value.trim().length < 10) {
        result.textContent = '请先输入至少 10 个字符的备份密码。'
        password.focus()
        return
      }
      if (!restore && password.value !== check.value) {
        result.textContent = '两次输入的密码不同。'
        check.focus()
        return
      }
      if (restore) {
        const when = new Date(item.created).toLocaleString('zh-CN')
        if (
          !confirm(
            `恢复 ${when} 的${kinds[item.kind]}备份？将覆盖当前个人库，收回所有记忆授权，暂停自动备份，并刷新页面。请先保存草稿并停止其他操作。覆盖前将使用本次密码加密保存当前数据。`,
          )
        )
          return
        input.confirm = true
        input.id = item.id
      }
      input.password = password.value
      input.minutes = Number(interval.value)
      check.value = password.value = ''
    }
    busy = true
    const controls = shell.querySelectorAll('button,input,select')
    controls.forEach((c) => (c.disabled = true))
    result.textContent = '处理中…'
    try {
      const response = await call(input)
      if (response.restored) {
        location.reload()
        return
      }
      status.textContent = response.enabled
        ? `自动备份中 · 每 ${response.minutes} 分钟`
        : '自动备份未开启'
      auto.hidden = interval.parentElement.hidden = response.enabled
      stop.hidden = !response.enabled
      result.textContent =
        response.warning ||
        {
          'vault-backup': '已加密保存。',
          'vault-start': '已创建首份备份。',
          'vault-stop': '自动备份已暂停。',
        }[action] ||
        ''
      rows.replaceChildren()
      if (!response.items.length) make('small', '暂无备份。输入密码后可创建第一份。', rows)
      for (const record of response.items) {
        const card = make('article', '', rows)
        make(
          'b',
          kinds[record.kind] + ' · ' + new Date(record.created).toLocaleString('zh-CN'),
          card,
        )
        make('small', `${Math.ceil(record.bytes / 1024)} KB · ${record.id}`, card)
        button('恢复此版本', () => run('vault-restore', record), card)
      }
    } catch (e) {
      result.textContent = e.message
      result.scrollIntoView({ block: 'nearest' })
    } finally {
      busy = false
      controls.forEach((c) => (c.disabled = false))
    }
  }
  run('vault-list')
}
