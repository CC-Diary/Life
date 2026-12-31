import { MemoryError, safeContent, type openPersonal } from '../core/personal.ts'
import { facts, calculate, simulateDecision, type Scenario } from './engine.ts'

type Snapshot = ReturnType<ReturnType<typeof openPersonal>['read']>
const mapping = {
  月收入目标: 'monthlyTarget',
  单客净收入: 'unitNetIncome',
  潜在客户数: 'leads',
  付费人数: 'paid',
  退款人数: 'refunds',
  月固定成本: 'fixedCost',
  一次性投入: 'upfront',
  可用现金: 'reserve',
  月工时: 'hours',
} as const

export function inputsFromMemory(snapshot: Snapshot, localOnly = false) {
  const matches = []
  for (const row of snapshot.rows) {
    if ((!localOnly && row.cloud !== 1) || !Object.hasOwn(mapping, row.topic)) continue
    const field = mapping[row.topic as keyof typeof mapping]
    // A topic and a single unambiguous quantity are required. Never guess a range or a date.
    const unit =
      field === 'hours' ? '小时' : ['leads', 'paid', 'refunds'].includes(field) ? '人' : '元'
    const match =
      /^(?:目标为?|每月|约|共|为)?\s*(\d{1,8}|\d{1,3}(?:,\d{3}){1,2})\s*(元|人|小时)?[。.]?$/.exec(
        row.text.normalize('NFKC').trim(),
      )
    if (!match || (match[2] && match[2] !== unit)) continue
    matches.push({ field, topic: row.topic, value: Number(match[1].replaceAll(',', '')) })
  }
  return matches
}

export function decision(snapshot: Snapshot, revision: number, s: Scenario, question: string) {
  if (revision !== snapshot.revision) throw new MemoryError('记忆授权已变化，请重新打开面板。')
  if (
    typeof question !== 'string' ||
    !question.trim() ||
    question.length > 120 ||
    !safeContent(question)
  )
    throw new MemoryError('请填写 120 字以内的经营问题，移除链接和敏感信息。')
  if (!s || typeof s !== 'object') throw new MemoryError('请填写经营参数。')
  const result = calculate(s)
  const simulation = simulateDecision({ ...s, question, allowed: true, facts: facts(s) })
  return { result, simulation }
}
