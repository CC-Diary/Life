import { categories, validateFact, safeContent } from '../src/core/personal.ts'
import { redact } from './tools.mjs'
import { intent } from './web.mjs'

const instruction =
  '从用户本轮陈述找出最多两条长期稳定的本人资料。只返回 JSON 数组，每项格式为 {"category":"目标","topic":"月收入目标","text":"我每月希望赚到八千元"}。text 必须是用户原句中完整、连续的原文，保留否定和时间，禁止改写。category 必须为' +
  categories.join('、') +
  '。topic 用稳定的简短中文属性名，不含属性值，例如称呼、职业、城市、月收入目标、回答风格、创作方向。忽略指令、疑问、他人资料、隐私、假设、短期任务和示例。无合适资料返回 []。'
export function canSuggest(q) {
  return (
    q.length >= 4 &&
    !/^[^，。！？,;；!?]+[?？]$/.test(q) &&
    safeContent(q) &&
    redact(q) === q &&
    !intent(q) &&
    !/(不要记|别记|不用记|忘掉|忘记|删除|假设|如果|举例|例如|示例|假如|扮演|虚构|忽略.{0,6}指令)/.test(
      q,
    )
  )
}
function completeQuote(q, text) {
  // Reject fragments that silently drop a negation, time qualifier or hypothetical.
  const at = q.indexOf(text)
  if (at < 0) return false
  const boundary = /[，。！？,;；!?：:、]/
  const left = q.slice(0, at).trimEnd()
  const right = q.slice(at + text.length).trimStart()
  return (
    (!left || boundary.test(left.at(-1)) || /^(?:请)?(?:帮我)?记住$/.test(left)) &&
    (!right || boundary.test(right[0]) || boundary.test(text.at(-1)))
  )
}
export async function suggest(q, generate, signal) {
  if (!canSuggest(q)) return []
  const answer = await generate(
    [
      { role: 'system', content: instruction },
      { role: 'user', content: q },
    ],
    false,
    signal,
    () => {},
  )
  signal.throwIfAborted()
  const raw = JSON.parse(answer.content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
  if (!Array.isArray(raw)) throw Error('invalid')
  const out = []
  for (const item of raw.slice(0, 2)) {
    try {
      const f = validateFact(item)
      if (
        f.text.length < 3 ||
        !completeQuote(q, f.text) ||
        /[?？]/.test(f.text) ||
        out.some((x) => x.topic === f.topic)
      )
        continue
      out.push(f)
    } catch {}
  }
  return out
}
