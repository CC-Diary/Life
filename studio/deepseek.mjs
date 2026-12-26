import { model, endpoint } from '../src/chat/deepseek.ts'
import { redact } from './tools.mjs'
export const searchEndpoint = 'https://api.deepseek.com/v1/tools/search'
export function connect(key, send = fetch) {
  if (!key?.trim() || /\s/.test(key)) throw Error('缺少 DeepSeek 密钥')
  return async (messages, tools, signal, delta) => {
    const body = { model, messages, max_tokens: 500, thinking: { type: 'disabled' }, stream: true }
    if (tools) body.tools = tools
    const res = await send(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
    })
    if (!res.ok) throw Error('ds' + res.status)
    const calls = []
    let buf = '',
      content = '',
      reason = ''
    for await (const part of res.body.pipeThrough(new TextDecoderStream())) {
      buf += part
      const lines = buf.split('\n')
      buf = lines.pop()
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const raw = line.slice(5).trim()
        if (raw === '[DONE]') continue
        const choice = JSON.parse(raw).choices?.[0]
        if (!choice) continue
        const piece = choice.delta?.content || ''
        content += piece
        if (piece && !calls.length) delta(piece)
        for (const tool of choice.delta?.tool_calls || []) {
          const i = tool.index ?? 0
          if (!Number.isInteger(i) || i < 0 || i > 3) throw Error('tool')
          const call = (calls[i] ??= {
            id: '',
            type: 'function',
            function: { name: '', arguments: '' },
          })
          call.id += tool.id || ''
          call.function.name += tool.function?.name || ''
          call.function.arguments += tool.function?.arguments || ''
        }
        reason = choice.finish_reason || reason
      }
    }
    if (reason === 'tool_calls' && calls.length)
      return { content, tool_calls: calls, streamed: true }
    if (reason !== 'stop' || calls.length) throw Error('incomplete')
    return { content, streamed: true }
  }
}

export function connectSearch(key, send = fetch) {
  if (!key?.trim() || /\s/.test(key)) throw Error('缺少 DeepSeek 密钥')
  return async (query, oriQuestion, signal) => {
    const cleanQuery = redact(String(query || '').trim()).slice(0, 120)
    if (!cleanQuery) return []
    const res = await send(searchEndpoint, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        query: cleanQuery,
        count: 5,
        ori_question: redact(String(oriQuestion || cleanQuery).trim()).slice(0, 280),
        need_content: false,
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    })
    if (!res.ok) throw Error('ds' + res.status)
    const data = await res.json()
    const items = Array.isArray(data?.results) ? data.results : []
    const out = []
    for (const item of items) {
      const url = typeof item?.url === 'string' ? item.url.trim() : ''
      if (!url.startsWith('https://')) continue
      let source = ''
      try {
        source = new URL(url).hostname.replace(/^www\./, '')
      } catch {
        continue
      }
      const title = redact(String(item.title || source).trim()).slice(0, 80)
      const summary = redact(String(item.summary || item.snippet || '').trim()).slice(0, 420)
      const date = String(item.published_at || item.date || '').slice(0, 10)
      out.push({ title, url, source, date, summary })
      if (out.length >= 4) break
    }
    return out
  }
}
