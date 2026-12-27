import { intent, offlineMessage } from './web.mjs'
// Transitional UI for a still-running pre-microphone Studio session.
// No keys are shared. Only the existing three Studio endpoints can be forwarded.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { recognize, stopListener } from './listen.mjs'
import { Readable } from 'node:stream'
import { STUDIO_SERVICE, STUDIO_VERSION, checkVoiceRuntime } from './runtime.mjs'
const base = 'http://127.0.0.1:4319'
const origin = 'http://127.0.0.1:4320'
const voiceCheck = checkVoiceRuntime()
const voiceState = {
  ok: voiceCheck.ok,
  ready: voiceCheck.ok,
  code: voiceCheck.code,
  message: voiceCheck.message,
}
const sessions = new Set()
const assets = new Set([
  '/style.css',
  '/particles.js',
  '/app.js',
  '/config.js',
  '/microphone.js',
  '/capture.js',
  '/playback.js',
])
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
  )
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const fail = (status = 403) => {
    if (!res.headersSent) res.writeHead(status)
    res.end()
  }
  if (req.headers.host !== '127.0.0.1:4320') return fail()
  const abort = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) abort.abort()
  })
  const signal = abort.signal
  try {
    if (req.method === 'GET' && req.url === '/status') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      return res.end(
        JSON.stringify({
          service: STUDIO_SERVICE,
          version: STUDIO_VERSION,
          mode: 'preview',
          upstream: base,
          capabilities: {
            chat: true,
            microphone: true,
            tts: true,
            webSearch: false,
          },
          voiceRuntime: voiceState,
        }),
      )
    }
    if (req.method === 'GET' && req.url === '/') {
      const response = await fetch(base, { redirect: 'error', signal })
      const html = await response.text()
      const session = html.match(/data-session="([0-9a-f-]{36})"/)?.[1]
      if (!session) return fail(502)
      if (sessions.size === 8) sessions.delete(sessions.keys().next().value)
      sessions.add(session)
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      return res.end(html)
    }
    if (req.method === 'GET' && assets.has(req.url)) {
      res.setHeader('Content-Type', req.url.endsWith('.css') ? 'text/css' : 'text/javascript')
      return res.end(await readFile(new URL('.' + req.url, import.meta.url)))
    }
    const id = req.headers['x-studio']
    if (req.method !== 'POST' || req.headers.origin !== origin || !sessions.has(id)) return fail()
    if (req.url === '/listen') {
      if (!voiceState.ok) return fail(503)
      return await recognize(req, res, signal)
    }
    if (
      !['/ask', '/voice', '/clear'].includes(req.url) ||
      req.headers['content-type'] !== 'application/json'
    )
      return fail()
    const parts = []
    let count = 0
    for await (const part of req) {
      count += part.length
      if (count > 4096) return fail(413)
      parts.push(part)
    }
    const body = Buffer.concat(parts)
    if (req.url === '/ask') {
      const { question } = JSON.parse(body.toString())
      if (typeof question !== 'string' || question.length > 280) return fail(400)
      if (intent(question)) {
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
        return res.end(JSON.stringify({ type: 'error', text: offlineMessage }) + '\n')
      }
    }
    const upstream = await fetch(base + req.url, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { 'Content-Type': 'application/json', Origin: base, 'X-Studio': id },
      body,
    })
    if (res.headersSent && !upstream.ok) {
      return res.end(JSON.stringify({ type: 'error', text: '回答服务未就绪，请稍后重试' }) + '\n')
    }
    if (!res.headersSent) {
      res.statusCode = upstream.status
      for (const h of ['content-type', 'x-rate'])
        if (upstream.headers.has(h)) res.setHeader(h, upstream.headers.get(h))
    }
    if (!upstream.body) return res.end()
    Readable.fromWeb(upstream.body)
      .on('error', () => res.destroy())
      .pipe(res)
  } catch {
    fail(503)
  }
})
server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error(
      `${origin} 端口已被其他进程占用。未关闭任何进程，请释放 4320 端口后重试。`,
    )
  } else {
    console.error('LifeOS 临时代理启动失败：', err?.message || err)
  }
  process.exit(1)
})
server.listen(4320, '127.0.0.1', () => {
  console.log(origin, '临时新版代理已就绪（上游 4319 保持运行）')
  if (!voiceState.ok) console.log(voiceState.message)
})
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    stopListener()
    process.exit()
  })
