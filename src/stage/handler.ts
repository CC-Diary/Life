import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'
import { compare, facts, openStage, context } from './store.ts'
import { cases, defaults, forecast, simulateDecision, ScenarioError } from '../simulation/engine.ts'
import { verifyPair } from './probe.ts'
import { deepSeek, peakRate } from '../chat/deepseek.ts'
import { createReview } from '../simulation/review.ts'
import { Budget } from '../inference/runtime.ts'
export function stageHandler(db: ReturnType<typeof openStage>, key?: string, studio = false) {
  const provider = key ? deepSeek(key) : null

  const budget = new Budget(100000)
  const review = provider && createReview(provider, budget)
  const inFlight = new Set<AbortController>()
  const host = studio ? '127.0.0.1:4319' : '127.0.0.1:4318'
  const assets = new Map([
    ['/', 'stage/index.html'],
    ['/decision.js', 'decision.js'],
    ['/ring.js', 'ring.js'],
    ['/stage.js', 'stage/stage.js'],
    ['/stage.css', 'stage/stage.css'],
  ])
  const view = () => {
    const s = db.state()
    const question = cases[s.scenario].question
    const currentFacts = facts(s)
    return {
      ...s,
      question,
      facts: currentFacts,
      result: compare(s),
      forecasts: s.allowed ? forecast(s) : [],
      simulation: simulateDecision({
        ...s,
        question,
        allowed: Boolean(s.allowed),
        facts: currentFacts,
      }),
      online: !!provider,
    }
  }
  return async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('cache-control', 'no-store')
    res.setHeader(
      'content-security-policy',
      "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
    )
    const send = (code: number, data: unknown) => {
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }
    if (req.headers.host !== host) return send(403, {})
    if (studio && !req.url?.startsWith('/stage/')) return send(404, {})
    const path = studio ? req.url!.slice('/stage'.length) : req.url || ''
    try {
      if (req.method === 'GET') {
        if (path === '/state') return send(200, view())
        const file = assets.get(path)
        if (!file) return send(404, {})
        const body = readFileSync(new URL('../../web/' + file, import.meta.url))
        res.writeHead(200, {
          'content-type':
            (file.endsWith('js')
              ? 'text/javascript'
              : file.endsWith('css')
                ? 'text/css'
                : 'text/html') + '; charset=utf-8',
        })
        return res.end(body)
      }
      if (
        path !== '/act' ||
        req.method !== 'POST' ||
        req.headers.origin !== 'http://' + host ||
        req.headers['content-type'] !== 'application/json'
      )
        return send(403, {})
      let body = ''
      for await (const chunk of req) {
        body += chunk
        if (body.length > 1024) return send(413, {})
      }
      const payload = JSON.parse(body)
      const { action, version } = payload
      const s = db.state()
      if (version !== s.version) return send(409, { error: '演示已更新，请刷新' })
      if (action === 'verify') {
        const expected = s.allowed ? context(s, { section: 'memory', query: '创业' }) : null
        const { cli, mcp, matches } = await verifyPair('stage', expected)
        if (db.state().version !== s.version) return send(409, { error: '已变更，请重试' })
        if (!matches) throw Error('检查未通过')
        return send(200, { cli, mcp })
      }
      const question = cases[s.scenario].question
      if (action === 'review') {
        if (!s.allowed) return send(403, { error: '请先授权案例资料' })
        if (!review) return send(400, { error: '未配置模型，离线演算可用' })
        const controller = new AbortController()
        inFlight.add(controller)
        res.once('close', () => controller.abort())
        try {
          const report = await review(question, s, controller.signal).catch((error) => {
            if (controller.signal.aborted) return null
            throw error
          })
          if (!report || db.state().version !== version)
            return send(409, { error: '案例已变化，请重新推演' })
          return send(200, report)
        } finally {
          inFlight.delete(controller)
        }
      }
      if (action === 'model') {
        if (!provider) return send(400, { error: '未配置模型，离线演算可用' })
        const evidence = s.allowed ? context(s, { section: 'memory', query: '创业' }).items : []
        const prompt = JSON.stringify({
          question,
          资料: evidence,
          要求: '虚构案例，仅做情景推演。用80字以内给出一个可验证行动和未知条件。仅用给定资料，若无资料就说明缺什么。',
        })
        const settle = budget.reserve({ input: provider.count(prompt), output: 380 }, peakRate)
        const abort = new AbortController()
        res.once('close', () => abort.abort())
        const result = await provider.generate(prompt, 380, abort.signal)
        settle(result.usage)
        if (db.state().version !== s.version) return send(409, { error: '已变更，请重试' })
        return send(200, { text: result.text })
      }
      const fields = Object.fromEntries(
        Object.keys(defaults)
          .filter((name) => Object.hasOwn(payload, name))
          .map((name) => [name, payload[name]]),
      )
      db.change(action, version, fields)
      for (const job of inFlight) job.abort()
      send(200, view())
    } catch (err) {
      send(400, {
        error:
          err instanceof ScenarioError ||
          (err instanceof Error &&
            /^(演示|未授权|预算|请求过于|账户余额|密钥|模型|无法连接)/.test(err.message))
            ? err.message
            : '操作未完成，请刷新重试',
      })
    }
  }
}
