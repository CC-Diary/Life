import type { Provider } from '../inference/runtime.ts'

export const model = 'deepseek-flash'
export const endpoint = 'https://api.deepseek.com/chat/completions'
export const system =
  '你是 LifeOS 的中文个人决策与记忆助手。用简明自然的中文回答当前问题。历史对话仅供参考。你没有工具权限，不要声称已执行操作。'
export const peakRate = { input: 2, output: 8 } as const // micro-yuan per token, cache miss

function parseReply(value: unknown) {
  const response = value as {
    choices?: { finish_reason?: string; message?: { role?: string; content?: unknown } }[]
    usage?: { prompt_tokens?: number; completion_tokens?: number }
  } | null
  const choice = Array.isArray(response?.choices) ? response.choices[0] : undefined
  const text = choice?.message?.content
  if (choice?.finish_reason === 'length') throw new Error('回答被截断，请缩短问题或要求简短回答')
  if (
    choice?.finish_reason !== 'stop' ||
    choice.message?.role !== 'assistant' ||
    typeof text !== 'string' ||
    !text.trim()
  )
    throw new Error('模型未返回完整文本')
  const input = response?.usage?.prompt_tokens
  const output = response?.usage?.completion_tokens
  if (
    !input ||
    !output ||
    !Number.isSafeInteger(input) ||
    !Number.isSafeInteger(output) ||
    input < 0 ||
    output < 0
  )
    throw new Error('返回用量无效')
  return { text: text.trim(), usage: { input, output } }
}

export function deepSeek(
  key: string | undefined,
  send: typeof fetch = fetch,
  timeoutMs = 30000,
): Provider {
  const token = key?.trim()
  if (!token || /\s/.test(token)) throw new Error('请在本机设置 DEEPSEEK_API_KEY')
  return {
    target: 'remote',
    // UTF-8 bytes plus a framing margin, intentionally conservative for short chats.
    count: (prompt) => Buffer.byteLength(system) + Buffer.byteLength(prompt) + 128,
    async generate(prompt, maxOutput, signal) {
      const timeout = AbortSignal.timeout(timeoutMs)
      const combined = AbortSignal.any([signal, timeout])
      const options: RequestInit = {
        method: 'POST',
        redirect: 'error',
        signal: combined,
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
          max_tokens: maxOutput,
          thinking: { type: 'disabled' },
          stream: false,
        }),
      }
      let raw: unknown
      try {
        combined.throwIfAborted()
        const response = await send(endpoint, options)
        if (!response.ok) {
          void response.body?.cancel().catch(() => {})
          const errors: Record<number, string> = {
            401: '密钥无效',
            402: '账户余额不足',
            429: '请求过于频繁，请稍后重试',
          }
          throw new ServiceError(errors[response.status] ?? '模型服务请求失败')
        }
        raw = await response.json()
        combined.throwIfAborted()
      } catch (error) {
        if (signal.aborted) throw new DOMException('已取消', 'AbortError')
        if (timeout.aborted) throw new Error('模型响应超时')
        if (error instanceof ServiceError) throw error
        throw new Error('无法连接模型或响应格式错误')
      }
      return parseReply(raw)
    },
  }
}
class ServiceError extends Error {}
