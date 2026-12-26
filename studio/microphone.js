'use strict'
// Simple averaging when the input hardware does not support a 16 kHz context.
function pcm16(chunks, count, rate) {
  const all = new Float32Array(count)
  let at = 0
  for (const block of chunks) {
    all.set(block, at)
    at += block.length
  }
  const stride = rate / 16000
  const out = new Int16Array(Math.floor(count / stride))
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * stride),
      b = Math.min(all.length, Math.max(a + 1, Math.floor((i + 1) * stride)))
    let total = 0
    for (let j = a; j < b; j++) total += all[j]
    out[i] = Math.round(Math.max(-1, Math.min(1, total / (b - a))) * 32767)
  }
  return out
}
let recording,
  micLevel = 0,
  voiceRuntimeAvailable = true
fetch('/status')
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => {
    if (d?.voiceRuntime?.ok === false) voiceRuntimeAvailable = false
  })
  .catch(() => {})
window.micPower = () => micLevel
window.micActive = () => !!recording
const mic = document.querySelector('#mic')
const title = document.querySelector('h1')
const greeting = title.textContent
function releaseMic(r) {
  clearTimeout(r.timer)
  r.stream?.getTracks().forEach((t) => t.stop())
  if (r.node) {
    r.node.port.onmessage = null
    r.node.disconnect()
  }
  r.source?.disconnect()
  if (r.audio?.state !== 'closed') r.audio?.close().catch(() => {})
  micLevel = 0
}
function cancelMic(message = '', { stopLoop = true } = {}) {
  if (stopLoop) window.stopVoiceLoop?.()
  const r = recording
  if (!r) return
  recording = null
  if (r.transcript) input.value = ''
  r.controller.abort()
  releaseMic(r)
  mic.setAttribute('aria-pressed', 'false')
  mic.setAttribute('aria-label', '语音提问')
  home.classList.remove('listening')
  title.textContent = message || greeting
  input.readOnly = false
  $('button[type=submit]').disabled = false
  if (message)
    setTimeout(() => {
      if (!recording && title.textContent === message) title.textContent = greeting
    }, 2400)
}
async function submitMic(r) {
  if (recording !== r || r.sending) return
  if (!r.source || r.voiced < 0.16) return cancelMic('没听清，请再说一次')
  r.sending = true
  releaseMic(r)
  title.textContent = '正在识别…'
  mic.setAttribute('aria-label', '取消识别')
  try {
    const res = await fetch('/listen', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Studio': document.body.dataset.session,
      },
      body: pcm16(r.chunks, r.count, r.rate),
      signal: r.controller.signal,
    })
    if (!res.ok) throw Error()
    const { text } = await res.json()
    if (recording !== r) return
    if (!text) return cancelMic('没听清，请再说一次')
    if (text.length > 280) return cancelMic('请分成两句话再说')
    if (/sk-|Bearer |https?:|@|1\d{10}|\/Users\//i.test(text)) return cancelMic('请先移除敏感信息')
    r.transcript = text
    input.value = screenText(text)
    title.textContent = '按 Esc 取消发送'
    r.timer = setTimeout(() => {
      if (recording !== r) return
      cancelMic('', { stopLoop: false })
      if (window.startFromVoice) window.startFromVoice(text)
      else start(text)
    }, 550)
  } catch {
    if (recording === r)
      cancelMic(
        voiceRuntimeAvailable
          ? '语音识别不可用，请改用键盘'
          : '缺少独立语音环境，请改用键盘',
      )
  }
}
async function toggleMic() {
  if (recording) {
    if (recording.sending || !recording.source) cancelMic()
    else submitMic(recording)
    return
  }
  if (current) reset()
  document.body.classList.remove('hidden')
  if (input.value.trim()) {
    title.textContent = '请先发送或清空输入框'
    input.addEventListener(
      'input',
      () => {
        if (!recording) title.textContent = greeting
      },
      { once: true },
    )
    return
  }
  input.blur()
  const r = (recording = {
    controller: new AbortController(),
    count: 0,
    chunks: [],
    voiced: 0,
    last: 0,
  })
  home.classList.add('listening')
  mic.setAttribute('aria-pressed', 'true')
  mic.setAttribute('aria-label', '结束并发送')
  input.readOnly = true
  $('button[type=submit]').disabled = true
  title.textContent = '正在打开麦克风…'
  try {
    ctx ??= new AudioContext()
    await ctx.resume()
    if (recording !== r) return
    r.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
    if (recording !== r) return releaseMic(r)
    r.audio = new AudioContext()
    r.rate = r.audio.sampleRate
    await r.audio.resume()
    await r.audio.audioWorklet.addModule('/capture.js')
    if (recording !== r) return releaseMic(r)
    r.source = r.audio.createMediaStreamSource(r.stream)
    r.node = new AudioWorkletNode(r.audio, 'studio-recorder')
    r.node.port.onmessage = ({ data }) => {
      if (recording !== r || r.sending) return
      r.chunks.push(data)
      r.count += data.length
      const time = r.count / r.rate
      let power = 0
      for (const n of data) power += n * n
      const level = Math.sqrt(power / data.length)
      micLevel = Math.min(1, level * 12)
      if (level > 0.012) {
        r.last = time
        r.voiced += data.length / r.rate
      }
      if ((r.voiced >= 0.16 && time - r.last > config.silenceMs / 1000) || time >= 30) submitMic(r)
      else if (time > 8 && r.voiced < 0.16) cancelMic('没有听到声音')
    }
    r.stream.getAudioTracks()[0].onended = () => {
      if (recording === r && !r.sending) cancelMic('麦克风已断开')
    }
    r.source.connect(r.node).connect(r.audio.destination)
    title.textContent = '我在听…'
    r.timer = setTimeout(() => submitMic(r), 31000)
  } catch (e) {
    if (recording === r)
      cancelMic(e.name === 'NotAllowedError' ? '请允许浏览器使用麦克风' : '麦克风不可用')
  }
}
mic.hidden = false
mic.onclick = () => {
  mic.blur()
  toggleMic()
}
window.addEventListener('pagehide', () => cancelMic())
document.addEventListener('visibilitychange', () => {
  if (document.hidden) cancelMic()
})
