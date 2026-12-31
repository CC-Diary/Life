import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { recognize, stopListener } from './listen.mjs'
import { ask, provider, searchProvider } from './agent.mjs'
import { warm, streamVoice, stopWorker, prefetchVoice, cancelPrefetch } from './narrator.mjs'
import { STUDIO_SERVICE, STUDIO_VERSION, checkVoiceRuntime } from './runtime.mjs'
import { resolveDataSource } from './tools.mjs'
import { stageHandler } from '../src/stage/handler.ts'
import { createReview } from '../src/simulation/review.ts'
import { decision, inputsFromMemory } from '../src/simulation/personal.ts'
import { forecast, ScenarioError } from '../src/simulation/engine.ts'
import { extract } from '../src/simulation/extract.ts'
import { openJournal } from '../src/core/journal.ts'
import { openGoals } from '../src/core/goals.ts'
import { createVault } from './vault.mjs'
import './scenarios.js'
import { deepSeek } from '../src/chat/deepseek.ts'
import { openStage } from '../src/stage/store.ts'
import { verifyPair } from '../src/stage/probe.ts'
import { openActivity, recordAccess } from '../src/core/activity.ts'
import { openPersonal, rankPersonal, MemoryError, categories } from '../src/core/personal.ts'
import { canSuggest, suggest } from './remember.mjs'
import { intent } from './web.mjs'
const profileOnly = process.argv.includes('--profile-only')
const key = profileOnly ? undefined : process.env.DEEPSEEK_API_KEY?.trim()
delete process.env.DEEPSEEK_API_KEY
if (!key && !profileOnly) {
  console.error(
    '未检测到 DEEPSEEK_API_KEY，无法启动服务。请在 .env / studio/.env 中配置，或通过启动器隐藏输入。',
  )
  process.exit(1)
}
const generate = key ? provider({ key }) : null
const search = !key || process.env.STUDIO_WEB_SEARCH === '0' ? null : searchProvider({ key })
const reviewDecision = key ? createReview(deepSeek(key)) : null
let personal, activity, stage, handleStage, journal, goals, vault
function closeStores() {
  active?.abort()
  for (const s of sessions.values()) wipe(s)
  personal?.close()
  journal?.close()
  activity?.close()
  goals?.close()
  personal = journal = activity = goals = undefined
}
function historyStore() {
  return (journal ??= openJournal(undefined, globalThis.LifeScenarioModel.calculate))
}
function profile() {
  personal ??= openPersonal()
  if (!activity) {
    try {
      activity = openActivity()
    } catch {
      console.error('调用记录暂不可用，个人记忆仍可使用。')
    }
  }
  return personal
}
let verifying = false
async function verifyTools(revision) {
  if (verifying) throw new MemoryError('正在验证，请稍后再试。')
  const snapshot = personal.read()
  const check = () => {
    if (revision !== personal.read().revision) throw new MemoryError('记忆已变化，请重新打开面板。')
  }
  check()
  const allowed = snapshot.rows.filter((row) => row.tools)
  const expected = allowed.length
    ? { demo: false, schema: 1, section: 'memory', ...rankPersonal(allowed, '我的画像') }
    : null
  verifying = true
  try {
    const { matches } = await verifyPair('personal', expected).catch(() => {
      throw new MemoryError('本机读取工具未响应，请重试。')
    })
    check()
    if (!matches) throw new MemoryError('两端与本机授权不一致，请检查配置。')
    return { allowed: !!expected, items: expected?.items ?? [], truncated: !!expected?.truncated }
  } finally {
    verifying = false
  }
}
const voiceCheck = profileOnly
  ? { ok: false, code: 'local', message: '本机记忆与比赛演示可用，未连接云端。' }
  : checkVoiceRuntime()
const voiceState = {
  ok: voiceCheck.ok,
  ready: false,
  code: voiceCheck.ok ? 'warming' : voiceCheck.code,
  message: voiceCheck.message,
}
const origin = 'http://127.0.0.1:4319'
const assets = new Map(
  [
    'capture.js',
    'microphone.js',
    'style.css',
    'playback.js',
    'particles.js',
    'config.js',
    'app.js',
    'profile.js',
    'workbench.js',
    ...['insights', 'goals', 'scenarios', 'vault', 'reports'].flatMap((name) => [
      name + '.js',
      name + '.css',
    ]),
    'profile.css',
  ].map((f) => ['/' + f, f]),
)
const sessions = new Map()
let active = null
function wipe(session) {
  session.review?.abort()
  session.history = []
  session.candidate = null
  session.extracting?.abort()
  cancelPrefetch(session.phrases.keys())
  session.phrases.clear()
}

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  )
  const fail = (status = 403) => {
    if (!res.headersSent) res.writeHead(status)
    res.end()
  }
  if (req.headers.host !== '127.0.0.1:4319') return fail()
  const abort = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) abort.abort()
  })
  try {
    // A demo page never receives a personal session or calls the studio chat tools.
    if (req.url === '/stage') {
      res.writeHead(302, { Location: '/stage/' })
      return res.end()
    }
    if (req.url?.startsWith('/stage/')) {
      stage ??= openStage()
      handleStage ??= stageHandler(stage, key, true)
      return await handleStage(req, res)
    }
    if (req.method === 'GET') {
      if (req.url === '/status') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        return res.end(
          JSON.stringify({
            service: STUDIO_SERVICE,
            installed: process.env.LIFEOS_INSTALLED === '1',
            version: STUDIO_VERSION,
            mode: 'server',
            capabilities: {
              chat: !!key,
              personalMemory: true,
              decisionJournal: true,
              lifeDashboard: true,
              stage: true,
              microphone: !profileOnly,
              tts: !profileOnly,
              webSearch: Boolean(search),
              webSearchProvider: search ? 'deepseek-official-search' : 'disabled',
            },
            voiceRuntime: voiceState,
            dataSource: (() => {
              const ds = resolveDataSource()
              return { configured: ds.configured, source: ds.source, message: ds.message }
            })(),
          }),
        )
      }
      const page = req.url === '/'
      const file = page
        ? 'index.html'
        : req.url === '/decision.js'
          ? '../web/decision.js'
          : assets.get(req.url)
      if (!file) return fail(404)
      let data = await readFile(new URL(file, import.meta.url), 'utf8')
      if (page) {
        if (sessions.size >= 8) {
          const first = sessions.keys().next().value
          wipe(sessions.get(first))
          sessions.delete(first)
        }
        const id = randomUUID()
        sessions.set(id, { history: [], phrases: new Map() })
        data = data.replace('__SESSION__', id).replace('__MODE__', profileOnly ? 'profile' : 'chat')
      }
      res.setHeader(
        'Content-Type',
        (page ? 'text/html' : file.endsWith('css') ? 'text/css' : 'text/javascript') +
          '; charset=utf-8',
      )
      return res.end(data)
    }
    const session = sessions.get(req.headers['x-studio'])
    if (
      !session ||
      req.method !== 'POST' ||
      req.headers.origin !== origin ||
      (req.url !== '/listen' && req.headers['content-type'] !== 'application/json')
    )
      return fail()
    if (req.url === '/listen') {
      if (!voiceState.ok) return fail(503)
      return await recognize(req, res, abort.signal)
    }
    let raw = ''
    for await (const b of req) {
      raw += b.toString('latin1')
      if (raw.length > (req.url === '/personal' ? 16384 : 4096)) return fail(413)
    }
    const body = JSON.parse(Buffer.from(raw, 'latin1').toString())
    const json = (value, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(value))
    }
    if (sessions.get(req.headers['x-studio']) !== session) return fail()
    if (req.url === '/enter-stage') {
      wipe(session)
      sessions.delete(req.headers['x-studio'])
      return res.end()
    }
    if (req.url === '/personal') {
      try {
        const personal = profile()
        if (typeof body.action === 'string' && body.action.startsWith('goal-')) {
          goals ??= openGoals()
          return json(goals.run(body))
        }
        if (typeof body.action === 'string' && body.action.startsWith('vault-')) {
          if (verifying && body.action === 'vault-restore')
            throw new MemoryError('正在验证工具读取，请完成后再恢复。')
          if (!activity) throw new MemoryError('调用记录库不可用，无法完整备份。')
          goals ??= openGoals()
          historyStore()
          vault ??= createVault({ closeStores })
          const result = vault.run(body)
          if (result.restored) sessions.clear()
          return json(result)
        }
        if (body.action === 'decision-extract') {
          if (typeof body.text !== 'string' || body.text.length > 600)
            throw new MemoryError('请提供 600 字以内的经营描述。')
          return json({ items: extract(body.text) })
        }
        if (
          [
            'journal-list',
            'journal-save',
            'journal-life',
            'journal-review',
            'journal-delete',
          ].includes(body.action)
        ) {
          if (
            ['journal-save', 'journal-life'].includes(body.action) &&
            body.revision !== personal.read().revision
          )
            throw new MemoryError('记忆已变化，请重新打开面板后测算。')
          return json(historyStore().run(body))
        }
        if (body.action === 'decision-inputs') {
          const snapshot = personal.read()
          if (body.revision !== snapshot.revision)
            throw new MemoryError('记忆已变化，请重新打开面板。')
          const items = inputsFromMemory(snapshot, body.localOnly === true)
          recordAccess('经营推演', items.length)
          return json({ items })
        }
        if (body.action === 'decision' || body.action === 'decision-review') {
          const data = decision(personal.read(), body.revision, body.input, body.question)
          if (body.action === 'decision')
            return json({ ...data, forecasts: forecast(body.input, body.assumptions) })
          if (!reviewDecision || body.confirm !== true)
            throw new MemoryError('请先确认模型复核范围。')
          if (session.review) throw new MemoryError('正在复核，请稍候。')
          const controller = new AbortController()
          session.review = controller
          try {
            const signal = AbortSignal.any([controller.signal, abort.signal])
            const report = await reviewDecision(body.question, body.input, signal)
            if (signal.aborted || personal.read().revision !== body.revision)
              throw new MemoryError('授权已变化，请重新推演。')
            return json(report)
          } finally {
            session.review = null
          }
        }
        if (body.action === 'verify') return json(await verifyTools(body.revision))
        if (body.action === 'activity' || body.action === 'clear-activity') {
          if (!activity) throw new MemoryError('调用记录暂不可用，请检查本机目录。')
          if (body.action === 'clear-activity') activity.clear()
          return json({ entries: activity.list() })
        }
        if (body.action === 'read') return json({ ...personal.read(), categories })
        if (body.action === 'preview') {
          if (typeof body.query !== 'string' || !body.query.trim() || body.query.length > 280)
            return fail(400)
          const web = !!intent(body.query)
          return json({ web, items: web ? [] : personal.recall(body.query.trim()) })
        }
        const snapshot = personal.change(body)
        active?.abort()
        for (const s of sessions.values()) wipe(s)
        return json({ ...snapshot, categories })
      } catch (e) {
        if (e instanceof MemoryError || e instanceof ScenarioError)
          return json({ error: e.message }, 400)
        throw e
      }
    }
    if (profileOnly) return fail(403)
    if (req.url === '/suggest') {
      const turn = session.candidate
      if (!turn || body.token !== turn.token) return fail(409)
      session.candidate = null
      const controller = new AbortController()
      session.extracting?.abort()
      session.extracting = controller
      try {
        const items = await suggest(
          turn.question,
          generate,
          AbortSignal.any([abort.signal, controller.signal, AbortSignal.timeout(15000)]),
        )
        const state = profile().read()
        return json({
          items: items.filter((item) => !state.rows.some((r) => r.text === item.text)),
          revision: state.revision,
        })
      } catch {
        return fail(503)
      } finally {
        if (session.extracting === controller) session.extracting = null
      }
    }
    if (req.url === '/voice') {
      if (!voiceState.ok) return fail(503)
      const text = session.phrases.get(body.id)
      if (!text) return fail(404)
      session.phrases.delete(body.id)
      await streamVoice(text, abort.signal, res, body.id)
      return
    }
    if (req.url === '/clear') {
      wipe(session)
      return res.end()
    }
    if (
      req.url !== '/ask' ||
      typeof body.question !== 'string' ||
      !body.question.trim() ||
      body.question.length > 280
    )
      return fail(400)
    if (active) return fail(409)
    active = abort
    session.candidate = null
    const history = session.history
    cancelPrefetch(session.phrases.keys())
    session.phrases.clear()
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' })
    res.flushHeaders()
    const askStart = Date.now()
    let sentenceCount = 0
    let searchSummary = 'none'
    function emit(e) {
      if (e.type === 'start' && e.name === 'web_search') searchSummary = 'running'
      if (e.type === 'sources') searchSummary = `ok(${e.entries?.length || 0})`
      if (e.type === 'fail' && e.name === 'web_search') searchSummary = 'empty_or_fail'
      if (e.type === 'sentence') {
        e.id = randomUUID()
        sentenceCount++
        session.phrases.set(e.id, e.text)
        if (voiceState.ok) prefetchVoice(e.id, e.text)
      }
      res.write(JSON.stringify(e) + '\n')
    }
    try {
      const turn = await ask({
        question: body.question,
        history,
        emit,
        signal: abort.signal,
        generate,
        search,
        recall: (query) => {
          const selected = profile().recall(query)
          recordAccess('LifeOS', selected.length)
          return selected
        },
      })
      abort.signal.throwIfAborted()
      if (history === session.history) {
        session.history = [...history, ...turn].slice(-8)
        if (turn.length && body.learn === true && canSuggest(turn[0].content)) {
          session.candidate = { token: randomUUID(), question: turn[0].content }
        }
      }
      emit({ type: 'done', token: session.candidate?.token })
      console.log(
        `[studio] ask done search=${searchSummary} sentences=${sentenceCount} ms=${Date.now() - askStart}`,
      )
    } catch (e) {
      console.log(
        `[studio] ask error search=${searchSummary} code=${e?.message || 'unknown'} ms=${Date.now() - askStart}`,
      )
      emit({
        type: 'error',
        text:
          e.message === 'private'
            ? '请先移除敏感信息'
            : { ds401: 'DeepSeek 密钥无效', ds402: 'DeepSeek 余额不足', ds429: '请稍后再试' }[
                e.message
              ] || 'DeepSeek 回答中断，请检查网络',
      })
    } finally {
      active = null
      res.end()
    }
  } catch {
    if (res.headersSent) res.destroy()
    else fail(503)
  }
})
server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error(
      `${origin} 端口已被其他进程占用。为避免误关现有会话，本程序不会强行结束旧进程，请检查端口占用后重试。`,
    )
  } else {
    console.error('LifeOS 服务启动失败：', err?.message || err)
  }
  process.exit(1)
})
server.listen(4319, '127.0.0.1', () => {
  if (profileOnly) {
    console.log(origin, voiceCheck.message)
    return
  }
  if (!voiceState.ok) {
    console.log(origin, 'DeepSeek · 提问及相关资料摘要会发送至云端。')
    console.log(voiceState.message)
    return
  }
  console.log(origin, 'DeepSeek · 提问及相关资料摘要会发送至云端。正在预热本机男声…')
  warm().ready.then((ok) => {
    voiceState.ready = ok
    voiceState.code = ok ? 'ready' : 'unavailable'
    console.log(ok ? '配音已就绪，可以开始录屏' : '配音未就绪，服务将按需重试')
  })
})
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    stopListener()
    stopWorker()
    vault?.close()
    closeStores()
    stage?.close()
    process.exit()
  })
