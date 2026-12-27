'use strict'
const $ = (s) => document.querySelector(s)
const config = window.studioConfig,
  home = $('#home'),
  tasks = $('#tasks'),
  input = $('input'),
  caption = $('#caption')
const phase = (v) => {
  document.body.dataset.phase = v
  home.inert = v !== 'idle'
}
let current,
  ctx,
  meter,
  last = '',
  speech = true,
  voiceLoop = false,
  reopenTimer = null
window.stopVoiceLoop = () => {
  voiceLoop = false
  clearTimeout(reopenTimer)
  reopenTimer = null
}
const waveform = new Uint8Array(512)
window.lifeosLevel = () => {
  if (window.micPower?.()) return window.micPower() || 0
  if (!meter) return 0
  meter.getByteTimeDomainData(waveform)
  let sum = 0
  for (const n of waveform) sum += (n - 128) ** 2
  return Math.min(1, Math.sqrt(sum / waveform.length) / 18)
}
function references(entries = []) {
  const refs = $('#refs'),
    links = $('#links')
  links.hidePopover?.()
  links.replaceChildren()
  refs.hidden = !entries.length
  refs.textContent = '来源 · ' + entries.length
  for (const item of entries) {
    const a = document.createElement('a')
    if (!item.url.startsWith('https://')) continue
    a.href = item.url
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    const meta = document.createElement('small')
    meta.textContent = screenText([item.date, item.source].filter(Boolean).join(' · '))
    a.append(meta, document.createTextNode(screenText(item.title)))
    links.append(a)
  }
}
function reset() {
  clearTimeout(reopenTimer)
  reopenTimer = null
  current?.abort()
  current = null
  tasks.replaceChildren()
  caption.replaceChildren()
  phase('idle')
}
async function post(path, data, signal) {
  const res = await fetch('/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Studio': document.body.dataset.session },
    body: JSON.stringify(data),
    signal,
  })
  if (!res.ok) throw Error('请求未完成')
  return res
}
function show(text, { replace = false } = {}) {
  phase('speaking')
  if (replace) {
    caption.replaceChildren()
  } else {
    for (const prev of caption.children) {
      prev.classList.remove('active')
      prev.classList.add('past')
    }
  }
  const span = document.createElement('span')
  span.className = 'active'
  span.textContent = screenText(text)
  caption.append(span)
  caption.scrollTop = caption.scrollHeight
}
async function start(question, typing = false, { fromVoice = false } = {}) {
  if (
    document.body.dataset.mode === 'profile' ||
    $('#profile')?.open ||
    window.micActive?.() ||
    current ||
    !question.trim()
  )
    return
  clearTimeout(reopenTimer)
  reopenTimer = null
  voiceLoop = fromVoice
  let completedOk = false
  if (/sk-|Bearer |https?:|@|1\d{10}|\/Users\//i.test(question)) {
    voiceLoop = false
    input.value = ''
    input.placeholder = '请先移除敏感信息'
    return
  }
  current = new AbortController()
  const { signal } = current
  const wait = async (ms) => {
    await new Promise((r) => setTimeout(r, ms))
    signal.throwIfAborted()
  }
  document.body.classList.remove('hidden')
  input.blur()
  question = queryText(question)
  references()
  last = question
  const rows = new Map()
  let display = Promise.resolve(),
    voice = Promise.resolve(),
    queue,
    error = '',
    silent = !speech,
    finished = false
  function status(e) {
    display = display
      .then(async () => {
        signal.throwIfAborted()
        if (e.type === 'thinking') {
          if (!rows.size) tasks.textContent = '正在思考…'
          return
        }
        if (e.type === 'start') {
          if (!rows.size) tasks.replaceChildren()
          const row = document.createElement('div')
          row.className = 'row wait'
          row.append(document.createElement('i'), document.createTextNode(e.text))
          tasks.append(row)
          rows.set(e.name, row)
          await wait(config.stepMs * 0.65)
        } else {
          const row = rows.get(e.name)
          row.className = 'row ' + (e.type === 'fail' ? 'failed' : 'ok')
          row.firstChild.textContent = e.type === 'fail' ? '!' : ''
          row.lastChild.textContent = e.text
          await wait(config.stepMs * 0.35)
        }
      })
      .catch(() => {})
  }
  function sentence(e) {
    const prior = display
    voice = voice
      .then(async () => {
        signal.throwIfAborted()
        if (!silent) {
          try {
            const response = await post('voice', { id: e.id }, signal)
            await prior
            signal.throwIfAborted()
            await queue.enqueue(response, e.text)
            return
          } catch {
            signal.throwIfAborted()
            silent = true
            await queue.drain()
          }
        }
        await prior
        signal.throwIfAborted()
        show(e.text)
        await wait(Math.max(1600, e.text.length * 190))
      })
      .catch(() => {})
  }
  try {
    if (speech) {
      ctx ??= new AudioContext()
      if (!meter) {
        meter = ctx.createAnalyser()
        meter.fftSize = 512
        meter.connect(ctx.destination)
      }
      await ctx.resume()
      queue = player(ctx, meter, signal, show)
    }
    if (typing) {
      input.value = ''
      for (const c of screenText(question)) {
        await wait(68)
        input.value += c
      }
      await wait(220)
    }
    phase('thinking')
    window.personalPanel?.evidence([])
    const res = await post(
      'ask',
      { question, learn: window.personalPanel?.learning() === true },
      signal,
    )
    input.value = ''
    let buf = ''
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      signal.throwIfAborted()
      buf += chunk
      const lines = buf.split('\n')
      buf = lines.pop()
      for (const line of lines) {
        const e = JSON.parse(line)
        if (e.text) e.text = screenText(e.text)
        if (e.type === 'sources') references(e.entries)
        else if (e.type === 'sentence') sentence(e)
        else if (e.type === 'error') error = e.text
        else if (e.type === 'evidence') window.personalPanel?.evidence(e.topics)
        else if (e.type === 'done') {
          finished = true
          if (e.token) window.personalPanel?.suggest(e.token)
        } else status(e)
      }
    }
    await display
    await voice
    await queue?.drain()
    signal.throwIfAborted()
    if (!finished || error) throw Error()
    if (silent && speech) {
      show('本地配音不可用，已用字幕展示', { replace: true })
      await wait(1800)
    }
    await wait(config.holdMs)
    phase('tail')
    await wait(config.tailMs)
    completedOk = true
  } catch {
    voiceLoop = false
    if (!signal.aborted) {
      show(error || '未能完成回答，请再试一次', { replace: true })
      await new Promise((r) => setTimeout(r, 2800))
    }
  } finally {
    if (!signal.aborted) {
      reset()
      if (completedOk && voiceLoop && !document.hidden && window.toggleMic) {
        reopenTimer = setTimeout(() => {
          reopenTimer = null
          if (voiceLoop && !current && !window.micActive?.() && !document.hidden) {
            window.toggleMic()
          }
        }, 350)
      }
    }
  }
}
window.startFromVoice = (text) => start(text, false, { fromVoice: true })
$('form').onsubmit = (e) => {
  e.preventDefault()
  start(input.value)
}
window.addEventListener('keydown', (e) => {
  if ($('#profile')?.open || document.body.dataset.mode === 'profile') return
  if (e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
  if (e.key === 'Escape') {
    window.stopVoiceLoop?.()
    window.cancelMic?.()
    reset()
    input.blur()
    return
  }
  if (e.target === input && !window.micActive?.()) return
  if (e.key.toLowerCase() === 't' && window.toggleMic) {
    e.preventDefault()
    window.toggleMic()
    return
  }
  if (
    window.micActive?.() ||
    (e.target.closest?.('button') && (e.key === 'Enter' || e.key === ' '))
  )
    return
  switch (e.key.toLowerCase()) {
    case ' ':
      e.preventDefault()
      start(input.value.trim() || config.question, true)
      break
    case 'enter':
      e.preventDefault()
      start(input.value.trim() || config.question)
      break
    case 'r':
      if (!current) start(last || config.question, true)
      break
    case 'f':
      if (document.fullscreenElement) document.exitFullscreen()
      else document.documentElement.requestFullscreen()
      break
    case 's':
      if (!$('#refs').hidden) $('#links').togglePopover()
      break
    case 'v':
      document.body.classList.toggle('vertical')
      break
    case 'h':
      document.body.classList.toggle('hidden')
      break
    case 'm':
      if (!current) {
        speech = !speech
        input.placeholder = speech ? '问问 LifeOS' : '仅字幕'
      }
      break
    case 'c':
      if (!current) {
        window.stopVoiceLoop?.()
        references()
        last = ''
        input.value = ''
        window.personalPanel?.clear()
        post('clear', {}).catch(() => {})
      }
      break
  }
})

function maskInput() {
  const text = input.value,
    cursor = input.selectionStart
  const safe = screenText(text)
  if (safe === text) return
  input.value = safe
  const pos = screenText(text.slice(0, cursor)).length
  input.setSelectionRange(pos, pos)
}
input.addEventListener('focus', () => window.stopVoiceLoop?.())
input.addEventListener('input', (e) => {
  if (!e.isComposing) maskInput()
})
input.addEventListener('compositionend', maskInput)
